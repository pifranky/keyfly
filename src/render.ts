import { sprite } from "./fly.js";
import { characterWidth, fitText, textWidth } from "./text.js";
import { MIN_WIDTH, PROMPT_PREFIX, promptCapacity, type World } from "./world.js";

export const REGION_ROWS = 6;
const ESC = "\x1b";

function style(text: string, effect: string): string {
  return text ? `${ESC}[${effect}m${text}${ESC}[0m` : "";
}

export function render(world: World, width: number, color = true): string[] {
  width = Number.isFinite(width) ? Math.max(0, Math.floor(width)) : 80;
  if (width < MIN_WIDTH) {
    return ["", "", fitText(`keyfly needs ${MIN_WIDTH} columns`, width), "", "", fitText("resize to walk · esc to quit", width)];
  }
  const rows = Array.from({ length: 4 }, () => Array.from({ length: width }, () => ({ char: " ", ink: "" })));
  for (const fly of world.flies) {
    const frame = sprite(fly, world.now);
    for (const [y, row] of [frame.sky, frame.wings, frame.body, frame.legs].entries()) {
      for (const [offset, char] of Array.from(row).entries()) {
        const x = fly.x + offset;
        if (x >= 0 && x < width && char !== " ") {
          rows[y][x] = { char, ink: color ? (fly.id === 1 ? "36" : "35") : "" };
        }
      }
    }
  }
  const lines = rows.map((row) => {
    while (row.length && row[row.length - 1].char === " ") {
      row.pop();
    }
    let line = "";
    let ink = "";
    for (const cell of row) {
      if (ink !== cell.ink) {
        line += cell.ink ? `${ESC}[${cell.ink}m` : `${ESC}[0m`;
        ink = cell.ink;
      }
      line += cell.char;
    }
    return line + (ink ? `${ESC}[0m` : "");
  });

  // Reserve an extra cell even at the end of a full prompt. Inverse video is
  // functional cursor feedback, so NO_COLOR disables ink but keeps the cursor.
  const capacity = promptCapacity(width);
  let used = 0;
  let text = "";
  let cursorDrawn = false;
  for (const [index, cell] of world.cells.entries()) {
    const size = characterWidth(cell.char);
    if (used + size > capacity) {
      break;
    }
    if (index === world.cursor) {
      text += style(size === 0 ? ` ${cell.char}` : cell.char, "7");
      cursorDrawn = true;
    } else {
      text += cell.char;
    }
    used += size;
  }
  if (!cursorDrawn) {
    text += style(" ", "7");
  }
  lines.push((color ? style(PROMPT_PREFIX, "2") : PROMPT_PREFIX) + text);

  const ending = " · esc to quit";
  const detail = world.notice?.text ?? (world.egg
    ? `egg hatches in ${Math.max(0, Math.ceil((world.egg.hatchesAt - world.now) / 1000))}s` : "");
  const parts = [...(detail ? [detail] : []), ...world.flies.map((fly) => `fly ${fly.id}: ${fly.steps} steps`)];
  if (!detail || textWidth(`keyfly · ${detail}`) + textWidth(ending) <= width) {
    parts.unshift("keyfly");
  }
  // Drop whole trailing parts rather than cutting one in half (no dangling "·").
  const room = Math.max(0, width - textWidth(ending));
  let joined = "";
  for (const part of parts) {
    const next = joined ? `${joined} · ${part}` : part;
    if (textWidth(next) > room) {
      break;
    }
    joined = next;
  }
  const status = (joined || fitText(parts[0] ?? "", room)) + ending;
  lines.push(color ? style(status, "2") : status);
  return lines;
}
