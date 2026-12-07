import assert from "node:assert/strict";
import { test } from "node:test";
import { createFly, FLY_WIDTH, overlaps } from "../fly.js";
import { createWorld, drivers, isShifted, keyDown, promptCapacity, promptText, resizeWorld, step, summary, type Key, type World } from "../world.js";

function press(world: World, char: string, now = world.now): World {
  return keyDown(world, { type: "printable", char }, now).world;
}

function edit(world: World, type: Key["type"]): World {
  assert.notEqual(type, "printable");
  return keyDown(world, { type } as Key, world.now).world;
}

function type(world: World, text: string): World {
  for (const ch of text) {
    world = press(world, ch);
  }
  return world;
}

function pair(): World {
  return step(press(createWorld(80, 1), "A"), 1000).world;
}

test("printables insert at the cursor; editing never drives a fly and Enter runs nothing", () => {
  let world = type(createWorld(), "abc");
  const fly = world.flies[0];
  world = edit(world, "left");
  world = edit(world, "backspace");
  assert.equal(promptText(world), "ac");
  assert.equal(world.cursor, 1);
  assert.deepEqual(world.flies[0], fly);
  world = press(world, "z");
  assert.equal(promptText(world), "azc");
  world = edit(world, "right");
  assert.equal(world.cursor, 3);
  const beforeClear = world.flies;
  world = edit(world, "enter");
  assert.equal(promptText(world), "");
  assert.equal(world.cursor, 0);
  assert.deepEqual(world.flies, beforeClear);
});

test("every shifted key inserts one egg instead of its character or a leg nudge", () => {
  for (const char of "ABCDEFGHIJKLMNOPQRSTUVWXYZ~!@#$%^&*()_+{}|:\"<>?") {
    assert.equal(isShifted(char), true);
    const before = createWorld();
    const world = press(before, char, 100);
    assert.equal(promptText(world), ".");
    assert.equal(world.cursor, 1);
    assert.equal(world.egg?.cellId, world.cells[0].id);
    assert.equal(world.egg?.hatchesAt, 30100);
    assert.deepEqual(world.flies, before.flies);
    assert.equal(promptText(before), "", "world transitions leave their input intact");
  }
  for (const char of "az09[];',./=-` ") {
    assert.equal(isShifted(char), false);
  }
});

test("a shifted key lays its period at the text cursor", () => {
  let world = edit(type(createWorld(), "abc"), "left");
  world = press(world, "Z");
  assert.equal(promptText(world), "ab.c");
  assert.equal(world.cursor, 3);
  assert.equal(world.cells[2].id, world.egg?.cellId);
});

test("eggs hatch at exactly hatch-seconds, remove their dot, and face opposite fly 1", () => {
  let world = type(createWorld(80, 3), "abcdefghijk");
  world = press(world, "A", 100);
  assert.equal(step(world, 3099).world.flies.length, 1);
  const hatched = step(world, 3100).world;
  assert.equal(hatched.flies.length, 2);
  assert.equal(hatched.egg, null);
  assert.equal(promptText(hatched), "abcdefghijk");
  assert.equal(hatched.cursor, 11);
  assert.equal(hatched.flies[1].x, 13);
  assert.equal(hatched.flies[1].direction, -hatched.flies[0].direction);
  assert.equal(world.flies.length, 1);
  assert.equal(step(hatched, 100000).world.flies.length, 2);
});

test("hatching on an occupied column uses the nearest free space and stays in bounds", () => {
  const world = pair();
  assert.equal(world.flies[1].x, world.flies[0].x + FLY_WIDTH);
  assert.equal(overlaps(world.flies[0].x, world.flies[1].x), false);
  let edge = type(createWorld(40, 1), "abcdefghijklmnopqrstuvwxyzabcdefghi");
  edge = press(edge, "A");
  edge = step(edge, 1000).world;
  assert.ok(edge.flies[1].x + FLY_WIDTH <= 40);
});

test("the egg follows its identity as text is inserted or deleted around it", () => {
  let world = press(createWorld(80, 1), "A");
  const id = world.egg!.cellId;
  world = press(world, "."); // an ordinary dot, not a second egg
  world = edit(world, "backspace");
  assert.equal(world.egg?.cellId, id);
  world = edit(world, "left");
  world = press(world, "a");
  assert.equal(promptText(world), "a.");
  assert.equal(world.egg?.cellId, id);
  world = step(world, 1000).world;
  assert.equal(promptText(world), "a");
  assert.equal(world.cursor, 1);
  assert.equal(world.flies.length, 2);
});

test("backspace squashes the actual egg, even after its column changes", () => {
  let world = press(createWorld(80, 1), "A");
  world = edit(world, "left");
  world = press(world, "b");
  world = edit(world, "right");
  world = edit(world, "backspace");
  assert.equal(promptText(world), "b");
  assert.equal(world.egg, null);
  assert.equal(world.squashedEggs, 1);
  assert.equal(world.notice?.text, "egg squashed");
  assert.equal(step(world, 5000).world.flies.length, 1);
  assert.match(summary(world), /1 egg squashed/);
});

test("Enter squashes an unhatched egg and allows a later egg", () => {
  let world = press(createWorld(), "A");
  world = edit(world, "enter");
  assert.equal(world.egg, null);
  assert.equal(promptText(world), "");
  assert.equal(world.squashedEggs, 1);
  assert.equal(world.notice?.text, "egg squashed");
  world = press(world, "B");
  assert.ok(world.egg);
  assert.match(summary(world), /unhatched egg/);
});

test("there is at most one egg and two flies; extra shift presses only set a notice", () => {
  let world = press(createWorld(80, 1), "A");
  const egg = world.egg;
  world = press(world, "!");
  assert.equal(world.egg, egg);
  assert.equal(promptText(world), ".");
  assert.equal(world.notice?.text, "two flies is enough chaos");
  world = step(world, 1000).world;
  world = press(world, "Z");
  assert.equal(promptText(world), "");
  assert.equal(world.egg, null);
  assert.equal(world.notice?.text, "two flies is enough chaos");
  world = step(world, 100000).world;
  assert.equal(world.flies.length, 2);
  assert.equal(world.notice, null);
});

test("all printable keys drive fly 1 before hatching; after hatch the keyboard splits", () => {
  assert.deepEqual(drivers(createWorld(), "p"), [1]);
  let world = pair();
  for (const char of "`12345qwertasdfgzxcvb") {
    assert.deepEqual(drivers(world, char), [1]);
  }
  for (const char of "67890-yuiop[]=hjkl;'nm,./\\界") {
    assert.deepEqual(drivers(world, char), [2]);
  }
  assert.deepEqual(drivers(world, " "), [1, 2]);
  assert.deepEqual(drivers(world, "A"), []);
  world = press(world, "q");
  assert.deepEqual(world.flies.map((fly) => fly.nextLeg), [1, 0]);
  world = press(world, "p");
  assert.deepEqual(world.flies.map((fly) => fly.nextLeg), [1, 1]);
  world = press(world, " ");
  assert.deepEqual(world.flies.map((fly) => fly.nextLeg), [2, 2]);
  assert.equal(promptText(world), "qp ");
  world = press(world, " ");
  assert.deepEqual(world.flies.map((fly) => fly.phase), ["stumbled", "stumbled"]);
});

test("a push into the other fly bumps and stumbles rather than overlapping", () => {
  let world: World = { ...createWorld(), flies: [createFly(1, 5), createFly(2, 12, -1)] };
  world = type(world, "qwe");
  assert.deepEqual(world.flies.map((fly) => fly.x), [5, 12]);
  assert.equal(world.flies[0].steps, 0);
  assert.equal(world.flies[0].stumbles, 1);
  assert.equal(world.flies[0].phase, "stumbled");
  assert.equal(world.flies[0].direction, -1, "a bump turns the fly around so the pair can't jam");
  world = press(world, "r", 100);
  assert.equal(promptText(world), "qwer", "ignored drives still type");
  assert.equal(world.flies[0].nextLeg, 3);
  const recovery = step(world, 700);
  assert.deepEqual(recovery.events, [{ type: "buzz", flyId: 1 }]);
  assert.equal(step(recovery.world, 1200).world.flies[0].nextLeg, 0);
});

test("prompt capacity ignores extra text but still drives the fly; resize trims and squashes", () => {
  let world = type(createWorld(40), "abcdefghijklmnopqrstuvwxyzabcdefghijk");
  assert.equal(promptText(world).length, promptCapacity(40));
  const pointer = world.flies[0].nextLeg;
  world = press(world, "z");
  assert.equal(promptText(world).length, 37);
  assert.equal(world.flies[0].nextLeg, (pointer + 1) % 6);
  world = type(createWorld(80), "abcdefghijklmnopqrstuvwxyzabcdefghijk");
  world = press(world, "A");
  world = resizeWorld(world, 40);
  assert.equal(promptText(world).length, 37);
  assert.equal(world.cursor, 37);
  assert.equal(world.egg, null);
  assert.equal(world.squashedEggs, 1);
});

test("resizing repositions both flies within the track without overlap", () => {
  let world: World = { ...pair(), flies: [createFly(1, 65), createFly(2, 73, -1)] };
  world = resizeWorld(world, 40);
  assert.equal(world.width, 40);
  for (const fly of world.flies) {
    assert.ok(fly.x >= 0 && fly.x + FLY_WIDTH <= 40);
  }
  assert.equal(overlaps(world.flies[0].x, world.flies[1].x), false);
  world = resizeWorld(press(createWorld(80, 1), "A"), 5);
  world = step(world, 1000).world;
  assert.ok(world.flies.every((fly) => Number.isFinite(fly.x)));
  assert.equal(overlaps(world.flies[0].x, world.flies[1].x), false);
});

test("summary includes both flies and their walking and stumbling totals", () => {
  const world: World = { ...pair(), flies: [
    { ...createFly(1, 2), steps: 42, stumbles: 3 },
    { ...createFly(2, 20, -1), steps: 9, stumbles: 1 },
  ] };
  assert.equal(summary(world), "keyfly: fly 1 walked 42 steps (3 stumbles) · fly 2 walked 9 steps (1 stumble)");
});
