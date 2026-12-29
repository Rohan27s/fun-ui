/**
 * Caterpillar loader - what he does.
 *
 * Every seventh of the progress is a bite, and every bite is another ball on
 * his body. He follows your number, not a recording: stop and he waits, jump
 * and he hurries, go back and the leaf grows again. Only the ending has a
 * script. caterpillar.ts draws whatever comes out of here.
 *
 * MIT licensed. Made by Rohan Gotwal - https://x.com/rohangotwal
 */

/* -------------------------------------------------------------------------- */
/*  Maths                                                                     */
/* -------------------------------------------------------------------------- */

export type Vec3 = [number, number, number];

export const TAU = Math.PI * 2;
export const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const mix = (a: number, b: number, k: number) => a + (b - a) * k;
export const rand = (a = 0, b = 1) => a + (b - a) * Math.random();
/** 0 before a, 1 after b, eased between. */
export const smooth = (x: number, a = 0, b = 1) => {
  const u = clamp((x - a) / (b - a));
  return u * u * (3 - 2 * u);
};
/** Up at a, down again by b. */
const pulse = (x: number, a: number, b: number, ease = 0.08) => smooth(x, a, a + ease) * (1 - smooth(x, b - ease, b));
/** One soft hill between a and b. */
const hump = (x: number, a: number, b: number) => (x <= a || x >= b ? 0 : Math.sin((Math.PI * (x - a)) / (b - a)) ** 2);
/** A wobble that starts at 0 and dies away. */
const wobble = (t: number, speed: number, fades: number) => (t < 0 ? 0 : Math.exp(-t / fades) * Math.sin(TAU * speed * t));
/** 0 to 1, a bit past it and back. */
const spring = (x: number, past = 1.9) => {
  const u = clamp(x) - 1;
  return u <= -1 ? 0 : 1 + (past + 1) * u ** 3 + past * u * u;
};

/* -------------------------------------------------------------------------- */
/*  Where things are. x runs along the bar, y away from you, z up.            */
/* -------------------------------------------------------------------------- */

/** The bottom of the hollow the leaf lies in, a little below the page. */
export const FLOOR = -0.11;
/** The leaf, from its stem to its tip. */
export const LEAF = { from: -3.36, to: 3.66 };

const BITES = 7;
/** The progress at which he takes each bite. The tip of the leaf stays until 100. */
const TAKES = [13, 27, 42, 56, 70, 84, 97];
/** Where the last ball of his body sits, and how far apart they are. */
const TAIL = -2.76;
const APART = 0.7;
const seat = (k: number) => TAIL + APART * k;
/** Where the leaf starts after each bite. */
const EDGE = [-3.62, ...Array.from({ length: BITES }, (_, i) => (i < 6 ? seat(i + 1) + 0.36 : 2.8)), 3.7];
const edge = (eaten: number) => {
  const i = Math.min(BITES, Math.floor(clamp(eaten, 0, BITES + 1)));
  return mix(EDGE[i]!, EDGE[i + 1]!, eaten - i);
};

/* The scripts, in seconds. From going for the last bite to the pop... */
const END = { shut: 0.14, last: 0.6, gulp: 0.98, burp: 1.38, shake: 1.92, rainbow: 2.0, pop: 2.74 };
const RIPPLE = 0.07;
/** ...from the pop... */
const OUT = { wings: 0.52, done: 0.6, twirl: 1.34, rests: 3.6, stays: 9 };
/** ...and from a new leaf to the little one's first look at it. */
const NEW = { rolled: 0.55, hop: 0.3, lands: [0.68, 0.94, 1.12], dive: 0.58, kiss: 1.5, wake: 1.6, leave: 1.96, hungry: 2 } as const;
const GRAVITY = 15;

/* -------------------------------------------------------------------------- */
/*  Colours, in linear light                                                  */
/* -------------------------------------------------------------------------- */

export const YELLOW: Vec3 = [0.965, 0.61, 0.085];
export const PINK: Vec3 = [0.9, 0.105, 0.235];
export const PEACH: Vec3 = [0.96, 0.43, 0.33];
export const BLUE: Vec3 = [0.105, 0.25, 0.8];
export const SKY: Vec3 = [0.24, 0.64, 0.9];
export const ORANGE: Vec3 = [0.93, 0.3, 0.04];
export const AMBER: Vec3 = [0.985, 0.64, 0.2];
export const VIOLET: Vec3 = [0.42, 0.17, 0.78];
export const LILAC: Vec3 = [0.69, 0.45, 0.93];
export const CORAL: Vec3 = [0.95, 0.24, 0.18];
const BELCH: Vec3 = [0.56, 0.76, 0.3];
/** What each ball turns into before the pop, tail first. */
const RAINBOW = [PINK, ORANGE, SKY, VIOLET, CORAL, BLUE, PINK];
const CONFETTI = [YELLOW, PINK, BLUE, ORANGE, SKY, PINK, VIOLET, BLUE];

/* -------------------------------------------------------------------------- */
/*  What there is to draw                                                     */
/* -------------------------------------------------------------------------- */

/** What a face can do. All of these glide to where they should be. */
interface Mood {
  /** Turned to the right, nodding down, tilted: in radians, from facing you. */
  turn: number;
  nod: number;
  tilt: number;
  /** Which way the eyes look: right and up. 0, 0 is at you. */
  lookX: number;
  lookY: number;
  /** How big the eyes are, and how much of them is pupil (smaller is more). */
  wide: number;
  pupil: number;
  /** 1 is eyes shut from joy, -1 is asleep. */
  happy: number;
  /** Eyes screwed shut. */
  squeeze: number;
  /** Which way the mouth curls, and how far it's open. */
  smile: number;
  open: number;
  /** Feelers hanging down. */
  droop: number;
  blush: number;
  /** Cheeks full of leaf. */
  cheeks: number;
  /** Radius of the head. */
  size: number;
}

export interface Head extends Mood {
  p: Vec3;
  squash: Vec3;
  blink: number;
  /** A trembling lip, feelers swinging, and a tongue going round, 0 to 1. */
  tremble: number;
  sway: number;
  lick: number;
  /** 0 to 1: how much has grown on it. */
  eyes: number;
  feelers: number;
  mouth: number;
}

export interface Ball {
  p: Vec3;
  r: number;
  color: Vec3;
  /** 0 to 1: how far off the page, where its shadow fades. */
  lift: number;
}

export interface Scene {
  /** The leaf is there between these two. */
  front: number;
  reveal: number;
  /** A new leaf unrolling: where the roll is, and how thick. */
  roll: { x: number; r: number } | null;
  balls: Ball[];
  crumbs: { p: Vec3; r: number; turn: number }[];
  head: Head | null;
  /** A drop of sweat on his brow. */
  sweat: { slide: number; size: number } | null;
  butterfly: { head: Head; size: number; flap: number; late: number; lift: number } | null;
  heart: { p: Vec3; size: number; tilt: number } | null;
  /** What the number under the bar is up to, in ems and radians. */
  number: { x: number; y: number; turn: number; size: number };
}

const AWAKE: Mood = {
  turn: 0.34, nod: 0.1, tilt: 0, lookX: 0.8, lookY: -0.14, wide: 0.8, pupil: 0.6, happy: 0, squeeze: 0,
  smile: 1.45, open: 0, droop: 0, blush: 0.75, cheeks: 0, size: 0.5,
};
/** How quickly each one glides. */
const QUICK: Mood = {
  turn: 15, nod: 15, tilt: 12, lookX: 30, lookY: 30, wide: 22, pupil: 16, happy: 28, squeeze: 28,
  smile: 16, open: 34, droop: 9, blush: 7, cheeks: 16, size: 12,
};
function glide(mood: Mood, to: Mood, dt: number) {
  for (const key of Object.keys(mood) as (keyof Mood)[]) mood[key] += (to[key] - mood[key]) * (1 - Math.exp(-dt * QUICK[key]));
}

interface Bit {
  color: Vec3;
  r: number;
  from: [number, number, number];
  to: [number, number];
  /** Seconds to the ground, how much of that the next bounce takes, and when it's gone. */
  falls: number;
  bounce: number;
  ends: number;
}
interface Puff {
  color: Vec3;
  x: number;
  v: Vec3;
  r: number;
  ends: number;
}
interface Crumb {
  at: number;
  p: Vec3;
  v: Vec3;
  r: number;
  turn: number;
  spin: number;
  /** The one that comes back up with the burp takes its time. */
  slow: boolean;
}

/** The little yellow one that is left after the pop, waiting next to the bar. */
const LITTLE: Bit = { color: YELLOW, r: 0.17, from: [-2.9, -0.05, 0.42], to: [-3.6, 1.05], falls: 0.74, bounce: 0.34, ends: Infinity };

/** Where a falling ball is `s` seconds after the pop: down, two bounces, a short roll. */
function fall(b: Bit, s: number): Vec3 {
  const second = b.falls * b.bounce * 1.25;
  const third = second * 0.45;
  const high = (t: number, long: number) => b.r + (GRAVITY / 2) * t * (long - t);
  let z = b.r;
  if (s < b.falls) z = b.from[2] + ((b.r - b.from[2]) / b.falls + (GRAVITY * b.falls) / 2) * s - (GRAVITY / 2) * s * s;
  else if (s < b.falls + second) z = high(s - b.falls, second);
  else if (s < b.falls + second + third) z = high(s - b.falls - second, third);
  const k = Math.min(1, s / b.falls) + 0.13 * (1 - Math.exp(-3.2 * Math.max(0, s - b.falls)));
  return [mix(b.from[0], b.to[0], k), mix(b.from[1], b.to[1], k), z];
}

/** Leaning back, then snapping forward: `u` seconds from the bite. */
const lunge = (u: number, back = 1) => {
  if (u < -0.32) return 0;
  if (u < -0.14) return -0.1 * back * smooth(u, -0.32, -0.14);
  if (u < 0) return mix(-0.1 * back, 1 + 0.13 * back, ((u + 0.14) / 0.14) ** 1.7);
  return mix(1 + 0.13 * back, 1, smooth(u, 0, 0.2));
};

export interface Acting {
  scene: Scene;
  set(value: number): void;
  /** Lets some time pass. */
  step(dt: number): void;
  /** Reduced motion: simply shows where your progress has got him. */
  settle(): void;
  /** Whether anything still moves. */
  busy(): boolean;
}

export function createActing({ onFull, onDone }: { onFull?: () => void; onDone?: () => void }): Acting {
  let value = 0;
  let clock = 0;
  /** Pieces eaten, the one he's about to eat included. */
  let count = 0;
  /** The bites that still move him along, and the ones that don't any more. */
  let moves: { at: number; way: 1 | -1 }[] = [];
  let settled = 0;
  let latest = -9;
  /** When each ball of his body arrived, and when it went again. */
  const came = new Array<number>(BITES).fill(-9);
  const went = new Array<number>(BITES).fill(-9);

  /** When the scripts began, if they have. */
  let ending: number | null = null;
  let popped: number | null = null;
  let renewed: number | null = null;
  let leaving: number | null = null;
  let twirled = -9;
  const since = (at: number | null) => (at === null ? -99 : clock - at);
  let told = 0; // 1 once onFull has been called, 2 after onDone

  let fat = 1;
  let blink = rand(0.8, 2.4);
  let glance = rand(1.2, 2.4);
  let bits: Bit[] = [];
  let puffs: Puff[] = [];
  let crumbs: Crumb[] = [];
  let nudges: { at: number; hard: number }[] = []; // the number, when something happens to it
  const his: Mood = { ...AWAKE };
  const hers: Mood = { ...AWAKE };

  const scene: Scene = {
    front: EDGE[0]!, reveal: 9, roll: null, balls: [], crumbs: [], head: null, sweat: null, butterfly: null, heart: null,
    number: { x: 0, y: 0, turn: 0, size: 1 },
  };

  /** Seconds since he went for the last bite. The bite, the gulp and the pop follow from it. */
  const end = () => since(ending);
  const eating = () => popped === null || renewed !== null;

  function spill(at: number, x: number) {
    for (let k = 0; k < 5; k++)
      crumbs.push({
        at, p: [x, rand(-0.35, 0.1), 0.22], v: [rand(-0.5, 2.1), rand(-1.9, -0.2), rand(2, 3.9)],
        r: rand(0.044, 0.078), turn: rand(0, 6), spin: rand(-9, 9), slow: false,
      });
  }

  function pop() {
    popped = clock;
    twirled = clock + OUT.twirl - OUT.rests;
    bits = [];
    puffs = [];
    // balls with a place to land each, clear of the bar, the words and the butterfly
    for (let tries = 0; bits.length < 30 && tries < 1500; tries++) {
      const [x, y] = [rand(-3.75, 3.75), rand(-2.75, 3.2)];
      if ((y > -2.1 && y < 1.15) || (y > 0 && Math.abs(x) < 1.7)) continue;
      if (Math.hypot(x - LITTLE.to[0], y - LITTLE.to[1]) < 0.7 || bits.some((b) => Math.hypot(b.to[0] - x, b.to[1] - y) < 0.66)) continue;
      bits.push({
        color: CONFETTI[bits.length % CONFETTI.length]!, r: rand(0.075, 0.16), from: [clamp(x * 0.72 + rand(-0.5, 0.5), -3, 2.7), -0.05, rand(0.25, 0.85)],
        to: [x, y], falls: rand(0.58, 0.9), bounce: rand(0.25, 0.45), ends: rand(1.3, 1.9),
      });
    }
    for (let j = 0; j <= BITES; j++)
      for (let i = 0; i < 4; i++) {
        const a = ((i + 0.5) / 4) * Math.PI * 1.25 - 0.4 + rand(-0.25, 0.25);
        const v = rand(2.2, 4.4);
        puffs.push({
          color: j < BITES ? RAINBOW[j]! : YELLOW, x: seat(j), r: rand(0.19, 0.33), ends: rand(0.34, 0.58),
          v: [Math.cos(a) * v * 0.62 + (j - 3.6) * 0.42, Math.sin(a) * v * 0.55 - 0.3, rand(1.2, 3)],
        });
      }
    Object.assign(hers, AWAKE, { turn: 0, nod: 0, lookX: 0, lookY: 0, wide: 1.4, pupil: 0.62, happy: 0, open: 0.3, blush: 0.8, size: 0.4 });
  }

  /** A new leaf, and the little one that was left over. */
  function renew() {
    renewed = clock;
    ending = null;
    count = settled = told = 0;
    moves = [];
    latest = clock + NEW.hungry - 0.36;
    came.fill(-9);
    went.fill(-9);
    fat = 1;
    Object.assign(his, AWAKE, { turn: 0.1, nod: 0.22, lookX: 0.4, lookY: 0.45, happy: -1, smile: 0.9, droop: 0.75, pupil: 0.56, wide: 1.4 });
  }

  /** What he decides, given your progress. */
  function decide() {
    if (popped !== null && renewed === null) {
      if (told < 2 && since(popped) >= OUT.done && value >= 100) {
        told = 2;
        onDone?.();
      }
      if (value < 100 && since(popped) > 0.95) renew();
      return;
    }
    if (ending !== null) {
      if (told < 1 && end() >= END.last + 0.04 && value >= 100) {
        told = 1;
        onFull?.();
      }
      if (end() >= END.pop) {
        renewed = null;
        leaving = null;
        pop();
      } else if (value < 100 && end() < END.last - 0.3) {
        // not yet after all
        ending = null;
        crumbs = crumbs.filter((c) => c.at < clock);
        nudges = nudges.filter((n) => n.at < clock);
      }
      return;
    }
    if (renewed !== null && since(renewed) < NEW.hungry) return;
    const wants = TAKES.filter((at) => value >= at).length;
    // the further behind, the faster he eats
    const gap = mix(0.36, 0.23, clamp((wants - count - 1) / 3));
    if (wants > count) {
      if (clock + 0.3 < latest + gap) return;
      latest = Math.max(clock + 0.3, latest + gap);
      moves.push({ at: latest, way: 1 });
      came[count] = latest;
      spill(latest, edge(count + 1) - 0.12);
      nudges.push({ at: latest, hard: 0.16 });
      count++;
    } else if (wants < count) {
      if (clock < latest + 0.08) return;
      latest = clock;
      moves.push({ at: clock, way: -1 });
      went[--count] = clock;
    } else if (count === BITES && value >= 100 && clock > latest + 0.5) {
      ending = clock;
      spill(clock + END.last, 3.1);
      nudges.push({ at: clock + END.last, hard: 0.34 }, { at: clock + END.pop, hard: 0.3 });
      crumbs.push({ at: clock + END.burp, p: [2.42, -0.55, 0.22], v: [0.9, -0.9, 2.5], r: 0.06, turn: 1, spin: 6, slow: true });
    }
  }

  /** How he feels about it all: where his face should be heading. */
  function feelings(): Mood {
    const m: Mood = { ...AWAKE, size: [0.5, 0.53, 0.54, 0.555, 0.565, 0.57, 0.57, 0.6][count]!, tilt: 0.05 * Math.sin(clock * 1.3) };
    const young = since(renewed);
    if (renewed !== null && !count && young < NEW.leave + 0.75) {
      // fast asleep, until the kiss
      if (young < NEW.kiss) return { ...m, turn: 0.1, nod: 0.22, tilt: 0.13, lookX: 0.4, lookY: 0.45, happy: -1, smile: 0.9, droop: 0.75, wide: 1.4, pupil: 0.56 };
      const looks = leaving !== null && young > NEW.leave + 0.1;
      Object.assign(m, { turn: 0.18, nod: -0.08, tilt: -0.12, lookX: looks ? 0.58 : 0.4, lookY: looks ? 0.8 : 0.45, wide: 1.4, smile: 1.6, blush: 1.4, pupil: 0.56 });
      m.open = 0.6 * pulse(young, NEW.wake, NEW.leave + 0.2, 0.1);
      return m;
    }

    const e = end();
    if (e >= 0) {
      m.cheeks = e < END.gulp ? 1 : 0;
      m.blush = 1;
      if (e < END.shut) Object.assign(m, { lookX: 0.75, lookY: -0.22, wide: 0.6, smile: -0.4 });
      else if (e < END.last + 0.14) Object.assign(m, { turn: 0.18, squeeze: 1, droop: 1 });
      else if (e < END.burp) Object.assign(m, { turn: 0.22, lookX: 0.6, lookY: -0.24, wide: 0.5, smile: -0.4, droop: 0.4, cheeks: e < END.gulp ? 1 : 0.62 * hump(e, END.burp - 0.2, END.burp + 0.05) });
      else if (e < END.burp + 0.17) Object.assign(m, { turn: 0.22, lookX: 0.5, lookY: -0.2, wide: 1.6, smile: 0.2, nod: -0.12, blush: 1.35 });
      else if (e < END.shake) Object.assign(m, { turn: 0, lookX: 0, lookY: 0, tilt: -0.1, happy: e > END.burp + 0.26 ? 1 : 0, wide: 1.2, smile: 1.6, droop: 0.4, blush: 1.35 });
      else if (e < END.pop - 0.24)
        // is that my tail?
        Object.assign(m, { turn: e > END.rainbow - 0.04 ? -0.42 : 0, lookX: -0.95, lookY: -0.12, wide: 1.4, pupil: 0.82, smile: -0.9, droop: -0.3, open: e > END.rainbow ? 0.5 : 0 });
      else Object.assign(m, { turn: 0, nod: 0.05, lookX: 0, lookY: 0, wide: 1.8, pupil: 0.88, smile: -0.9, droop: -0.35, open: 0.5, cheeks: 0.9 });
      m.size = e < END.gulp + 0.1 ? 0.6 : mix(0.58, 0.7, smooth(e, END.shake, END.pop));
      return m;
    }

    const last = moves[moves.length - 1];
    const coming = !!last && last.way > 0 && last.at > clock - 0.03;
    const fed = clock - latest;
    if (count) Object.assign(m, { lookX: 0.68, lookY: -0.26, wide: 0.4, pupil: 0.62 });
    if (last?.way === -1) return Object.assign(m, { wide: 1.6, smile: 0.4, open: 0.4, lookX: 0.75, lookY: -0.1, droop: -0.3 });
    if (count === BITES && !coming) {
      // one bite left, no room for it, and your 100 isn't here yet
      m.cheeks = 1;
      m.droop = 1;
      m.smile = -0.8;
      const c = (fed - 0.95) % 3.6;
      if (fed < 0.55) Object.assign(m, { nod: 0.1 + 0.06 * Math.sin(TAU * 3.3 * clock), smile: 0.2 });
      else if (fed < 0.95 || (c > 1.75 && c < 2.5)) Object.assign(m, { turn: 0.25, nod: 0.3, lookX: 0.42, lookY: -1, wide: 0.5, pupil: 0.66 });
      else if (c > 2.5 && c < 3.05) Object.assign(m, { turn: 0.36, lookX: 0.8, lookY: -0.24, wide: 0.7 });
      else Object.assign(m, { turn: 0, nod: 0.23, tilt: 0.15, lookX: 0, lookY: 0.16, wide: 1.75, pupil: 0.555, smile: -1.1 });
      return m;
    }
    if (coming || !count || fed > 0.62) {
      // now and then he looks at you
      if (!coming && glance < 0) Object.assign(m, { turn: 0.04, nod: 0.08, tilt: 0.12, lookX: 0, lookY: 0.06, wide: 1, pupil: 0.58, smile: 1.6 });
    } else if (fed > 0.1) Object.assign(m, { happy: 1, smile: 1.6, nod: -0.02, blush: 1.1 }); // delicious
    return m;
  }

  function step(dt: number) {
    clock += dt;
    decide();
    moves = moves.filter((move) => {
      if (clock - move.at < 0.35) return true;
      settled += move.way;
      return false;
    });
    crumbs = crumbs.filter((c) => clock - c.at < (c.slow ? 0.85 : 0.5));
    nudges = nudges.filter((n) => clock - n.at < 0.7);
    if (popped !== null) {
      bits = bits.filter((b) => since(popped) < b.ends);
      puffs = puffs.filter((p) => since(popped) < p.ends);
    }
    if ((blink -= dt) < -0.16) blink = rand(1.2, 4.2);
    if ((glance -= dt) < -1.15) glance = rand(1.6, 4.4);
    if (eating()) glide(his, feelings(), dt);

    const e = end();
    const swells = e > END.shake ? mix(1.17, 1.28, smooth(e, END.shake, END.pop - 0.05)) + 0.12 * smooth(e, END.pop - 0.06, END.pop) : e > END.last ? 1.16 : count === BITES ? 1.13 : 1;
    fat += (swells - fat) * (1 - Math.exp(-dt * (e > END.shake ? 40 : 6)));

    // she stays until there's a new leaf, or until she's bored
    if (popped !== null && leaving === null) {
      if (renewed !== null) {
        if (since(renewed) > NEW.leave) leaving = clock;
      } else if (since(popped) > OUT.stays) leaving = clock;
    }
    if (popped !== null && since(leaving) < 1) {
      const s = since(popped);
      if (renewed === null && clock - twirled > OUT.rests) twirled = clock;
      glide(hers, delight(s), dt);
    }
  }

  /** The same for the butterfly, `s` seconds after it came out. */
  function delight(s: number): Mood {
    const m: Mood = { ...AWAKE, turn: 0, nod: 0, tilt: 0.1 * Math.sin(s * 2.2 + 0.5), lookX: 0, lookY: 0.02, wide: 1.1, pupil: 0.62, smile: 1.6, blush: 0.8, size: 0.4 };
    const young = since(renewed);
    if (renewed !== null) {
      if (young < NEW.leave) Object.assign(m, { turn: -0.5, nod: 0.1, tilt: 0.3, lookX: -0.8, lookY: -0.42, wide: 0.6 });
      if (young > NEW.kiss - 0.2) Object.assign(m, { happy: 1, blush: 1.3, open: young > NEW.kiss + 0.3 ? 0.55 : 0 });
      if (leaving !== null) Object.assign(m, { turn: 0.5, tilt: -0.16 });
      return m;
    }
    const look = s - OUT.wings;
    if (s < OUT.wings - 0.04) Object.assign(m, { happy: s > 0.14 ? 1 : 0, open: 0.62, wide: 1.4 });
    else if (look < 0.4) Object.assign(m, { turn: -0.34, tilt: -0.1, nod: -0.1, lookX: -0.85, lookY: 0.35, open: 0.38, wide: 1.4 });
    else if (look < 0.8) Object.assign(m, { turn: 0.34, tilt: 0.1, nod: -0.1, lookX: 0.85, lookY: 0.35, open: 0.42, wide: 1.4 });
    if (clock - twirled < 0.7) Object.assign(m, { happy: 1, open: 0.7, nod: -0.08 });
    if (leaving !== null) Object.assign(m, { turn: 0.5, tilt: -0.16, happy: 1 });
    return m;
  }

  /** Everything he's made of right now. */
  function body() {
    const t = clock;
    const e = end();
    const [last, gulp, burp] = [e - END.last, e - END.gulp, e - END.burp];
    const shake = 0.034 * smooth(e, END.shake, END.pop) ** 1.5;
    const jitter = (p: number, much = 1) => much * shake * Math.sin(TAU * (21 + (p % 3)) * t + p * 2.4);
    const giggle = pulse(burp, 0.4, END.shake - END.burp);
    const munching = clamp(his.happy) * (e < 0 ? 1 : 0);

    let along = settled;
    let gone = settled;
    let [up, hit, ready, dip, open, speed] = [0, 0, 0, 0, 0, 0];
    const chomp = (u: number, back: number) => {
      up += hump(u, -0.17, 0.03);
      hit += wobble(u, 4.6, 0.1);
      ready += hump(u, -0.34, -0.06);
      dip += hump(u, -0.12, 0.18);
      open = Math.max(open, smooth(u, -0.24 * back, -0.07) * (1 - smooth(u, -0.015, 0.035)));
    };
    for (const { at, way } of moves) {
      const u = t - at;
      if (way > 0) {
        along += lunge(u);
        speed += (lunge(u) - lunge(u - 0.07)) / 0.07;
        gone += smooth(u, -0.05, 0.04);
        chomp(u, 1);
      } else {
        along -= smooth(u, 0, 0.22);
        gone -= smooth(u, 0.02, 0.22);
        ready += 0.8 * hump(u, 0, 0.2);
      }
    }
    // the tip takes a run-up
    let reach = 0;
    if (e > 0) {
      reach = last < 0 ? 0.55 * (Math.max(0, lunge(last, 0)) - 0.17 * smooth(e, END.shut, END.last - 0.19) * (1 - smooth(last, -0.14, 0))) : 0.55 * (1 - smooth(last, 0.04, 0.36));
      gone += smooth(last, -0.05, 0.04);
      chomp(last, 1.25);
    }
    const young = renewed === null ? 99 : t - renewed;
    scene.front = edge(gone);
    scene.reveal = young < NEW.rolled ? mix(-3.4, 3.68, smooth(young, 0, NEW.rolled)) : 9;
    scene.roll = young < NEW.rolled ? { x: scene.reveal, r: mix(0.235, 0.055, smooth(young, 0, NEW.rolled) ** 0.8) } : null;

    for (let j = 0; j < BITES; j++) {
      const arrives = t - came[j]! + 0.1;
      const leaves = j < count ? 0 : smooth(t - went[j]!, 0, 0.18);
      if (arrives <= 0 || leaves >= 1 || (j >= count && t - went[j]! > 1)) continue;
      const grown = spring(arrives / 0.3) * (1 - leaves);
      let swell = 1 + 0.012 * Math.sin(t * 3.1 - j * 0.7) + 0.05 * wobble(burp - 0.03 * (6 - j), 4.5, 0.14);
      let hop = 0;
      for (let i = j + 1; i < count; i++) {
        const u = t - came[i]! - 0.035 * (i - j);
        swell += 0.115 * wobble(u, 4.2, 0.13);
        hop += 0.15 * hump(u, -0.16, 0.14);
      }
      swell += 0.055 * wobble(last - 0.035 * (7 - j), 4.2, 0.15);
      // the last bite goes all the way down
      if (gulp > -0.1) swell += 0.27 * Math.exp(-((j - 7.4 + gulp * 17) ** 2) / 0.6);
      const turns = e - END.rainbow - RIPPLE * j;
      swell += 0.16 * wobble(turns, 4.4, 0.12);
      const r = 0.46 * fat * grown * swell * (j ? 1 : 0.9);
      const k = e > 0 ? smooth(turns, 0, 0.09) : 0;
      const color = YELLOW.map((c, i) => mix(c, RAINBOW[j]![i]!, k)) as Vec3;
      const along_ = seat(j) + jitter(j) + reach * ([0, 0, 0, 0.05, 0.16, 0.36, 0.62][j] ?? 0);
      scene.balls.push({ p: [along_, -0.09, FLOOR + r + hop + Math.abs(jitter(j + 4, 0.7))], r, color, lift: 0 });
      if (!j) {
        const wag = 0.16 + 0.3 * Math.max(munching, giggle, count < 4 ? 0.35 : 0) * Math.sin(TAU * 4.6 * t);
        scene.balls.push({ p: [along_ - r * 0.93 - 0.1 * Math.cos(wag * 2), -0.09, FLOOR + r * 0.74 + hop + 0.28 * wag], r: 0.15 * fat * grown, color, lift: 0 });
      }
    }

    const squash = 0.11 * hit - 0.07 * up + 0.05 * ready;
    const lift = 0.1 * up - 0.05 * ready + 0.14 * hump(burp, -0.02, 0.22) + 0.055 * munching * Math.abs(Math.sin(TAU * 3.3 * t)) + 0.06 * giggle * Math.abs(Math.sin(TAU * 4.2 * burp));
    const shut = Math.exp(-(((blink + 0.08) / 0.05) ** 2));
    const guilty = count === BITES && e < 0 ? (t - latest - 0.95) % 3.6 : 0;
    const head: Head = {
      ...his,
      p: [TAIL + APART * along + reach + jitter(9), -0.13, FLOOR + his.size * (1 - squash) + 0.05 + lift],
      squash: [1 + squash * 0.4, 1 + squash * 0.6, 1 - squash],
      blink: Math.max(shut, count === BITES && e < 0 ? 0.32 * pulse(guilty, 1.8, 2.5) : 0),
      nod: his.nod + 0.16 * dip - 0.22 * hump(burp, -0.05, 0.28),
      tilt: his.tilt + 0.15 * munching * Math.sin(TAU * 3.3 * t) + 0.05 * giggle * Math.sin(TAU * 8.4 * t) + jitter(5, 0.8),
      open: Math.max(his.open, open * (e > 0 ? 1.12 : count > 1 ? 1 : 0.85), 0.55 * pulse(burp, -0.03, 0.2, 0.06)),
      cheeks: Math.max(his.cheeks, chewing()),
      sway: -0.075 * clamp(speed, -4, 6) + jitter(2, 3) + 0.03 * Math.sin(t * 2.1),
      tremble: e < 0 && count === BITES && guilty > 0.3 && guilty < 1.7 ? 0.01 * Math.sin(TAU * 8.5 * t) : 0,
      lick: glance < 0 && count < BITES ? (-glance - 0.3) / 0.4 : 0,
      eyes: 1, feelers: 1, mouth: 1,
    };
    if (young < NEW.hungry) asleep(head, young);
    scene.head = head;
    const drip = count === BITES && e < 0 && t - latest > 1 ? guilty - 0.1 : -1;
    if (drip > 0 && drip < 1.5) scene.sweat = { slide: smooth(drip, 0.3, 1.35), size: spring(drip / 0.22) * (1 - smooth(drip, 1.3, 1.5)) };
    else if (e > END.shake + 0.05) scene.sweat = { slide: 0.35 * (e - END.shake - 0.05), size: spring((e - END.shake - 0.05) / 0.15) };
    for (let i = 0; i < 4; i++) {
      const s = burp - 0.02 - 0.045 * i;
      if (s <= 0 || s >= 0.62) continue;
      const r = (0.125 - 0.018 * i) * spring(s / 0.16) * (1 - smooth(s / 0.62, 0.45, 1));
      scene.balls.push({ p: [2.52 + 0.1 * i + 0.5 * (1 - Math.exp(-s * 3)), -0.45 + 0.1 * Math.sin(i * 2.1), 0.44 + 0.1 * i + 0.55 * s], r, color: BELCH, lift: 1 });
    }
  }

  const chewing = () => {
    const s = clock - latest;
    return s > 0 && s < 0.9 && count ? 0.62 * Math.exp(-s / 0.42) * (0.72 + 0.28 * Math.cos(TAU * 4.4 * s)) : 0;
  };

  /** The little one: hops into the bar, grows a face, sleeps, and is kissed awake. */
  function asleep(head: Head, young: number) {
    const [first, second, third] = NEW.lands;
    const u = clamp((young - NEW.hop) / (first - NEW.hop));
    const kissed = young - NEW.kiss;
    const r = 0.17 + 0.33 * (spring((young - first) / 0.22) * 0.45 + spring((young - second) / 0.22) * 0.55);
    const arc = (t: number, a: number, b: number) => (t > a && t < b ? (4 * (t - a) * (b - t)) / (b - a) ** 2 : 0);
    const nap = smooth(young, third + 0.05, third + 0.25) * (1 - smooth(kissed, 0, 0.1));
    const q =
      0.2 * (wobble(young - first, 4.5, 0.07) + 0.7 * wobble(young - second, 4.5, 0.07)) + 0.1 * wobble(young - third, 4.6, 0.09) -
      0.05 * hump(young, NEW.hop, first) + 0.035 * nap * Math.sin(TAU * 1.25 * young) + 0.13 * wobble(kissed, 4, 0.13) - 0.07 * hump(kissed, 0.3, 0.6);
    const [x, y, z] = fall(LITTLE, 9);
    const high = 1.05 * arc(young, NEW.hop, first) + 0.34 * arc(young, first, second) + 0.1 * arc(young, second, third) + 0.12 * hump(kissed, 0.3, 0.6);
    head.size = r;
    head.p = [mix(x, TAIL, u) - 0.07 * hump(kissed, -0.05, 0.22), mix(y, -0.13, u), mix(z, FLOOR + r * (1 - q) + 0.05, u) + high];
    head.squash = [1 + q * 0.4, 1 + q * 0.6, 1 - q];
    head.eyes = spring((young - third + 0.06) / 0.18);
    head.feelers = spring((young - third + 0.08) / 0.26, 2.6);
    head.mouth = clamp((young - third - 0.02) / 0.1);
    head.sway += 0.5 * wobble(young - NEW.wake, 3.2, 0.18);
    if (kissed < 0) head.blink = 0;
  }

  /** How far the wings are closed, `s` seconds after the pop. */
  const wing = (s: number) => {
    if (s < 0.46) return mix(1.45, -0.1, spring((s - 0.05) / 0.41, 1.6));
    const off = Math.max(0, since(leaving));
    const looking = pulse(s, OUT.wings, OUT.twirl, 0.16) * (renewed === null ? 1 : 0);
    const wide = 0.5 + 0.18 * smooth(off, 0, 0.3) + 0.1 * pulse(clock - twirled, 0, 0.56, 0.1) - 0.22 * looking;
    return -0.06 + wide * (0.5 - 0.5 * Math.cos(TAU * (s - 0.46) * 1.9 + off * off * 9));
  };

  function butterfly() {
    const s = since(popped);
    const off = since(leaving);
    if (popped === null || off >= 1) return;
    const young = renewed === null ? -1 : clock - renewed;
    const kissed = young - NEW.kiss;
    const down = smooth(young, NEW.dive, NEW.kiss - 0.06);
    const risen = smooth(s, 0, 0.55);
    const twirl = smooth(clock - twirled, 0, 0.56);
    const p: Vec3 = [
      0.1 * Math.sin(s * 2.2) * smooth(s, 0.5, 1),
      mix(-0.35, 0.55, risen),
      mix(0.95, 1.1, risen) + 0.07 * Math.sin(TAU * 1.15 * s) * smooth(s, 0.4, 0.8) + 0.2 * hump(clock - twirled, 0, 0.7),
    ];
    p.forEach((v, i) => (p[i] = mix(v, [-1.94, 0.3, 0.86][i]!, down)));
    const peck = renewed === null ? 0 : hump(kissed, -0.12, 0.2);
    p[0] -= 0.1 * peck;
    p[2] += 0.42 * Math.sin(Math.PI * down) * (1 - down) - 0.05 * peck;
    if (off > 0) {
      // a dip, then up and away
      p[0] += 0.3 * hump(off, 0, 0.6) + 5.2 * off ** 2.3;
      p[1] += 3.3 * off ** 1.8;
      p[2] += 3.4 * off ** 1.8 - 0.28 * hump(off, 0, 0.45);
    }
    const shut = Math.exp(-(((blink + 0.08) / 0.05) ** 2));
    scene.butterfly = {
      head: { ...hers, p, turn: hers.turn + TAU * twirl * (twirl < 1 ? 1 : 0), squash: [1, 1, 1], blink: shut, tremble: 0, sway: 0, lick: 0, eyes: 1, feelers: 1, mouth: 1 },
      size: spring(s / 0.34, 2.2) * mix(1.06, 0.96, down), flap: wing(s), late: wing(Math.max(0, s - 0.055)), lift: smooth(off, 0.35, 0.95),
    };
    const h = kissed - 0.04;
    if (renewed !== null && h > 0 && h < 1.05) {
      const u = h / 1.05;
      scene.heart = { p: [-2.3 - 0.3 * u + 0.1 * Math.sin(h * 6), -0.45 + 0.95 * u, 0.98 + 0.95 * (1 - (1 - u) ** 1.7)], size: 0.62 * spring(h / 0.26, 2.6) * (1 - smooth(u, 0.84, 1)) * (1 + 0.06 * Math.sin(h * 17)), tilt: 0.2 * Math.sin(h * 6 + 0.6) };
    }
  }

  /** The number feels it too: it jumps with every bite, taps its foot at 99, and the burp nearly blows it away. */
  function number() {
    const n = { x: 0, y: 0, turn: 0, size: 1 };
    for (const { at, hard } of nudges) {
      const s = clock - at;
      if (s > 0) n.size += hard * Math.exp(-s / 0.11) * Math.cos(s * 16);
    }
    const e = end();
    if (count === BITES && e < 0) {
      const c = (clock - latest - 0.95) % 3.6;
      for (const [i, at] of [1.8, 2.02].entries()) {
        const s = c - at;
        if (s <= 0 || s > 0.4) continue;
        n.y -= s < 0.2 ? 0.24 * Math.sin((Math.PI * s) / 0.2) : 0;
        n.turn += (i ? -0.13 : 0.13) * Math.sin(Math.PI * clamp(s / 0.2));
        n.size -= s > 0.18 ? 0.1 * Math.exp(-(s - 0.18) / 0.06) * Math.cos((s - 0.18) * 30) : 0;
      }
    }
    const s = e - END.burp - 0.07;
    if (s > 0 && s < 1) {
      const blown = smooth(s, 0, 0.07) * Math.exp(-s / 0.24) * (1 - smooth(s, 0.8, 1)) * Math.cos(s * 10);
      n.x += 0.6 * blown;
      n.turn += 0.4 * blown;
    }
    const shake = 0.05 * smooth(e, END.shake, END.pop) ** 1.4;
    n.x += shake * Math.sin(clock * 151);
    n.y += shake * Math.cos(clock * 127);
    scene.number = n;
  }

  function show() {
    Object.assign(scene, { front: 9, reveal: 9, roll: null, balls: [], crumbs: [], head: null, sweat: null, butterfly: null, heart: null });
    if (eating()) body();
    const s = since(popped);
    if (popped !== null) {
      for (const b of bits) {
        const p = fall(b, s);
        const r = b.r * clamp(spring((s + 0.03) / 0.16, 1.2), 0, 1.2) * (1 - smooth(s, b.ends - 0.22, b.ends));
        scene.balls.push({ p, r, color: b.color, lift: smooth(p[2] - b.r, 0.1, 0.75) });
      }
      for (const b of puffs) {
        const m = (1 - Math.exp(-s * 7.5)) * 0.46;
        const r = b.r * (1.35 - 0.35 * smooth(s, 0, 0.07)) * (1 - smooth(s, b.ends * 0.35, b.ends));
        scene.balls.push({ p: [b.x + b.v[0] * m, -0.05 + b.v[1] * m, 0.42 + b.v[2] * m - 1.2 * s * s], r, color: b.color, lift: 0.8 });
      }
      if (renewed === null) scene.balls.push({ p: fall(LITTLE, s), r: LITTLE.r, color: YELLOW, lift: 0 });
      butterfly();
    }
    for (const c of crumbs) {
      const u = clock - c.at;
      const long = c.slow ? 0.85 : 0.5;
      if (u <= 0) continue;
      scene.crumbs.push({
        p: [c.p[0] + c.v[0] * u, c.p[1] + c.v[1] * u, Math.max(0.03, c.p[2] + c.v[2] * u - (c.slow ? 3 : 5) * u * u)],
        r: c.r * (1 - smooth(u, long * 0.55, long)), turn: c.turn + c.spin * u,
      });
    }
    number();
  }
  show();

  return {
    scene,
    set(to) {
      value = to;
    },
    step(dt) {
      step(dt);
      show();
    },
    settle() {
      count = settled = TAKES.filter((at) => value >= at).length;
      moves = [];
      nudges = [];
      came.fill(clock - 9);
      went.fill(clock - 9);
      latest = clock - 1.3;
      blink = glance = 9;
      ending = renewed = leaving = null;
      popped = value >= 100 ? clock - 3 : null;
      twirled = clock - 2;
      bits = [];
      puffs = [];
      fat = count === BITES ? 1.13 : 1;
      Object.assign(his, feelings());
      Object.assign(hers, delight(3), { tilt: 0 });
      show();
      if (scene.butterfly) Object.assign(scene.butterfly, { flap: 0.02, late: 0.02 });
      if (value >= 100 && told < 2) {
        onFull?.();
        onDone?.();
      }
      told = value >= 100 ? 2 : 0;
    },
    busy: () => popped === null || renewed !== null || since(leaving) < 1.1 || leaving === null,
  };
}
