import assert from "node:assert/strict";
import { test } from "node:test";
import { render, REGION_ROWS } from "../render.js";
import { textWidth } from "../text.js";
import { createWorld, keyDown, resizeWorld, step, type World } from "../world.js";

const strip = (line: string): string => line.replace(/\x1b\[[0-9;]*m/g, "");

function type(world: World, text: string): World {
  for (const char of text) {
    world = keyDown(world, { type: "printable", char }, world.now).world;
  }
  return world;
}

test("the six inline rows contain the typed text and an inverse-video cursor", () => {
  let world = type(createWorld(), "hello world");
  world = keyDown(world, { type: "left" }, 0).world;
  const lines = render(world, 80);
  assert.equal(lines.length, REGION_ROWS);
  assert.ok(strip(lines[4]).startsWith("❯ hello world"));
  assert.match(lines[4], /\x1b\[7md\x1b\[0m/);
  assert.match(strip(lines[5]), /fly 1: 1 steps/); // h/e/l push before the repeated l stumbles
});

test("every frame fits its width, including narrow terminals, buzzes and two flies", () => {
  const egg = type(createWorld(120, 1), "abcdefghijklmnopqrstuvwxyzabcdefghiA");
  const pair = step(egg, 1000).world;
  const stumble = type(pair, "qq");
  const buzz = step(stumble, 1700).world;
  for (let width = 0; width <= 120; width++) {
    for (const state of [egg, pair, stumble, buzz]) {
      for (const color of [true, false]) {
        const lines = render(resizeWorld(state, width), width, color);
        assert.equal(lines.length, REGION_ROWS);
        for (const line of lines) {
          assert.ok(Array.from(strip(line)).length <= width, `${width}: ${JSON.stringify(line)}`);
        }
      }
    }
  }
});

test("NO_COLOR rendering keeps functional inverse cursor feedback and removes ink/dim", () => {
  const world = step(type(createWorld(80, 1), "A"), 1000).world;
  const colorful = render(world, 80, true).join("\n");
  assert.match(colorful, /\x1b\[36m/);
  assert.match(colorful, /\x1b\[35m/);
  const plain = render(world, 80, false).join("\n");
  assert.doesNotMatch(plain, /\x1b\[(?:2|3[0-9])m/);
  assert.match(plain, /\x1b\[7m \x1b\[0m/);
});

test("the egg countdown and squash/full-nest notices remain readable at 40 columns", () => {
  let world = type(createWorld(40), "A");
  assert.match(strip(render(world, 40)[5]), /egg hatches in 30s/);
  world = step(world, 13500).world;
  assert.match(strip(render(world, 40)[5]), /egg hatches in 17s/);
  world = type(world, "B");
  assert.match(strip(render(world, 40)[5]), /two flies is enough chaos/);
  world = keyDown(world, { type: "backspace" }, world.now).world;
  assert.match(strip(render(world, 40)[5]), /egg squashed/);
});

test("wide Unicode input reserves terminal cells and cannot overfill the prompt", () => {
  let world = type(createWorld(40), "界🙂é".repeat(20));
  assert.equal(textWidth("界🙂é"), 5);
  assert.ok(textWidth(world.cells.map((cell) => cell.char).join("")) <= 37);
  for (let width = 40; width <= 80; width++) {
    world = resizeWorld(world, width);
    assert.ok(textWidth(strip(render(world, width, false)[4])) <= width);
  }
});

test("a crowded status line drops whole parts instead of leaving a dangling separator", () => {
  let world = type(createWorld(62, 1), "watch it walk!");
  world = step(world, 1000).world;
  assert.equal(world.flies.length, 2);
  for (const width of [40, 50, 62]) {
    const status = strip(render(resizeWorld(world, width), width)[5]);
    assert.doesNotMatch(status, /· ·|· $/, `width ${width}: ${status}`);
    assert.match(status, /esc to quit$/);
    assert.ok(textWidth(status) <= width);
  }
});
