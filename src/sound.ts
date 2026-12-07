import { spawn, type ChildProcess } from "node:child_process";
import { createHash } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";

export const SAMPLE_RATE = 22050;
export const SOUND_MS = 350;

export function synthesizeBuzz(): Buffer {
  const count = Math.round(SAMPLE_RATE * SOUND_MS / 1000);
  const wav = Buffer.alloc(44 + count);
  wav.write("RIFF", 0);
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20); // PCM
  wav.writeUInt16LE(1, 22); // mono
  wav.writeUInt32LE(SAMPLE_RATE, 24);
  wav.writeUInt32LE(SAMPLE_RATE, 28); // one byte per sample
  wav.writeUInt16LE(1, 32);
  wav.writeUInt16LE(8, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(count, 40);
  let phase = 0;
  for (let index = 0; index < count; index++) {
    const t = index / SAMPLE_RATE;
    const envelope = Math.max(0, Math.min(1, t / 0.012, (count - 1 - index) / SAMPLE_RATE / 0.045));
    const frequency = 205 + 20 * Math.sin(2 * Math.PI * 30 * t);
    phase = (phase + frequency / SAMPLE_RATE) % 1;
    const saw = 2 * phase - 1;
    const tremolo = 0.55 + 0.45 * Math.sin(2 * Math.PI * 30 * t);
    wav[44 + index] = Math.round(128 + 85 * envelope * tremolo * saw);
  }
  return wav;
}

export interface PlayerCommand {
  readonly command: string;
  readonly args: readonly string[];
}

export function playerCommands(platform: string, file: string): readonly PlayerCommand[] {
  switch (platform) {
    case "darwin": return [{ command: "afplay", args: [file] }];
    case "linux": return [{ command: "paplay", args: [file] }, { command: "aplay", args: ["-q", file] }];
    case "win32": return [{
      command: "powershell.exe",
      args: ["-NoProfile", "-NonInteractive", "-Command", `(New-Object Media.SoundPlayer '${file.replace(/'/g, "''")}').PlaySync()`],
    }];
    default: return [];
  }
}

let filePromise: Promise<string> | undefined;

function buzzFile(): Promise<string> {
  filePromise ??= (async () => {
    const wav = synthesizeBuzz();
    const hash = createHash("sha256").update(wav).digest("hex").slice(0, 16);
    const file = join(tmpdir(), `keyfly-buzz-${hash}.wav`);
    try {
      await writeFile(file, wav, { flag: "wx", mode: 0o600 });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") {
        throw error;
      }
    }
    return file;
  })();
  return filePromise;
}

export interface SoundOptions {
  readonly mute: boolean;
  readonly bell: () => void;
}

// The optional runtime keeps failure/fallback tests silent and off the disk.
export interface SoundRuntime {
  readonly platform: string;
  readonly file: () => Promise<string>;
  readonly spawn: (command: string, args: readonly string[]) => ChildProcess;
}

const RUNTIME: SoundRuntime = {
  platform: process.platform,
  file: buzzFile,
  spawn: (command, args) => spawn(command, args, { detached: true, stdio: "ignore", windowsHide: true }),
};

export class SoundPlayer {
  private closed = false;
  private readonly children = new Set<ChildProcess>();

  constructor(private readonly options: SoundOptions, private readonly runtime: SoundRuntime = RUNTIME) {}

  play(): void {
    if (this.options.mute || this.closed) {
      return;
    }
    void this.playOnce().catch(() => this.bell());
  }

  private bell(): void {
    if (!this.closed) {
      try { this.options.bell(); } catch { /* A closed terminal is silent. */ }
    }
  }

  private async playOnce(): Promise<void> {
    const file = await this.runtime.file();
    for (const player of playerCommands(this.runtime.platform, file)) {
      if (this.closed) {
        return;
      }
      if (await this.tryPlayer(player)) {
        return;
      }
    }
    this.bell();
  }

  private tryPlayer(player: PlayerCommand): Promise<boolean> {
    return new Promise((resolve) => {
      let child: ChildProcess;
      try {
        child = this.runtime.spawn(player.command, player.args);
      } catch {
        resolve(false);
        return;
      }
      this.children.add(child);
      let settled = false;
      const finish = (worked: boolean): void => {
        if (!settled) {
          settled = true;
          this.children.delete(child);
          resolve(worked);
        }
      };
      child.on("error", () => finish(false));
      child.once("exit", (code) => finish(code === 0));
      child.unref();
    });
  }

  close(): void {
    this.closed = true;
    for (const child of this.children) {
      try { child.kill(); } catch { /* Playback must never interfere with exit. */ }
    }
    this.children.clear();
  }
}
