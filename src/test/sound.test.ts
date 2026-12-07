import assert from "node:assert/strict";
import { ChildProcess } from "node:child_process";
import { test } from "node:test";
import { playerCommands, SAMPLE_RATE, SOUND_MS, SoundPlayer, synthesizeBuzz, type SoundRuntime } from "../sound.js";

const settle = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

test("the synthesized buzz is a deterministic 350ms unsigned 8-bit mono PCM WAV", () => {
  const wav = synthesizeBuzz();
  assert.equal(wav.toString("ascii", 0, 4), "RIFF");
  assert.equal(wav.readUInt32LE(4), wav.length - 8);
  assert.equal(wav.toString("ascii", 8, 12), "WAVE");
  assert.equal(wav.toString("ascii", 12, 16), "fmt ");
  assert.equal(wav.readUInt32LE(16), 16);
  assert.equal(wav.readUInt16LE(20), 1);
  assert.equal(wav.readUInt16LE(22), 1);
  assert.equal(wav.readUInt32LE(24), SAMPLE_RATE);
  assert.equal(wav.readUInt32LE(28), SAMPLE_RATE);
  assert.equal(wav.readUInt16LE(32), 1);
  assert.equal(wav.readUInt16LE(34), 8);
  assert.equal(wav.toString("ascii", 36, 40), "data");
  assert.equal(wav.readUInt32LE(40), wav.length - 44);
  assert.equal(wav.length - 44, Math.round(SAMPLE_RATE * SOUND_MS / 1000));
  assert.equal(wav[44], 128);
  assert.equal(wav[wav.length - 1], 128);
  assert.ok(wav.subarray(44).some((sample) => sample > 160));
  assert.ok(wav.subarray(44).some((sample) => sample < 96));
  assert.deepEqual(wav, synthesizeBuzz());
});

test("platform players have the right order and Windows paths are quoted safely", () => {
  assert.deepEqual(playerCommands("darwin", "/a b.wav"), [{ command: "afplay", args: ["/a b.wav"] }]);
  assert.deepEqual(playerCommands("linux", "/a.wav"), [
    { command: "paplay", args: ["/a.wav"] }, { command: "aplay", args: ["-q", "/a.wav"] },
  ]);
  const windows = playerCommands("win32", "C:\\user's home\\a.wav")[0];
  assert.equal(windows.command, "powershell.exe");
  assert.match(windows.args[3], /user''s home/);
  assert.match(windows.args[3], /PlaySync\(\)/);
  assert.deepEqual(playerCommands("unknown", "file"), []);
});

test("sound falls through a missing paplay to a working aplay without ringing", async () => {
  const calls: string[] = [];
  let bells = 0;
  const runtime: SoundRuntime = {
    platform: "linux", file: async () => "buzz.wav",
    spawn: (command) => {
      calls.push(command);
      const child = new ChildProcess();
      queueMicrotask(() => command === "paplay" ? child.emit("error", new Error("missing")) : child.emit("exit", 0));
      return child;
    },
  };
  const player = new SoundPlayer({ mute: false, bell: () => { bells++; } }, runtime);
  player.play();
  await settle();
  assert.deepEqual(calls, ["paplay", "aplay"]);
  assert.equal(bells, 0);
  player.close();
});

test("all playback failures fall back to one bell and swallow errors", async () => {
  let bells = 0;
  const runtime: SoundRuntime = {
    platform: "linux", file: async () => "buzz.wav",
    spawn: () => {
      const child = new ChildProcess();
      queueMicrotask(() => child.emit("exit", 1));
      return child;
    },
  };
  const player = new SoundPlayer({ mute: false, bell: () => { bells++; } }, runtime);
  player.play();
  await settle();
  assert.equal(bells, 1);
  player.close();
  const failedFile = new SoundPlayer({ mute: false, bell: () => { bells++; } }, {
    ...runtime, file: async () => { throw new Error("disk unavailable"); },
  });
  failedFile.play();
  await settle();
  assert.equal(bells, 2);
  failedFile.close();
});

test("mute does no file or process work, and closing kills children without a fallback bell", async () => {
  let files = 0;
  let killed = 0;
  let bells = 0;
  const runtime: SoundRuntime = {
    platform: "linux", file: async () => { files++; return "buzz.wav"; },
    spawn: () => {
      const child = new ChildProcess();
      child.kill = () => { killed++; child.emit("exit", null, "SIGTERM"); return true; };
      return child;
    },
  };
  const muted = new SoundPlayer({ mute: true, bell: () => { bells++; } }, runtime);
  muted.play();
  await settle();
  assert.equal(files, 0);
  const player = new SoundPlayer({ mute: false, bell: () => { bells++; } }, runtime);
  player.play();
  await settle();
  player.close();
  await settle();
  assert.equal(killed, 1);
  assert.equal(bells, 0);
  player.play();
  await settle();
  assert.equal(files, 1);
  muted.close();
});
