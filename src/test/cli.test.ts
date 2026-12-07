import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import process from "node:process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { InputParser, parseArgs, USAGE } from "../cli.js";

const cli = fileURLToPath(new URL("../cli.js", import.meta.url));

test("argument defaults, mute flag/environment, hatch boundaries, help and version", () => {
  assert.deepEqual(parseArgs([]), { kind: "run", mute: false, hatchSeconds: 30 });
  assert.deepEqual(parseArgs([], true), { kind: "run", mute: true, hatchSeconds: 30 });
  assert.deepEqual(parseArgs(["--mute", "--hatch-seconds", "1"]), { kind: "run", mute: true, hatchSeconds: 1 });
  assert.deepEqual(parseArgs(["--hatch-seconds=600"]), { kind: "run", mute: false, hatchSeconds: 600 });
  assert.deepEqual(parseArgs(["--help"]), { kind: "help" });
  assert.deepEqual(parseArgs(["-h"]), { kind: "help" });
  assert.deepEqual(parseArgs(["--version"]), { kind: "version" });
});

test("invalid hatch times and unknown arguments are rejected", () => {
  for (const value of ["0", "601", "-1", "1.5", "1e2", "NaN", "", "--mute"]) {
    assert.equal(parseArgs(["--hatch-seconds", value]).kind, "error", value);
  }
  for (const args of [["--hatch-seconds"], ["--hatch-seconds="], ["--unknown"], ["--mute=true"], ["hello"], ["--help", "--wat"]]) {
    assert.equal(parseArgs(args).kind, "error", args.join(" "));
  }
});

test("the input parser splits mixed chunks, arrows, shifted keys, spaces and controls", () => {
  const parser = new InputParser();
  assert.deepEqual(parser.push("a\x1b[CZ \x1bOD\x7f\r\n\x03\x04"), [
    { type: "printable", char: "a" }, { type: "right" },
    { type: "printable", char: "Z" }, { type: "printable", char: " " },
    { type: "left" }, { type: "backspace" }, { type: "enter" },
    { type: "ctrl-c" }, { type: "ctrl-d" },
  ]);
});

test("a lone Escape waits for its timeout; incomplete arrow sequences remain buffered", () => {
  const parser = new InputParser();
  assert.deepEqual(parser.push("a\x1b"), [{ type: "printable", char: "a" }]);
  assert.equal(parser.awaitingEscape, true);
  assert.deepEqual(parser.flushEscape(), [{ type: "escape" }]);
  assert.deepEqual(parser.flushEscape(), []);
  assert.deepEqual(parser.push("\x1b["), []);
  assert.deepEqual(parser.push("D"), [{ type: "left" }]);
  assert.deepEqual(parser.push("\x1b"), []);
  assert.deepEqual(parser.push("O"), []);
  assert.deepEqual(parser.push("C"), [{ type: "right" }]);
  assert.equal(parser.awaitingEscape, false);
});

test("unsupported escape sequences are consumed as a unit; interrupts cannot get swallowed", () => {
  const parser = new InputParser();
  assert.deepEqual(parser.push("\x1b[15~\x1b[A\x1b[1;5D"), [
    { type: "unknown" }, { type: "unknown" }, { type: "left" },
  ]);
  assert.deepEqual(parser.push("\x1b["), []);
  assert.deepEqual(parser.push("\x03"), [{ type: "unknown" }, { type: "ctrl-c" }]);
  assert.equal(parser.awaitingEscape, false);
  assert.deepEqual(parser.push("\x1b["), []);
  assert.deepEqual(parser.flushEscape(), [{ type: "unknown" }]);
});

test("Unicode, split surrogate pairs, CRLF chunks and both backspace encodings", () => {
  const parser = new InputParser();
  assert.deepEqual(parser.push("界é🙂"), [
    { type: "printable", char: "界" }, { type: "printable", char: "é" }, { type: "printable", char: "🙂" },
  ]);
  assert.deepEqual(parser.push("\ud83d"), []);
  assert.equal(parser.awaitingEscape, false);
  assert.deepEqual(parser.push("\ude42"), [{ type: "printable", char: "🙂" }]);
  assert.deepEqual(parser.push("\r"), [{ type: "enter" }]);
  assert.deepEqual(parser.push("\n\b\x7f\t"), [{ type: "backspace" }, { type: "backspace" }, { type: "unknown" }]);
});

test("--help and --version work without a terminal", () => {
  const help = spawnSync(process.execPath, [cli, "--help"], { encoding: "utf8" });
  assert.equal(help.status, 0);
  assert.equal(help.stderr, "");
  assert.ok(help.stdout.startsWith(USAGE));
  assert.match(help.stdout, /--hatch-seconds/);
  const version = spawnSync(process.execPath, [cli, "--version"], { encoding: "utf8" });
  assert.equal(version.status, 0);
  assert.equal(version.stderr, "");
  assert.equal(version.stdout, "keyfly 1.0.0\n");
});

test("non-TTY input or output produces a one-line error and exit 1", () => {
  const result = spawnSync(process.execPath, [cli], { encoding: "utf8" });
  assert.equal(result.status, 1);
  assert.equal(result.stdout, "");
  assert.equal(result.stderr, "keyfly needs an interactive terminal (stdin and stdout must be TTYs).\n");
});

test("an unknown flag prints usage and exits 2", () => {
  const result = spawnSync(process.execPath, [cli, "--wat"], { encoding: "utf8" });
  assert.equal(result.status, 2);
  assert.equal(result.stdout, "");
  assert.ok(result.stderr.startsWith(USAGE));
  assert.match(result.stderr, /unrecognized argument/);
});
