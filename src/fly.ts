export const FLY_WIDTH = 7;
export const LIFT_MS = 80;
export const STUMBLE_MS = 700;
export const BUZZ_MS = 500;

export const GAIT = ["L1", "R2", "L3", "R1", "L2", "R3"] as const;
export const LEG_ORDER = ["L3", "R3", "L2", "R2", "L1", "R1"] as const;
export type Leg = typeof GAIT[number];
export type Pose = "behind" | "reaching";
export type Direction = 1 | -1;

export interface Fly {
  readonly id: 1 | 2;
  readonly x: number;
  readonly direction: Direction;
  readonly legs: Readonly<Record<Leg, Pose>>;
  readonly liftedUntil: Readonly<Partial<Record<Leg, number>>>;
  readonly nextLeg: number;
  readonly lastKey: string | null;
  readonly phase: "walking" | "stumbled" | "buzzing";
  readonly phaseStartedAt: number;
  readonly phaseUntil: number;
  readonly steps: number;
  readonly stumbles: number;
}

export interface BuzzEvent {
  readonly type: "buzz";
  readonly flyId: 1 | 2;
}

function standing(): Record<Leg, Pose> {
  return { L1: "behind", R1: "behind", L2: "behind", R2: "behind", L3: "behind", R3: "behind" };
}

export function createFly(id: 1 | 2, x: number, direction: Direction = 1): Fly {
  return {
    id, x, direction, legs: standing(), liftedUntil: {}, nextLeg: 0, lastKey: null,
    phase: "walking", phaseStartedAt: 0, phaseUntil: 0, steps: 0, stumbles: 0,
  };
}

export function stumble(fly: Fly, now: number): Fly {
  if (fly.phase !== "walking") {
    return fly;
  }
  return {
    ...fly, phase: "stumbled", phaseStartedAt: now, phaseUntil: now + STUMBLE_MS,
    lastKey: null, liftedUntil: {}, stumbles: fly.stumbles + 1,
  };
}

export function advanceFly(fly: Fly, now: number): { fly: Fly; events: BuzzEvent[] } {
  const events: BuzzEvent[] = [];
  if (fly.phase === "stumbled" && now >= fly.phaseUntil) {
    const start = fly.phaseUntil;
    fly = { ...fly, phase: "buzzing", phaseStartedAt: start, phaseUntil: start + BUZZ_MS };
    events.push({ type: "buzz", flyId: fly.id });
  }
  // A late clock update can cross both boundaries; the buzz still fires just once.
  if (fly.phase === "buzzing" && now >= fly.phaseUntil) {
    fly = {
      ...fly, phase: "walking", phaseStartedAt: fly.phaseUntil, phaseUntil: 0,
      legs: standing(), liftedUntil: {}, nextLeg: 0, lastKey: null,
    };
  }
  return { fly, events };
}

export function overlaps(a: number, b: number): boolean {
  return Math.abs(a - b) < FLY_WIDTH;
}

// Advance time before calling this. Lift is visual; logical landings happen on
// the keypress, so even a fast three-key burst produces exactly one push.
export function nudgeFly(fly: Fly, key: string, now: number, width: number, other?: Fly): Fly {
  if (fly.phase !== "walking") {
    return fly;
  }
  if (fly.lastKey === key) {
    return stumble(fly, now);
  }

  const leg = GAIT[fly.nextLeg];
  const legs = { ...fly.legs, [leg]: "reaching" as const };
  const next: Fly = {
    ...fly, legs, lastKey: key, nextLeg: (fly.nextLeg + 1) % GAIT.length,
    liftedUntil: { ...fly.liftedUntil, [leg]: now + LIFT_MS },
  };
  const tripod = fly.nextLeg < 3 ? GAIT.slice(0, 3) : GAIT.slice(3);
  if (!tripod.every((member) => legs[member] === "reaching")) {
    return next;
  }

  const edge = Math.max(0, width - FLY_WIDTH);
  let direction = fly.direction;
  let x = fly.x + direction;
  if (x < 0 || x > edge) {
    direction = direction === 1 ? -1 : 1;
    x = Math.max(0, Math.min(edge, fly.x + direction));
  }
  if (other && overlaps(x, other.x)) {
    // Bumping turns the fly around, so two flies facing each other can't jam.
    return stumble({ ...next, direction: fly.direction === 1 ? -1 : 1 }, now);
  }
  for (const member of tripod) {
    legs[member] = "behind";
  }
  if (x === edge) {
    direction = -1;
  } else if (x === 0) {
    direction = 1;
  }
  return { ...next, x, direction, steps: fly.steps + (x === fly.x ? 0 : 1) };
}

const MIRROR: Readonly<Record<string, string>> = {
  "/": "\\", "\\": "/", "(": ")", ")": "(", "<": ">", ">": "<",
};

function mirror(row: string): string {
  return Array.from(row).reverse().map((ch) => MIRROR[ch] ?? ch).join("");
}

export interface Sprite {
  readonly sky: string;
  readonly wings: string;
  readonly body: string;
  readonly legs: string;
}

export function sprite(fly: Fly, now: number): Sprite {
  let frame: Sprite;
  if (fly.phase === "stumbled") {
    frame = { sky: "       ", wings: "       ", body: " (x_x)o", legs: "< / \\ >" };
  } else {
    let wings = " \\\\ //";
    let sky = "       ";
    if (fly.phase === "buzzing") {
      const high = Math.floor((now - fly.phaseStartedAt) / 65) % 2 === 0;
      sky = high ? " \\   / " : "       ";
      wings = high ? "  \\ /  " : " -- -- ";
    }
    const legs = " " + LEG_ORDER.map((leg) => {
      if ((fly.liftedUntil[leg] ?? 0) > now) {
        return "'";
      }
      return fly.legs[leg] === "behind" ? "/" : "\\";
    }).join("");
    frame = { sky, wings: wings.padEnd(FLY_WIDTH), body: "(@@@)o ", legs };
  }
  if (fly.direction === 1) {
    return frame;
  }
  return { sky: mirror(frame.sky), wings: mirror(frame.wings), body: mirror(frame.body), legs: mirror(frame.legs) };
}
