import { advanceFly, createFly, FLY_WIDTH, nudgeFly, overlaps, type BuzzEvent, type Fly } from "./fly.js";
import { characterWidth, textWidth } from "./text.js";

export const MIN_WIDTH = 40;
export const PROMPT_PREFIX = "❯ ";
const NOTICE_MS = 3000;
const LEFT_HAND = new Set("`12345qwertasdfgzxcvb");

export type Key =
  | { readonly type: "printable"; readonly char: string }
  | { readonly type: "backspace" | "left" | "right" | "enter" | "escape" | "ctrl-c" | "ctrl-d" | "unknown" };

export interface PromptCell {
  readonly id: number;
  readonly char: string;
}

export interface Egg {
  readonly cellId: number;
  readonly hatchesAt: number;
}

export interface World {
  readonly width: number;
  readonly now: number;
  readonly hatchSeconds: number;
  readonly flies: readonly Fly[];
  readonly cells: readonly PromptCell[];
  readonly cursor: number;
  readonly nextCellId: number;
  readonly egg: Egg | null;
  readonly squashedEggs: number;
  readonly notice: { readonly text: string; readonly until: number } | null;
}

export interface Update {
  readonly world: World;
  readonly events: readonly BuzzEvent[];
}

function terminalWidth(width: number): number {
  return Number.isFinite(width) ? Math.max(0, Math.floor(width)) : 80;
}

function trackWidth(world: World): number {
  // A terminal narrower than MIN_WIDTH displays a warning and pauses walking.
  return Math.max(2 * FLY_WIDTH, world.width);
}

export function promptCapacity(width: number): number {
  return Math.max(0, width - textWidth(PROMPT_PREFIX) - 1); // always leave a cursor cell
}

export function promptText(world: World): string {
  return world.cells.map((cell) => cell.char).join("");
}

export function createWorld(width = 80, hatchSeconds = 30): World {
  if (!Number.isInteger(hatchSeconds) || hatchSeconds < 1 || hatchSeconds > 600) {
    throw new RangeError("hatch seconds must be an integer from 1 to 600");
  }
  width = terminalWidth(width);
  return {
    width, hatchSeconds, now: 0,
    flies: [createFly(1, Math.min(2, Math.max(0, width - FLY_WIDTH)))],
    cells: [], cursor: 0, nextCellId: 1, egg: null, squashedEggs: 0, notice: null,
  };
}

function notice(world: World, text: string): World {
  return { ...world, notice: { text, until: world.now + NOTICE_MS } };
}

function squash(world: World): World {
  return notice({ ...world, egg: null, squashedEggs: world.squashedEggs + 1 }, "egg squashed");
}

export function isShifted(char: string): boolean {
  return /^[A-Z~!@#$%^&*()_+{}|:"<>?]$/.test(char);
}

export function drivers(world: World, char: string): readonly (1 | 2)[] {
  if (isShifted(char)) {
    return [];
  }
  if (world.flies.length === 1) {
    return [1];
  }
  return char === " " ? [1, 2] : [LEFT_HAND.has(char) ? 1 : 2];
}

function hatch(world: World): World {
  const index = world.cells.findIndex((cell) => cell.id === world.egg?.cellId);
  if (index < 0) {
    return squash(world);
  }
  let first = world.flies[0];
  const edge = trackWidth(world) - FLY_WIDTH;
  const eggColumn = textWidth(PROMPT_PREFIX) + textWidth(world.cells.slice(0, index).map((cell) => cell.char).join(""));
  let x = Math.max(0, Math.min(edge, eggColumn));
  if (overlaps(x, first.x)) {
    const spaces = [first.x - FLY_WIDTH, first.x + FLY_WIDTH].filter((col) => col >= 0 && col <= edge);
    if (spaces.length) {
      x = spaces.sort((a, b) => Math.abs(a - x) - Math.abs(b - x))[0];
    } else {
      // While a very narrow terminal shows its resize warning, park the pair
      // side by side on the minimum virtual track rather than overlapping.
      first = { ...first, x: first.x < edge / 2 ? 0 : edge };
      x = first.x === 0 ? FLY_WIDTH : 0;
    }
  }
  return notice({
    ...world, egg: null, cells: world.cells.filter((_, i) => i !== index),
    cursor: world.cursor > index ? world.cursor - 1 : world.cursor,
    flies: [first, createFly(2, x, first.direction === 1 ? -1 : 1)],
  }, "a second fly hatched");
}

// All clocks are injected in milliseconds. These transitions never read the
// terminal, start timers, mutate their inputs, or perform any I/O.
export function step(world: World, now: number): Update {
  now = Math.max(world.now, now);
  const events: BuzzEvent[] = [];
  const flies = world.flies.map((fly) => {
    const advanced = advanceFly(fly, now);
    events.push(...advanced.events);
    return advanced.fly;
  });
  world = { ...world, now, flies, notice: world.notice && world.notice.until > now ? world.notice : null };
  if (world.egg && now >= world.egg.hatchesAt) {
    world = hatch(world);
  }
  return { world, events };
}

function insert(world: World, char: string, egg = false): World {
  if (textWidth(promptText(world)) + textWidth(char) > promptCapacity(world.width)) {
    return notice(world, "prompt is full");
  }
  const cell = { id: world.nextCellId, char };
  return {
    ...world, cells: [...world.cells.slice(0, world.cursor), cell, ...world.cells.slice(world.cursor)],
    cursor: world.cursor + 1, nextCellId: world.nextCellId + 1,
    egg: egg ? { cellId: cell.id, hatchesAt: world.now + world.hatchSeconds * 1000 } : world.egg,
  };
}

export function keyDown(world: World, key: Key, now: number): Update {
  const timed = step(world, now);
  world = timed.world;
  switch (key.type) {
    case "left":
      world = { ...world, cursor: Math.max(0, world.cursor - 1) };
      break;
    case "right":
      world = { ...world, cursor: Math.min(world.cells.length, world.cursor + 1) };
      break;
    case "backspace":
      if (world.cursor > 0) {
        const index = world.cursor - 1;
        if (world.cells[index].id === world.egg?.cellId) {
          world = squash(world);
        }
        world = { ...world, cells: world.cells.filter((_, i) => i !== index), cursor: index };
      }
      break;
    case "enter":
      if (world.egg) {
        world = squash(world);
      }
      world = { ...world, cells: [], cursor: 0 };
      break;
    case "printable": {
      const char = key.char;
      if (Array.from(char).length !== 1 || /[\x00-\x1f\x7f-\x9f\ud800-\udfff]/u.test(char)) {
        break;
      }
      if (isShifted(char)) {
        world = world.egg || world.flies.length >= 2
          ? notice(world, "two flies is enough chaos")
          : insert(world, ".", true);
        break;
      }
      world = insert(world, char);
      if (world.width >= MIN_WIDTH) {
        for (const id of drivers(world, char)) {
          const fly = world.flies.find((candidate) => candidate.id === id)!;
          const other = world.flies.find((candidate) => candidate.id !== id);
          const moved = nudgeFly(fly, char, world.now, trackWidth(world), other);
          world = { ...world, flies: world.flies.map((candidate) => candidate.id === id ? moved : candidate) };
        }
      }
      break;
    }
  }
  return { world, events: timed.events };
}

export function resizeWorld(world: World, width: number): World {
  width = terminalWidth(width);
  const capacity = promptCapacity(width);
  let used = 0;
  let count = 0;
  for (const cell of world.cells) {
    used += characterWidth(cell.char);
    if (used > capacity) {
      break;
    }
    count++;
  }
  const cells = world.cells.slice(0, count);
  if (world.egg && !cells.some((cell) => cell.id === world.egg?.cellId)) {
    world = squash(world);
  }
  const track = Math.max(2 * FLY_WIDTH, width);
  let flies = world.flies.map((fly) => ({ ...fly, x: Math.max(0, Math.min(track - FLY_WIDTH, fly.x)) }));
  if (flies.length === 2) {
    const [left, right] = [...flies].sort((a, b) => a.x - b.x || a.id - b.id);
    const x = Math.min(left.x, track - 2 * FLY_WIDTH);
    flies = flies.map((fly) => ({ ...fly, x: fly.id === left.id ? x : Math.max(x + FLY_WIDTH, right.x) }));
  }
  return { ...world, width, cells, flies, cursor: Math.min(world.cursor, cells.length) };
}

export function summary(world: World): string {
  const parts = world.flies.map((fly) =>
    `fly ${fly.id} walked ${fly.steps} ${fly.steps === 1 ? "step" : "steps"} (${fly.stumbles} ${fly.stumbles === 1 ? "stumble" : "stumbles"})`);
  if (world.egg) {
    parts.push("an unhatched egg");
  }
  if (world.squashedEggs) {
    parts.push(`${world.squashedEggs} ${world.squashedEggs === 1 ? "egg" : "eggs"} squashed`);
  }
  return `keyfly: ${parts.join(" · ")}`;
}
