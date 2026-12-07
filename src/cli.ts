#!/usr/bin/env node
import { readFileSync, realpathSync } from "node:fs";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { render, REGION_ROWS } from "./render.js";
import { SoundPlayer } from "./sound.js";
import { createWorld, keyDown, resizeWorld, step, summary, type Key, type Update } from "./world.js";

const ESC = "\x1b";
const ESCAPE_DELAY_MS = 30;
const FRAME_INTERVAL_MS = 33;
export const USAGE = "usage: keyfly [-h] [--mute] [--hatch-seconds N] [--version]";
export const HELP = `${USAGE}

A tiny terminal fly. Every keypress moves one leg; three presses make a step.

keys:
  printable keys   type and walk (the same key twice makes a fly stumble)
  shifted keys     lay an egg at the cursor; it hatches into a second fly
  backspace, ← →   edit the prompt; Enter clears it (nothing runs)
  Esc, Ctrl-C/D    quit and print a summary

options:
  -h, --help        show this help message and exit
  --mute            turn off the buzz and terminal bell (or KEYFLY_MUTE=1)
  --hatch-seconds N hatch after N seconds, 1..600 (default: 30)
  --version         show program's version number and exit

Needs Node 18+ and an interactive terminal at least 40 columns wide.
Set NO_COLOR to disable colours. Your prompt text never runs as a command.
`;

export type Arguments =
  | { readonly kind: "run"; readonly mute: boolean; readonly hatchSeconds: number }
  | { readonly kind: "help" }
  | { readonly kind: "version" }
  | { readonly kind: "error"; readonly message: string };

export function parseArgs(args: readonly string[], envMute = false): Arguments {
  let mute = envMute;
  let hatchSeconds = 30;
  let action: "run" | "help" | "version" = "run";
  for (let index = 0; index < args.length; index++) {
    const arg = args[index];
    if (arg === "--help" || arg === "-h") {
      action = "help";
    } else if (arg === "--version") {
      if (action !== "help") {
        action = "version";
      }
    } else if (arg === "--mute") {
      mute = true;
    } else if (arg === "--hatch-seconds" || arg.startsWith("--hatch-seconds=")) {
      const value = arg === "--hatch-seconds" ? args[++index] : arg.slice("--hatch-seconds=".length);
      if (value === undefined || !/^\d+$/.test(value) || Number(value) < 1 || Number(value) > 600) {
        return { kind: "error", message: "--hatch-seconds needs an integer from 1 to 600" };
      }
      hatchSeconds = Number(value);
    } else {
      return { kind: "error", message: `unrecognized argument: ${arg}` };
    }
  }
  return action === "run" ? { kind: "run", mute, hatchSeconds } : { kind: action };
}

export class InputParser {
  private pending = "";
  private lastWasCR = false;

  get awaitingEscape(): boolean {
    return this.pending.startsWith(ESC);
  }

  push(chunk: string): Key[] {
    const chars = Array.from(this.pending + chunk);
    this.pending = "";
    const keys: Key[] = [];
    for (let index = 0; index < chars.length;) {
      const ch = chars[index++];
      const afterCR = this.lastWasCR;
      this.lastWasCR = ch === "\r";
      if (ch === ESC) {
        if (chars[index] === undefined) {
          this.pending = ESC;
          break;
        }
        if (chars[index] === "[" || chars[index] === "O") {
          const start = index - 1;
          index++;
          while (/^[ -?]$/.test(chars[index] ?? "")) {
            index++;
          }
          if (index === chars.length) {
            this.pending = chars.slice(start).join("");
            break;
          }
          const final = chars[index];
          if (/^[@-~]$/.test(final)) {
            index++;
          }
          keys.push({ type: final === "C" ? "right" : final === "D" ? "left" : "unknown" });
        } else {
          keys.push({ type: "escape" });
        }
      } else if (ch === "\x03" || ch === "\x04") {
        keys.push({ type: ch === "\x03" ? "ctrl-c" : "ctrl-d" });
      } else if (ch === "\x7f" || ch === "\b") {
        keys.push({ type: "backspace" });
      } else if (ch === "\r" || ch === "\n") {
        if (ch !== "\n" || !afterCR) {
          keys.push({ type: "enter" });
        }
      } else if (/^[\ud800-\udbff]$/.test(ch) && index === chars.length) {
        this.pending = ch;
      } else if (/[\x00-\x1f\x7f-\x9f\ud800-\udfff]/u.test(ch)) {
        keys.push({ type: "unknown" });
      } else {
        keys.push({ type: "printable", char: ch });
      }
    }
    return keys;
  }

  flushEscape(): Key[] {
    if (!this.awaitingEscape) {
      return [];
    }
    const pending = this.pending;
    this.pending = "";
    return [{ type: pending === ESC ? "escape" : "unknown" }];
  }
}

export function play(options: { mute: boolean; hatchSeconds: number }): void {
  const { stdin, stdout, stderr } = process;
  const parser = new InputParser();
  const color = process.env.NO_COLOR === undefined;
  const wasRaw = stdin.isRaw;
  const sound = new SoundPlayer({ mute: options.mute, bell: () => { stdout.write("\x07"); } });
  let world = createWorld(stdout.columns || 80, options.hatchSeconds);
  let closed = false;
  let reserved = false;
  let lastFrame = "";
  let frameTimer: ReturnType<typeof setInterval> | undefined;
  let escapeTimer: ReturnType<typeof setTimeout> | undefined;

  function apply(update: Update): void {
    world = update.world;
    for (const event of update.events) {
      if (event.type === "buzz") {
        sound.play();
      }
    }
  }

  function draw(): void {
    const frame = render(world, stdout.columns || 80, color).map((line) => `${ESC}[2K${line}`).join("\r\n");
    if (frame !== lastFrame) {
      stdout.write(`\r${ESC}[${REGION_ROWS - 1}A${frame}\r`);
      lastFrame = frame;
    }
  }

  function onFrame(): void {
    apply(step(world, performance.now()));
    draw();
  }

  function onResize(): void {
    world = resizeWorld(world, stdout.columns || 80);
    lastFrame = "";
    onFrame();
  }

  function close(code = 0): void {
    if (closed) {
      return;
    }
    closed = true;
    clearInterval(frameTimer);
    clearTimeout(escapeTimer);
    sound.close();
    stdin.off("data", onData);
    stdin.off("end", onEnd);
    stdout.off("resize", onResize);
    process.off("SIGWINCH", onResize);
    process.off("SIGINT", onInterrupt);
    process.off("SIGTERM", onTerminate);
    process.off("uncaughtException", onException);
    process.off("exit", onExit);
    stdin.pause();
    process.exitCode = code;
    try {
      stdin.setRawMode(Boolean(wasRaw));
    } catch { /* The terminal may already have disconnected. */ }
    try {
      const clear = reserved
        ? `\r${ESC}[${REGION_ROWS - 1}A` + Array.from({ length: REGION_ROWS }, () => `${ESC}[2K`).join("\r\n") + `\r${ESC}[${REGION_ROWS - 1}A`
        : "";
      stdout.write(`${clear}${ESC}[0m${ESC}[?25h${summary(world)}\r\n`);
    } catch { /* Restore what we can even after an output failure. */ }
  }

  function onEnd(): void { close(); }
  function onInterrupt(): void { close(130); }
  function onTerminate(): void { close(143); }
  function onExit(): void { close(Number(process.exitCode) || 0); }
  function onException(error: unknown): void {
    close(1);
    stderr.write(`${error instanceof Error ? error.stack ?? error.message : String(error)}\n`);
  }

  function handleKeys(keys: readonly Key[]): void {
    for (const key of keys) {
      if (closed) {
        break;
      }
      apply(keyDown(world, key, performance.now()));
      if (key.type === "escape" || key.type === "ctrl-c" || key.type === "ctrl-d") {
        close();
      }
    }
    if (!closed) {
      draw();
    }
  }

  function onData(chunk: string): void {
    clearTimeout(escapeTimer);
    handleKeys(parser.push(chunk));
    if (!closed && parser.awaitingEscape) {
      escapeTimer = setTimeout(() => handleKeys(parser.flushEscape()), ESCAPE_DELAY_MS);
    }
  }

  process.once("SIGINT", onInterrupt);
  process.once("SIGTERM", onTerminate);
  process.once("uncaughtException", onException);
  process.once("exit", onExit);
  try {
    stdin.setRawMode(true);
    stdin.setEncoding("utf8");
    stdin.on("data", onData);
    stdin.once("end", onEnd);
    stdout.on("resize", onResize);
    process.on("SIGWINCH", onResize);
    stdout.write(`${ESC}[?25l` + "\r\n".repeat(REGION_ROWS - 1));
    reserved = true;
    onFrame();
    frameTimer = setInterval(onFrame, FRAME_INTERVAL_MS);
    stdin.resume();
  } catch (error) {
    onException(error);
  }
}

export function main(args: readonly string[]): number | undefined {
  const options = parseArgs(args, process.env.KEYFLY_MUTE === "1");
  if (options.kind === "error") {
    process.stderr.write(`${USAGE}\nkeyfly: error: ${options.message}\n`);
    return 2;
  }
  if (options.kind === "help") {
    process.stdout.write(HELP);
    return 0;
  }
  if (options.kind === "version") {
    const { version } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
    process.stdout.write(`keyfly ${version}\n`);
    return 0;
  }
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    process.stderr.write("keyfly needs an interactive terminal (stdin and stdout must be TTYs).\n");
    return 1;
  }
  play(options);
}

// realpath also covers npm's symlinked bin; importing the parser in tests is inert.
if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const code = main(process.argv.slice(2));
  if (code !== undefined) {
    process.exitCode = code;
  }
}
