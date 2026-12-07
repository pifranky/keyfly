import assert from "node:assert/strict";
import { test } from "node:test";
import { advanceFly, BUZZ_MS, createFly, FLY_WIDTH, GAIT, LIFT_MS, nudgeFly, sprite, STUMBLE_MS, type Fly } from "../fly.js";

function press(fly: Fly, keys: string, start = 0, width = 40): Fly {
  for (const [index, key] of Array.from(keys).entries()) {
    fly = nudgeFly(fly, key, start + index * 100, width);
  }
  return fly;
}

test("each key nudges exactly the next leg; each tripod pushes after three presses", () => {
  let fly = createFly(1, 2);
  for (let index = 0; index < GAIT.length; index++) {
    const before = fly;
    const snapshot = JSON.stringify(before);
    fly = nudgeFly(fly, String(index), index * 100, 40);
    assert.equal(JSON.stringify(before), snapshot, "the input fly is immutable");
    assert.equal(fly.nextLeg, (index + 1) % 6);
    assert.equal(fly.steps, Math.floor((index + 1) / 3));
    assert.equal(fly.x, 2 + fly.steps);
    if (index % 3 !== 2) {
      assert.equal(fly.legs[GAIT[index]], "reaching");
      for (const leg of GAIT.filter((leg) => leg !== GAIT[index])) {
        assert.equal(fly.legs[leg], before.legs[leg]);
      }
    } else {
      assert.ok(Object.values(fly.legs).every((pose) => pose === "behind"));
    }
  }
  assert.deepEqual(GAIT, ["L1", "R2", "L3", "R1", "L2", "R3"]);
});

test("a nudge is visibly lifted for 80ms before landing forward", () => {
  const fly = nudgeFly(createFly(1, 2), "a", 0, 40);
  assert.equal(sprite(fly, LIFT_MS - 1).legs[5], "'");
  assert.equal(sprite(fly, LIFT_MS).legs[5], "\\");
  assert.equal(sprite(createFly(1, 2), 0).legs[5], "/");
});

test("flies turn at both edges and never walk off the track", () => {
  let fly = press(createFly(1, 32), "abc");
  assert.deepEqual([fly.x, fly.direction], [33, -1]);
  fly = press(fly, "def", 300);
  assert.deepEqual([fly.x, fly.direction], [32, -1]);
  fly = press(createFly(1, 1, -1), "abc");
  assert.deepEqual([fly.x, fly.direction], [0, 1]);
  fly = press(fly, "def", 300);
  assert.deepEqual([fly.x, fly.direction], [1, 1]);
  for (let index = 0; index < 900; index++) {
    fly = nudgeFly(fly, "abc"[index % 3], index * 100 + 600, 40);
    assert.ok(fly.x >= 0 && fly.x + FLY_WIDTH <= 40);
  }
  assert.equal(fly.steps, 302);
});

test("the same key twice stumbles, ignores drives, buzzes, and recovers on the injected clock", () => {
  let fly = press(createFly(1, 2), "aa");
  assert.equal(fly.phase, "stumbled");
  assert.equal(fly.stumbles, 1);
  assert.equal(fly.lastKey, null);
  assert.equal(nudgeFly(fly, "z", 200, 40), fly);
  const buzzAt = 100 + STUMBLE_MS;
  assert.equal(advanceFly(fly, buzzAt - 1).fly.phase, "stumbled");
  const recovery = advanceFly(fly, buzzAt);
  fly = recovery.fly;
  assert.equal(fly.phase, "buzzing");
  assert.deepEqual(recovery.events, [{ type: "buzz", flyId: 1 }]);
  assert.deepEqual(advanceFly(fly, buzzAt + 1).events, []);
  assert.equal(nudgeFly(fly, "z", buzzAt + 200, 40), fly);
  assert.equal(advanceFly(fly, buzzAt + BUZZ_MS - 1).fly.phase, "buzzing");
  fly = advanceFly(fly, buzzAt + BUZZ_MS).fly;
  assert.equal(fly.phase, "walking");
  assert.equal(fly.nextLeg, 0);
  assert.ok(Object.values(fly.legs).every((pose) => pose === "behind"));
  fly = nudgeFly(fly, "a", 1400, 40); // third press starts fresh
  assert.equal(fly.phase, "walking");
  assert.equal(fly.nextLeg, 1);
  fly = nudgeFly(fly, "a", 1500, 40); // fourth stumbles again
  assert.equal(fly.phase, "stumbled");
  assert.equal(fly.stumbles, 2);
});

test("a late clock update emits one buzz and finishes recovery", () => {
  const fly = press(createFly(1, 2), "aa");
  const late = advanceFly(fly, 5000);
  assert.equal(late.fly.phase, "walking");
  assert.equal(late.events.length, 1);
  assert.equal(advanceFly(late.fly, 6000).events.length, 0);
});

test("all sprite frames fit seven columns, and left-facing legs mirror pose and order", () => {
  const walking = press(createFly(1, 2), "a");
  const toppled = press(createFly(1, 2), "aa");
  const buzzing = advanceFly(toppled, 800).fly;
  for (const fly of [walking, toppled, buzzing]) {
    for (const now of [800, 870]) {
      for (const direction of [1, -1] as const) {
        for (const row of Object.values(sprite({ ...fly, direction }, now))) {
          assert.equal(row.length, FLY_WIDTH);
        }
      }
    }
  }
  assert.equal(sprite(walking, 100).legs, " ////\\/");
  assert.equal(sprite({ ...walking, direction: -1 }, 100).legs, "\\/\\\\\\\\ ");
  assert.notEqual(sprite(buzzing, 800).sky, sprite(buzzing, 870).sky);
});
