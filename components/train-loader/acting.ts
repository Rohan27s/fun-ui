/**
 * Train loader - the acting.
 *
 * Who is where, and what their faces are doing. Nothing in here draws: every
 * function takes a moment and gives back poses and places, and train.ts turns
 * those into wood and wool.
 *
 * There are two clocks. While the track goes down, the moment is `laid`: how
 * many pieces are in, 3.5 being halfway through the fourth. It follows your
 * progress, so it can wait, hurry or run backwards. The ending has a script,
 * and its moment is a time in seconds.
 *
 * x runs along the bar, y away from you, z up. Everyone's forward is +x.
 *
 * MIT licensed. Made by Rohan Gotwal - https://x.com/rohangotwal
 */

/* -------------------------------------------------------------------------- */
/*  Maths                                                                     */
/* -------------------------------------------------------------------------- */

export type Vec3 = [number, number, number];
export type Quat = [number, number, number, number];
/** Something with a place and a turn. */
export interface Placed {
  p: Vec3;
  q: Quat;
}

export const PI = Math.PI;
export const TAU = PI * 2;
export const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const mix = (a: number, b: number, k: number) => a + (b - a) * k;
/** 0 before a, 1 after b, eased between. */
export const smooth = (x: number, a = 0, b = 1) => {
  const u = clamp((x - a) / (b - a));
  return u * u * (3 - 2 * u);
};
/** Up to 1 at 0, and down again: `up` before, `down` after. */
const bump = (x: number, up: number, down: number) => (x < 0 ? smooth(x, -up, 0) : 1 - smooth(x, 0, down));
/** A throw: 0 at both ends, `high` in the middle. */
const arc = (k: number, high: number) => (k <= 0 || k >= 1 ? 0 : 4 * high * k * (1 - k));
/** The same random number for the same i, every time. */
export const pick = (i: number) => {
  const x = Math.sin(i * 127.1 + 3.7) * 43758.5453;
  return x - Math.floor(x);
};

export const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const scale = (a: Vec3, k: number): Vec3 => [a[0] * k, a[1] * k, a[2] * k];
export const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const length = (a: Vec3) => Math.hypot(a[0], a[1], a[2]);
export const normalize = (a: Vec3): Vec3 => scale(a, 1 / (length(a) || 1));
export const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
export const between = (a: Vec3, b: Vec3, k: number): Vec3 => [mix(a[0], b[0], k), mix(a[1], b[1], k), mix(a[2], b[2], k)];

export const STRAIGHT: Quat = [0, 0, 0, 1];
export const qmul = (a: Quat, b: Quat): Quat => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];
export const turnX = (a: number): Quat => [Math.sin(a / 2), 0, 0, Math.cos(a / 2)];
export const turnY = (a: number): Quat => [0, Math.sin(a / 2), 0, Math.cos(a / 2)];
export const turnZ = (a: number): Quat => [0, 0, Math.sin(a / 2), Math.cos(a / 2)];
export const rotate = ([x, y, z, w]: Quat, v: Vec3): Vec3 => {
  const tx = 2 * (y * v[2] - z * v[1]);
  const ty = 2 * (z * v[0] - x * v[2]);
  const tz = 2 * (x * v[1] - y * v[0]);
  return [v[0] + w * tx + y * tz - z * ty, v[1] + w * ty + z * tx - x * tz, v[2] + w * tz + x * ty - y * tx];
};
/** A point given in something else's own directions. */
export const inside = (at: Vec3, turn: Quat, v: Vec3): Vec3 => add(at, rotate(turn, v));
/** Part of the way from one turn to another. */
const qmix = (a: Quat, b: Quat, k: number): Quat => {
  const s = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3] < 0 ? -k : k;
  const q = a.map((v, i) => v * (1 - k) + b[i]! * s);
  const l = Math.hypot(...q) || 1;
  return q.map((v) => v / l) as Quat;
};

/** A smooth curve through points that never overshoots them. */
function curve(points: [number, number][]) {
  const n = points.length;
  const x = points.map((p) => p[0]);
  const y = points.map((p) => p[1]);
  const slope = y.slice(1).map((v, i) => (v - y[i]!) / (x[i + 1]! - x[i]!));
  const lean = y.map((_, i) => {
    const [a, b] = [slope[Math.max(0, i - 1)]!, slope[Math.min(n - 2, i)]!];
    return a * b <= 0 ? 0 : (2 * a * b) / (a + b);
  });
  return (at: number) => {
    if (at <= x[0]!) return y[0]!;
    if (at >= x[n - 1]!) return y[n - 1]!;
    let i = 0;
    while (at >= x[i + 1]!) i++;
    const h = x[i + 1]! - x[i]!;
    const u = (at - x[i]!) / h;
    const [v, w] = [u * u, u * u * u];
    return (2 * w - 3 * v + 1) * y[i]! + (w - 2 * v + u) * h * lean[i]! + (3 * v - 2 * w) * y[i + 1]! + (w - v) * h * lean[i + 1]!;
  };
}

/* -------------------------------------------------------------------------- */
/*  The track and the train                                                   */
/* -------------------------------------------------------------------------- */

/** From the middle of the bar to a tunnel, half the bar's width, and how deep it's cut. */
export const HALF = 2.36;
export const ROUND = 0.5;
export const FLOOR = -0.2;

/** The track is 14 pieces. The first and last peek out of the tunnels, and 12 is the one that goes missing. */
export const PIECES = 14;
export const PIECE = { long: (2 * HALF) / PIECES, wide: 0.31, thick: 0.092 };
export const MISSING = 12;
export const LAST = MISSING - 1;
/** The top of the track. */
export const TOP = FLOOR + PIECE.thick;
export const pieceX = (i: number) => -HALF + PIECE.long * (i + 0.5);
/** Where piece i ends. */
export const endOf = (i: number) => -HALF + PIECE.long * (i + 1);
const GAP = pieceX(MISSING);

/** A piece in its place, never quite straight. */
export const down = (i: number): Placed => ({ p: [pieceX(i), 0, FLOOR], q: turnZ((pick(i) - 0.5) * 0.01) });

/** The ending, in seconds: the hop out, a wait for the last of your progress, then the dive and what comes after. */
export const HOP = 3.98;
export const WAIT = 4.3;
export const WAITED = 5.92;
export const LANDS = 6.6;
export const CLACK = 8.03;
/** Everyone has seen the missing piece. */
export const SEEN = 8.45;
/** He has hidden it again. They stay like this until you start over. */
export const REST = 9.46;
/** They come back in on the left while the old track is still leaving on the right. */
export const GONE = 11.3;
export const CLEARED = 12.48;
const HAT_OFF = 7.615;
const HAT_LANDS = 8.2;
const HAT_ON = 9.42;
const GRABS = 10.84;
const PULLED = 10.97;

/** How far the train has pulled the track along behind it. */
export const pulled = (t: number) => {
  const u = clamp((t - PULLED) / 1.5);
  return (PIECES - 1) * PIECE.long * (1 - (1 - u) ** 1.2) * smooth(u, -0.02, 0.06);
};

const NOSE = 0.6;
/** The middle of the engine while the track goes down: right behind her, on the last thing she put there. */
export const trainAt = curve([[-1, -3.32], ...Array.from({ length: LAST + 1 }, (_, i): [number, number] => [i, endOf(i - 1) + 0.1 - NOSE])]);
/** The furthest it can be with that much track under it. */
export const trackEnds = (laid: number) => endOf(Math.floor(laid)) - 0.405;
const creep = curve([[HOP, trainAt(LAST)], [4.6, 0.985], [6, 1.02]]);
const leave = (t: number) => (t < 0 ? 0 : t < 0.853 ? 1.7 * t * t : 2.9 * (t - 0.4265));
/** The same, by the ending's clock. */
export const trainThen = (t: number) => (t < 6 ? creep(t) : 1.02 + 0.99 * smooth(t, 6.9, 7.9) + leave(t - 9.62));

/** Wheels, from the middle of the engine or a wagon, and how far behind the wagons are. */
export const AXLES = { engine: [-0.336, 0.0224, 0.375], wagon: [-0.23, 0.23] };
export const WAGONS = [1.14, 2.03] as const;

/** He makes a bump in the track. */
const bumpAt = (x: number, t: number) =>
  t < LANDS || t > PULLED ? 0 : 0.14 * Math.cos((PI / 2) * clamp((x - GAP) / 0.24, -1, 1)) ** 2;
/** Something on wheels at x, riding over whatever is there. */
export function ride(x: number, axles: number[], t: number): { p: Vec3; q: Quat; up: number } {
  const [a, b] = [axles[0]!, axles[axles.length - 1]!];
  const back = bumpAt(x + a, t);
  const tilt = (bumpAt(x + b, t) - back) / (b - a);
  let up = back - tilt * a;
  for (const m of axles.slice(1, -1)) up += Math.max(0, bumpAt(x + m, t) - (up + tilt * m));
  return { p: [x, 0, TOP + up], q: turnY(-Math.atan(tilt)), up };
}

/* -------------------------------------------------------------------------- */
/*  Poses                                                                     */
/* -------------------------------------------------------------------------- */

export interface Foot {
  p: Vec3;
  turn: number;
  /** Toes down (above 0) or up (below). */
  tip: number;
}

/** Hands and feet are places. The elbows and knees work themselves out. Left comes first. */
export interface Pose {
  hips: Vec3;
  /** Which way the body faces, how far it bends forward, and to the side. */
  turn: number;
  lean: number;
  roll: number;
  /** The head: which way it faces, chin down (above 0) or up, and tilted. */
  face: number;
  nod: number;
  tilt: number;
  hands: [Vec3, Vec3];
  elbows: [number, number];
  feet: [Foot, Foot];
  /** Worried (below 0) or cross (above). */
  brow: number;
  /** Up to 0.3 a line, then an open smile, above 1.05 a grin with teeth, above 2 a round O. */
  mouth: number;
  /** 0 open, 1 shut, 2 laughing. */
  eyes: number;
  look: number;
  /** Below 1 he's being run over. */
  flat: number;
  /** His hat: with the piece in it, or off. */
  hat: boolean;
}

/** Partway between two poses. Faces switch instead: there's no such thing as half a grin. */
export function blend(a: Pose, b: Pose, k: number): Pose {
  if (k <= 0) return a;
  if (k >= 1) return b;
  const face = k < 0.5 ? a : b;
  const foot = (i: 0 | 1): Foot => ({
    p: between(a.feet[i].p, b.feet[i].p, k),
    turn: mix(a.feet[i].turn, b.feet[i].turn, k),
    tip: mix(a.feet[i].tip, b.feet[i].tip, k),
  });
  return {
    hips: between(a.hips, b.hips, k),
    turn: mix(a.turn, b.turn, k),
    lean: mix(a.lean, b.lean, k),
    roll: mix(a.roll, b.roll, k),
    face: mix(a.face, b.face, k),
    nod: mix(a.nod, b.nod, k),
    tilt: mix(a.tilt, b.tilt, k),
    hands: [between(a.hands[0], b.hands[0], k), between(a.hands[1], b.hands[1], k)],
    elbows: [mix(a.elbows[0], b.elbows[0], k), mix(a.elbows[1], b.elbows[1], k)],
    feet: [foot(0), foot(1)],
    brow: mix(a.brow, b.brow, k),
    mouth: face.mouth,
    eyes: face.eyes,
    look: mix(a.look, b.look, k),
    flat: mix(a.flat, b.flat, k),
    hat: face.hat,
  };
}

/** The whole child, moved. */
const moved = (p: Pose, by: Vec3): Pose => ({
  ...p,
  hips: add(p.hips, by),
  hands: [add(p.hands[0], by), add(p.hands[1], by)],
  feet: [
    { ...p.feet[0], p: add(p.feet[0].p, by) },
    { ...p.feet[1], p: add(p.feet[1].p, by) },
  ],
});
const lifted = (p: Pose, up: number) => (up ? moved(p, [0, 0, up]) : p);

/** Hands and feet of someone standing are forward, left and up, for a child of size one. */
interface Stance extends Partial<Omit<Pose, "hands" | "feet" | "hips">> {
  hands?: [Vec3, Vec3];
  feet?: [Vec3, Vec3];
  /** How high the hips are. */
  high?: number;
}
function stand(size: number, x: number, y: number, turn: number, s: Stance = {}): Pose {
  const [c, n] = [Math.cos(turn), Math.sin(turn)];
  const at = ([f, l, up]: Vec3): Vec3 => [x + (c * f - n * l) * size, y + (n * f + c * l) * size, up * size];
  const { hands = [[0.05, 0.23, 0.34], [0.05, -0.23, 0.34]], feet = [[0.01, 0.085, 0.055], [0.01, -0.085, 0.055]], high = 0.268, ...rest } = s;
  return {
    hips: [x, y, high * size],
    turn,
    lean: 0,
    roll: 0,
    face: turn,
    nod: -0.08,
    tilt: 0,
    elbows: [-0.55, -0.55],
    brow: 0,
    mouth: 0.8,
    eyes: 0,
    look: 0,
    flat: 1,
    hat: true,
    ...rest,
    hands: [at(hands[0]), at(hands[1])],
    feet: [
      { p: at(feet[0]), turn: turn + 0.14, tip: 0 },
      { p: at(feet[1]), turn: turn - 0.14, tip: 0 },
    ],
  };
}

/** Legs from distance: a foot that's down stays where it is on the ground. Forward and up, for each foot. */
const steps = (x: number, stride: number) =>
  [0, 0.5].map((half): [number, number] => {
    const f = (((x / stride + half) % 1) + 1) % 1;
    return f < 0.5 ? [(0.25 - f) * stride, 0] : [mix(-0.25, 0.25, smooth(f, 0.5, 1)) * stride, Math.sin((f - 0.5) * TAU)];
  }) as [[number, number], [number, number]];

/** [when it's reached, the value, how long the move takes]: a hold, then a quick move, the way people act. */
type Keys<T> = [number, T, number?][];
function follow<T>(t: number, keys: Keys<T>, blender: (a: T, b: T, k: number) => T): T {
  let i = 0;
  while (i < keys.length - 1 && t >= keys[i + 1]![0]) i++;
  const [at, now] = keys[i]!;
  const next = keys[i + 1];
  if (!next) return now;
  const [then, value, takes = 0.16] = next;
  return blender(now, value, smooth(t, Math.max(at, then - takes), then));
}

/* -------------------------------------------------------------------------- */
/*  Her                                                                       */
/* -------------------------------------------------------------------------- */

export const HER = 1.22;
const SPOT: [number, number] = [1.84, 0.86];
/** Facing you, and facing the train while she works. */
const FRONT = 1.5 * PI;
const WORK = PI + 0.2;

/** Partway through each piece her hand is out behind her, and the piece has to be in it. */
export const READY = 0.3;

const kneels = (i: number) => (i < 0 ? -2.75 : Math.min(pieceX(i) + 0.6, 1.98));
/** Which piece she's on, and how far along with it. */
const cycle = (laid: number): [number, number] => {
  const i = Math.min(LAST, Math.floor(laid) + 1);
  return [i, clamp(laid - i + 1)];
};
export const herX = (laid: number) => {
  const [i, w] = cycle(laid);
  return mix(kneels(i - 1), kneels(i), smooth(w, 0, 0.62));
};

/** Where on a piece her hands go. */
const GRIP_FAR: Vec3 = [0.1, 0.2, PIECE.thick * 0.9];
const GRIP_NEAR: Vec3 = [0.115, -0.13, PIECE.thick * 0.98];
/** How she catches one, and where. */
const CAUGHT = qmul(turnZ(0.3), qmul(turnY(-0.5), turnX(0.42)));
const palm = (i: number): Vec3 => [Math.min(herX(i - 1 + READY) + 0.26, 1.8), 0.34, 0.6];

/** Piece i from her hand to its place. w runs from READY to 1. */
export function inHerHands(i: number, w: number): Placed {
  const end = down(i);
  if (i === 0) return { p: [mix(-3, end.p[0], smooth(w, 0.15)), 0, FLOOR], q: STRAIGHT }; // comes out of the tunnel with her
  const k = clamp((w - READY) / (1 - READY)) ** 1.55;
  const [a, b, c, d] = [sub(palm(i), rotate(CAUGHT, GRIP_FAR)), [kneels(i) + 0.1, 0.86, 0.74], [end.p[0] + 0.24, 0.62, 0.3], end.p];
  const m = 1 - k;
  return {
    p: a.map((v, j) => v * m ** 3 + 3 * b[j]! * m * m * k + 3 * c[j]! * m * k * k + d[j]! * k ** 3) as Vec3,
    q: qmix(CAUGHT, end.q, smooth(k, 0, 0.9)),
  };
}

/** On her knees in the groove: catch it, swing it round, slam it down, step back. */
export function working(laid: number, clock: number, bored: number): Pose {
  const [i, w] = cycle(laid);
  const x = herX(laid);
  const piece = inHerHands(i, i ? Math.max(w, READY) : w);
  const before = i ? { p: down(i - 1).p, q: STRAIGHT } : piece;
  // 1 with her arm out behind her
  const open = i ? smooth(w, 0, READY) * (1 - smooth(w, 0.42, 1) ** 1.4) : 0;
  const duck = i ? 0 : 1 - smooth(w, 0.66, 1);

  let far = inside(piece.p, piece.q, GRIP_FAR);
  let near = inside(piece.p, piece.q, GRIP_NEAR);
  if (i) {
    const k = smooth(w, 0, READY);
    if (w < READY) far = add(between(inside(before.p, before.q, GRIP_FAR), palm(i), k), [0, 0.2 * Math.sin(PI * k), 0.16 * Math.sin(PI * k)]);
    // the other hand stays on the last one a moment, then gets ready for the next
    const up: Vec3 = [pieceX(i) + 0.18, -0.24, 0.26];
    near = between(inside(before.p, before.q, GRIP_NEAR), up, smooth(w, 0.08, 0.6));
    near = between(near, add(down(i).p, GRIP_NEAR), smooth(w, 0.68, 1) ** 1.6);
  }

  // kept waiting: come on, come on. And now and then a look at you
  const beat = clock % 2.6;
  const come = bored * (bump(beat - 0.35, 0.1, 0.13) + bump(beat - 0.7, 0.1, 0.13));
  const glance = bored * smooth(beat, 1.2, 1.4) * (1 - smooth(beat, 2.3, 2.5));
  far = add(far, [-0.03 * come, -0.03 * come, 0.1 * come]);
  const tap = bored * Math.max(0, Math.sin(clock * 15)) * smooth(beat, 1, 1.15);

  const left = smooth(w, 0.02, 0.32);
  const right = smooth(w, 0.3, 0.62);
  const [a, b] = [kneels(i - 1), kneels(i)];
  return {
    hips: [x + 0.05 * open, 0.02 * open, FLOOR + 0.25 + 0.045 * open - 0.05 * duck],
    turn: WORK - 0.34 * open,
    lean: mix(0.8, 0.44, open) + 0.3 * duck,
    roll: -0.1 * open,
    face: WORK + 0.66 - 0.2 * open + 0.75 * glance,
    nod: -0.1 + 0.1 * (1 - open) + 0.1 * glance,
    tilt: -0.12 + 0.12 * glance,
    hands: [near, far],
    elbows: [0.1, -0.6],
    feet: [
      { p: [mix(a, b, left) - 0.02, -0.17, FLOOR + 0.062 + 0.07 * Math.sin(PI * left)], turn: WORK, tip: -0.35 * tap },
      { p: [mix(a, b, right) + 0.36, 0.08, FLOOR + 0.09 + 0.06 * Math.sin(PI * right)], turn: WORK, tip: 0.9 },
    ],
    brow: 0.16 + 0.12 * bored,
    mouth: -0.25,
    eyes: 0,
    look: 0.3,
    flat: 1,
    hat: true,
  };
}

const her = (s: Stance) => stand(HER, SPOT[0], SPOT[1], FRONT, { mouth: -0.22, ...s });
const HIP: Vec3 = [0.03, 0.195, 0.35];
const OTHER_HIP: Vec3 = [0.03, -0.195, 0.35];
const HER_KEYS: Keys<Pose> = [
  [4.3, her({ nod: 0.02, hands: [[0.06, 0.24, 0.42], [0.08, -0.3, 0.46]] })],
  // the hand's out. Nothing lands in it
  [4.4, her({ face: FRONT - 0.05, nod: 0.1, hands: [HIP, [0.16, -0.43, 0.54]], elbows: [0.15, -0.5] }), 0.14],
  [4.96, her({ face: FRONT - 1.02, nod: 0.02, brow: 0.16, mouth: 0.1, tilt: -0.06, hands: [HIP, [0.14, -0.45, 0.56]], elbows: [0.15, -0.5] }), 0.14],
  [5.38, her({ face: FRONT - 0.78, nod: 0.04, brow: 0.1, mouth: 0.06, hands: [HIP, [0.1, -0.36, 0.44]], elbows: [0.15, -0.5] }), 0.14],
  // the whistle
  [5.6, her({ face: FRONT - 0.74, nod: -0.06, brow: -0.35, mouth: 2.7, hands: [[0.12, 0.36, 0.72], [0.12, -0.36, 0.72]], lean: -0.1 }), 0.09],
  [5.92, her({ face: FRONT - 0.02, nod: 0.14, brow: -0.1, mouth: 0.08 }), 0.18],
  [6.14, her({ face: FRONT - 1.05, nod: 0, brow: -0.2, mouth: 0.05, lean: -0.04 }), 0.14],
  // he's lying in the gap, and she can't look
  [6.42, her({ face: FRONT - 0.1, nod: 0.1, brow: -0.45, mouth: 2.8, hands: [[0.2, 0.165, 0.735], [0.2, -0.165, 0.735]], elbows: [-0.7, -0.7], lean: -0.06 }), 0.14],
  [7.3, her({ face: FRONT - 0.02, nod: 0.12, tilt: 0.05, brow: -0.4, mouth: 2.6, hands: [[0.225, 0.09, 0.725], [0.225, -0.09, 0.725]], elbows: [-0.7, -0.7], lean: 0.06 }), 0.3],
  [7.76, her({ face: FRONT + 0.12, nod: -0.3, brow: -0.4, mouth: 2.7, hands: [[0.18, 0.2, 0.6], [0.18, -0.2, 0.6]], lean: -0.05 }), 0.12],
  // so that's where it was
  [8.12, her({ face: FRONT - 0.52, nod: 0.13, brow: -0.05, mouth: 0.02, hands: [[0.06, 0.23, 0.36], [0.06, -0.23, 0.36]], lean: 0.05 }), 0.14],
  [8.64, her({ face: FRONT + 0.03, nod: 0.2, brow: 0.42, mouth: 0.16, hands: [HIP, OTHER_HIP], elbows: [0.15, 0.15], lean: 0.08 }), 0.15],
  [9.22, her({ face: FRONT - 0.06, nod: 0.24, brow: 0.1, mouth: 0.1, eyes: 1, hands: [[0.05, 0.2, 0.34], [0.238, -0.045, 0.8]], elbows: [-0.4, -0.6], lean: 0.04 }), 0.18],
  [9.6, her({ face: FRONT - 0.62, nod: -0.05, brow: -0.4, mouth: 2.7, hands: [[0.12, 0.34, 0.66], [0.12, -0.34, 0.66]], lean: -0.04 }), 0.1],
];

/** After the last wagon. */
function running(t: number): Pose {
  const x = SPOT[0] - 0.7 * clamp((t - 9.7) / 0.46) ** 1.15;
  const [l, r] = steps(x, 0.4);
  const k = smooth(t, 9.7, 9.82);
  const swing = 0.16 * Math.sin(x * 15.7);
  return stand(HER, x, SPOT[1], FRONT - 1.25 * k, {
    lean: 0.22 * k,
    face: FRONT - 0.6 * k,
    nod: -0.05,
    brow: -0.3,
    mouth: 0.85,
    hands: [[swing, 0.24, 0.44], [-swing, -0.24, 0.44]],
    feet: [[-l[0] / HER, 0.075, 0.055 + 0.1 * l[1]], [-r[0] / HER, -0.075, 0.055 + 0.1 * r[1]]],
  });
}
/** In it, waving until the tunnel. */
function riding(t: number, wagon: Placed): Pose {
  const duck = smooth(wagon.p[0], 1.2, 1.72);
  const at = (v: Vec3) => inside(wagon.p, wagon.q, v);
  const foot = (y: number): Foot => ({ p: at([0.12, y, 0.27]), turn: 0, tip: 0 });
  return {
    hips: at([-0.1, 0, 0.37 - 0.05 * duck]),
    turn: TAU,
    lean: mix(0.1, 1.12, duck),
    roll: 0,
    face: mix(FRONT + 0.62, FRONT + 0.95, duck),
    nod: mix(-0.08, 0.1, duck),
    tilt: 0,
    hands: [
      between(at([0.36, 0.15, 0.47]), at([0.36, 0.2, 0.44]), duck),
      between(at([-0.02, -0.42, 1.02 + 0.05 * Math.sin(t * 30)]), at([0.3, -0.2, 0.44]), smooth(duck, 0, 0.5)),
    ],
    elbows: [-0.3, -0.3],
    feet: [foot(0.09), foot(-0.09)],
    brow: -0.2,
    mouth: 0.95,
    eyes: 0,
    look: 0,
    flat: 1,
    hat: true,
  };
}

/** Her part in the ending. `wagon` is the last one, `waiting` how long they've stood there. */
export function herEnding(t: number, wagon: Placed, waiting: number): Pose | null {
  if (t > 11.12) return null;
  if (t < WAIT) {
    // out of the groove in one hop
    const k = clamp((t - HOP) / (WAIT - HOP));
    const p = lifted(blend(working(LAST, 0, 0), HER_KEYS[0]![1], mix(k, smooth(k), 0.4)), arc(k, 0.34));
    return { ...p, hips: add(p.hips, [-0.1 * Math.sin(PI * k), 0, 0]) };
  }
  if (t < 9.7) {
    let p = follow(t, HER_KEYS, blend);
    const come = 0.075 * (bump(t - 4.54, 0.07, 0.1) + bump(t - 4.76, 0.07, 0.1));
    p = { ...p, hands: [p.hands[0], add(p.hands[1], [-0.27 * come, -0.27 * come, come])] };
    p = lifted(p, arc((t - 5.53) / 0.24, 0.13) + arc((t - 9.5) / 0.2, 0.1));
    const flinch = bump(t - 7.36, 0.05, 0.16) + bump(t - 7.62, 0.05, 0.12);
    if (flinch) p = { ...p, hips: add(p.hips, [0, 0.02 * flinch, -0.03 * flinch]), nod: p.nod + 0.1 * flinch };
    if (t > 9.12) p = { ...p, face: p.face + 0.09 * Math.sin((t - 9.2) * 26) * smooth(t, 9.18, 9.26) * (1 - smooth(t, 9.4, REST)) };
    if (waiting > 0.3) {
      const tap = Math.max(0, Math.sin(waiting * 15)) * smooth(waiting, 0.3, 0.5);
      p = { ...p, feet: [{ ...p.feet[0], tip: -0.4 * tap }, p.feet[1]] };
    }
    return p;
  }
  if (t < 10.16) return blend(HER_KEYS[HER_KEYS.length - 1]![1], running(t), smooth(t, 9.7, 9.84));
  const k = (t - 10.16) / 0.32;
  return lifted(blend(running(10.16), riding(t, wagon), smooth(k)), arc(k, 0.42));
}

/* -------------------------------------------------------------------------- */
/*  Him                                                                       */
/* -------------------------------------------------------------------------- */

export const HIM = 1.12;
const HIS_SPOT: [number, number] = [1.08, 0.86];
const YOU = -PI / 2;

/** Where he likes to stand, by how much track is down. */
export const hisSpot = curve([[-1, -1.05], [0, -1.05], [1, -0.56], [2, 0.05], [3, 0.35], [4, 0.57], [5, 0.74], [6, 0.87], [7, 0.96], [8, 1.03], [9, 1.06], [10, 1.08]]);

/** How he's doing while he carries: his place and speed, and what his throws are doing to his head. */
export interface Carry {
  laid: number;
  clock: number;
  x: number;
  /** 1 when he's running, 1 when his feet are moving at all. */
  run: number;
  walk: number;
  /** Winding up, then letting go. */
  dip: number;
  toss: number;
  /** 1 once he has nothing left to throw. */
  empty: number;
}
function carrying({ laid, clock, x, run, walk, dip, toss, empty }: Carry): Pose {
  const panic = smooth(laid, 5.9, 8.9);
  const turn = mix(-1.9, -0.35, run);
  const y = mix(0.94, HIS_SPOT[1], smooth(laid, 7.5, 9.8));
  const wobble = (0.06 + 0.09 * panic) * Math.sin(clock * 9) + 0.05 * Math.sin(clock * 14.3);
  const shouting = laid > 7.4 && laid < 9.3 && walk + dip + toss > 0.1;
  const p = stand(HIM, x, y, turn, {
    lean: mix(-0.03, 0.2, run) - 0.1 * toss + 0.06 * dip,
    roll: 0.05 * Math.sin(clock * 7.1) * (1 + panic),
    face: mix(clamp(Math.atan2(-1.05, herX(laid) - 0.15 - x), -2.3, -1.05), -0.75, run),
    nod: -0.1 + 0.24 * dip - 0.2 * toss,
    tilt: 0.05,
    brow: -0.25 - 0.25 * panic,
    mouth: shouting ? (Math.sin(clock * 9) > 0.2 ? 2.7 : 1.25) : 0.95,
    look: -0.4,
    high: 0.268 - 0.022 * dip + 0.012 * toss,
    hands: [[0.05, 0.44, 0.76 + wobble], [0.05, -0.44, 0.76 - wobble]],
    elbows: [-0.5, -0.5],
  });
  p.hips[2] += 0.03 * run * Math.abs(Math.sin((x / 0.44) * TAU));
  const [c, n] = [Math.cos(turn), Math.sin(turn)];
  const foot = ([along, up]: [number, number], side: number): Foot => ({
    p: [x + along * walk - n * side * HIM, y + c * side * HIM, 0.062 + (0.07 + 0.1 * run) * up * walk],
    turn,
    tip: 0.5 * up * walk,
  });
  const [l, r] = steps(x, 0.44);
  p.feet = [foot(l, 0.075), foot(r, -0.075)];
  return empty > 0 ? blend(p, HIS_KEYS[0]![1], empty) : p;
}

const him = (s: Stance) => stand(HIM, HIS_SPOT[0], HIS_SPOT[1], YOU - 0.18, s);
const PROUD: [Vec3, Vec3] = [[0.03, 0.195, 0.35], [0.03, -0.195, 0.35]];
const TIPPING: [Vec3, Vec3] = [[0.17, 0.14, 0.45], [0.04, -0.44, 0.66]];
const HIS_KEYS: Keys<Pose> = [
  [3.62, him({ face: YOU + 0.55, nod: -0.06, mouth: 0.98, brow: -0.1, hands: PROUD, elbows: [0.15, 0.15], lean: -0.08 })],
  [4.3, him({ face: YOU + 0.62, nod: -0.04, mouth: 0.9, hands: PROUD, elbows: [0.15, 0.15] }), 0.14],
  // tips his hat for the next one. Nothing. Again. Nothing
  [4.44, him({ face: YOU + 0.62, nod: 0.26, mouth: 0.85, lean: 0.12, roll: 0.06, hands: TIPPING }), 0.1],
  [4.54, him({ face: YOU + 0.66, nod: -0.22, mouth: 0.8, lean: -0.08, roll: 0.06, hands: TIPPING }), 0.08],
  [4.68, him({ face: YOU + 0.62, nod: 0.34, mouth: 0.3, lean: 0.18, roll: 0.08, hands: TIPPING }), 0.11],
  [4.78, him({ face: YOU + 0.66, nod: -0.26, mouth: 0.1, lean: -0.1, roll: 0.08, hands: TIPPING }), 0.08],
  // feels around up there, and shrugs
  [4.98, him({ face: YOU + 0.05, nod: -0.46, mouth: 2.55, brow: -0.3, hands: [[0.03, 0.265, 0.97], [0.03, -0.265, 0.97]], elbows: [-0.1, -0.1], lean: -0.05 }), 0.15],
  [5.24, him({ face: YOU + 0.42, nod: -0.05, tilt: 0.12, mouth: 0.26, brow: -0.55, hands: [[0.17, 0.27, 0.5], [0.13, -0.36, 0.52]], elbows: [-0.9, -0.9] }), 0.13],
  [5.42, him({ face: YOU - 0.42, nod: 0.02, mouth: 0.18, brow: -0.5, hands: [[0.12, 0.32, 0.44], [0.12, -0.32, 0.44]], elbows: [-0.9, -0.9] }), 0.13],
  [5.6, him({ face: YOU - 0.4, nod: -0.1, mouth: 2.8, brow: -0.45, hands: [[0.1, 0.3, 0.84], [0.1, -0.38, 0.8]], lean: -0.12 }), 0.09],
  [5.9, him({ face: YOU + 0.66, nod: 0.18, mouth: 0.05, brow: -0.1, hands: [[0.14, 0.18, 0.4], [0.14, -0.18, 0.4]], lean: 0.06 }), 0.16],
  // an idea
  [6.06, him({ face: YOU + 0.1, nod: -0.2, mouth: 0.98, brow: -0.4, hands: [[0.08, 0.24, 0.42], [0.1, -0.27, 1.02]], lean: -0.06 }), 0.12],
  [6.22, him({ face: YOU + 0.3, nod: 0, mouth: 0.9, high: 0.185, lean: 0.3, hands: [[-0.1, 0.3, 0.4], [-0.1, -0.3, 0.4]] }), 0.12],
];

/** The missing piece, played by himself. */
const FLAT: Pose = {
  hips: [GAP, -0.12, FLOOR + 0.125],
  turn: YOU,
  lean: 1.27,
  roll: 0,
  face: YOU,
  nod: -0.14,
  tilt: 0,
  hands: [[GAP + 0.13, -0.815, 0.045], [GAP - 0.13, -0.815, 0.045]],
  elbows: [-0.2, -0.2],
  feet: [{ p: [GAP + 0.09, 0.2, FLOOR + 0.075], turn: YOU, tip: 1.1 }, { p: [GAP - 0.09, 0.2, FLOOR + 0.075], turn: YOU, tip: 1.1 }],
  brow: -0.1,
  mouth: 0.95,
  eyes: 0,
  look: 0,
  flat: 0.62,
  hat: true,
};
const flat = (s: Partial<Pose>): Pose => ({ ...FLAT, ...s });
const FLAT_KEYS: Keys<Pose> = [
  [6.6, flat({ mouth: 0.98 })],
  // come on then
  [6.76, flat({ face: YOU - 0.45, nod: -0.2, hands: [FLAT.hands[0], [GAP - 0.4, -0.62, 0.34]] }), 0.12],
  [7.02, flat({ nod: 0.02, mouth: 1.25, eyes: 1, brow: 0.1 }), 0.12],
  [7.3, flat({ mouth: 0.98, eyes: 2, brow: -0.3, nod: -0.12 }), 0.1],
  [7.74, flat({ face: YOU + 0.25, nod: -0.3, mouth: 2.7, brow: -0.5 }), 0.1],
  // oh. Er
  [8.1, flat({ face: YOU - 0.8, nod: -0.02, mouth: 0.04, brow: -0.35 }), 0.13],
  [8.92, flat({ face: YOU + 0.04, nod: -0.16, tilt: 0.13, mouth: 1.28, brow: -0.55 }), 0.2],
  [9.08, flat({ face: YOU - 0.4, nod: -0.1, mouth: 1.25, brow: -0.5 }), 0.1],
  [9.3, flat({ face: YOU + 0.18, nod: -0.1, mouth: 1.25, brow: -0.5 }), 0.1],
  [9.52, flat({ face: YOU + 0.42, nod: -0.26, tilt: 0.06, mouth: 2.35, brow: -0.35 }), 0.1],
  [9.86, flat({ mouth: 0.98, eyes: 2, brow: -0.3, nod: -0.12 }), 0.12],
  [10.8, flat({ face: YOU + 0.45, nod: -0.1, mouth: 0.9, brow: -0.3 }), 0.12],
  // the track is leaving, and he's track
  [
    10.98,
    flat({
      face: YOU + 0.62,
      nod: -0.16,
      mouth: 2.9,
      brow: -0.55,
      hips: [GAP + 0.06, 0.32, FLOOR + 0.215],
      feet: [{ p: [GAP + 0.02, 0.44, 0.2], turn: YOU, tip: 2.2 }, { p: [GAP - 0.16, 0.44, 0.26], turn: YOU, tip: 2.2 }],
      hands: [[GAP + 0.4, 0.02, 0.1], [GAP - 0.18, -0.36, 0.02]],
    }),
    0.12,
  ],
];

function lying(t: number, train: number): Pose {
  let p = follow(t, FLAT_KEYS, blend);
  // it tickles
  const tickle = Math.max(smooth(t, 7.24, 7.34) * (1 - smooth(t, 7.62, 7.72)), smooth(t, 9.8, 9.9) * (1 - smooth(t, 10.72, 10.8)));
  const [a, b] = [Math.sin(t * 47) * tickle, Math.sin(t * 31 + 1) * tickle];
  // a wheel on his back
  let press = 0;
  for (const m of AXLES.engine) press = Math.max(press, bumpAt(train + m, t) / 0.14);
  for (const w of WAGONS) for (const m of AXLES.wagon) press = Math.max(press, bumpAt(train - w + m, t) / 0.14);
  // and the landing
  const since = t - LANDS;
  const flop = since < 0.5 ? 1.3 * Math.exp(-since * 11) * Math.sin(since * 30) : 0;
  p = {
    ...p,
    hips: add(p.hips, [0.006 * a, 0, 0.006 * b - 0.02 * flop]),
    nod: p.nod + 0.05 * a - 0.05 * press + 0.16 * flop,
    tilt: p.tilt + 0.07 * b,
    flat: p.flat * (1 - 0.13 * press) * (1 - 0.16 * flop),
  };
  let [left, right] = p.hands;
  right = add(right, [0.07 * Math.sin((t - 6.7) * 34) * smooth(t, 6.68, 6.74) * (1 - smooth(t, 6.84, 6.9)), 0, 0]);

  // hiding the evidence: the piece goes on his head, and the hat goes on the piece
  if (t > 8.96 && t < 9.58) {
    const now = Math.min(t, HAT_ON - 1e-3);
    const [piece, hat] = [loosePiece(now), looseHat(now)];
    const reach = smooth(t, 9.1, 9.24);
    if (hat) left = between(left, add(hat.p, [0.16 * smooth(t, 9.2, 9.36) - 0.05, 0.06, 0.07]), smooth(t, 9.06, 9.2) * (1 - smooth(t, 9.42, 9.56)));
    if (piece) right = between(right, add(piece.p, [-0.02 - 0.08 * reach, 0.12 * (1 - reach), 0.03]), smooth(t, 8.96, 9.08) * (1 - smooth(t, 9.38, 9.54)));
  }
  // a hand on the last wagon, and it isn't letting go
  const along = pulled(t);
  if (t > 10.74) left = between(left, [Math.min(train - 2.4, GAP + 0.5 + along), -0.12, 0.16], smooth(t, 10.74, GRABS));
  p = { ...p, hands: [left, right] };
  return along ? moved(p, [along, 0, 0]) : p;
}

/** From his spot to flat in the gap, on his belly. */
function diving(t: number): Pose {
  const k = clamp((t - 6.22) / (LANDS - 6.22));
  const [from, to] = [HIS_KEYS[HIS_KEYS.length - 1]![1], FLAT_KEYS[0]![1]];
  const p = lifted(
    {
      ...blend(from, { ...to, lean: 0, flat: 1 }, k),
      hips: [mix(from.hips[0], to.hips[0], 1 - (1 - k) ** 1.45), mix(from.hips[1], to.hips[1], k * k * 0.45 + k * 0.55), mix(from.hips[2], to.hips[2], k)],
      lean: mix(0.3, 1.27, smooth(k, 0.08, 0.95)),
      flat: mix(1, 0.62, smooth(k, 0.7, 1)),
      mouth: 2.9,
      brow: -0.5,
      nod: -0.12,
    },
    arc(k, 0.52),
  );
  // arms and legs out in the air
  const [x, y, z] = p.hips;
  const spread = smooth(k, 0, 0.25) * (1 - smooth(k, 0.75, 1));
  const hand = (i: 0 | 1, side: number) => between(p.hands[i], [x + side, y - 0.22, z + 0.3], spread);
  const foot = (i: 0 | 1, side: number): Foot => ({ p: between(p.feet[i].p, [x + side, y + 0.32, z - 0.02], spread), turn: YOU, tip: mix(p.feet[i].tip, 1.4, spread) });
  return { ...p, hands: [hand(0, 0.52), hand(1, -0.52)], feet: [foot(0, 0.12), foot(1, -0.12)] };
}

/** His part in the ending. */
export function hisEnding(t: number, train: number): Pose {
  if (t >= LANDS) return { ...lying(t, train), hat: t < HAT_OFF || t >= HAT_ON };
  if (t >= 6.22) return diving(t);
  let p = follow(t, HIS_KEYS, blend);
  p = lifted(p, arc((t - 5.52) / 0.24, 0.15) + arc((t - 5.98) / 0.14, 0.04));
  if (t > 4.98 && t < 5.14) {
    const pat = 0.035 * Math.sin(((t - 4.98) / 0.08) * PI) ** 2;
    p = { ...p, hands: [add(p.hands[0], [0, 0, pat]), add(p.hands[1], [0, 0, pat])], nod: p.nod + pat };
  }
  return p;
}
export const hisWork = carrying;

/* -------------------------------------------------------------------------- */
/*  What's on his head                                                        */
/* -------------------------------------------------------------------------- */

export const HEAD = 0.205;
/** Where a hat sits, how it's turned, and how big the head under it is. */
export function crown(o: Pose, size: number): Placed & { r: number } {
  const body = qmul(turnZ(o.turn), qmul(turnX(o.roll), turnY(o.lean)));
  const head = qmul(turnZ(o.face), qmul(turnY(o.nod), turnX(o.tilt)));
  const r = HEAD * size;
  const middle = add(inside(o.hips, body, [0, 0, 0.395 * size]), add(rotate(head, [0.012 * size, 0, 0.12 * size]), rotate(body, [0, 0, 0.04 * size])));
  return { p: inside(middle, head, [-0.02 * r, 0, 0.02 * r]), q: qmul(head, turnY(-0.15)), r };
}

const LEANS = [0.05, -0.09, -0.08, 0.07, 0.1, -0.06, -0.09, 0.05, 0.08, -0.07, 0.03];
/** The pieces he hasn't thrown, in a tower with its own opinion. Piece 11 is at the bottom, and it's cut off after `top`. */
export function tower(o: Pose, top: number, sway: number, clock: number): Placed[] {
  const out: Placed[] = [];
  const c = crown(o, HIM);
  let p = inside(c.p, c.q, scale([-0.11, 0.02, 1.475], c.r));
  let q = qmul(qmix(STRAIGHT, qmul(c.q, turnZ(-o.face)), 0.45), turnZ(o.face));
  for (let i = LAST; i >= top; i--) {
    const j = LAST - i;
    q = qmul(turnY(LEANS[j]! * 0.75 + sway * (0.13 + j * 0.006) + 0.012 * Math.sin(clock * 6 - j * 0.7)), q);
    const r = pick(j + 40) - 0.5;
    out[i] = { p, q: qmul(q, turnZ(1.8 + r * 0.55 + (j % 2 ? PI : 0))) };
    p = add(p, rotate(q, [r * 0.03, (pick(j + 9) - 0.5) * 0.03, PIECE.thick + 0.0015]));
  }
  return out;
}

/** Piece i on its way from the top of the tower to her hand. */
export function inTheAir(i: number, from: Placed, k: number): Placed {
  const to = sub(palm(i), rotate(CAUGHT, GRIP_FAR));
  return { p: add(between(from.p, to, k), [0, 0, arc(k, 0.2 + 0.1 * pick(i))]), q: qmul(qmix(from.q, CAUGHT, k), turnY(-TAU * k)) };
}

/** How the missing piece lies in his hat: [turn, place in heads]. */
const TUCKED = qmul(turnX(0.2), qmul(turnY(-0.06), turnZ(0.62)));
let off: ReturnType<typeof crown> | undefined;
const atHatOff = () => (off ??= crown(lying(HAT_OFF, trainThen(HAT_OFF)), HIM));

/** His hat, off for a walk. */
export function looseHat(t: number): Placed | null {
  if (t < HAT_OFF || t >= HAT_ON) return null;
  const from = atHatOff();
  const to: Vec3 = [2.36, -0.9, -0.026];
  const lies = turnZ(YOU + 2.2);
  const k = (t - HAT_OFF) / (HAT_LANDS - HAT_OFF);
  if (k < 1) {
    const s = Math.sin(PI * k);
    return { p: add(between(from.p, to, k), [0, -0.1 * s, arc(k, 0.62)]), q: qmul(turnY(0.42 * s), qmix(from.q, lies, k)) };
  }
  const since = t - HAT_LANDS;
  if (t < 9.2) {
    const w = 0.16 * Math.exp(-since * 7) * Math.sin(since * 24);
    return { p: add(to, [0, 0, arc(since / 0.16, 0.035) + Math.abs(w) * 0.1]), q: qmul(turnY(w), lies) };
  }
  const m = smooth(t, 9.2, HAT_ON);
  const head = crown(follow(t, FLAT_KEYS, blend), HIM);
  return { p: add(between(to, add(head.p, [0, 0, 0.05 * (1 - m)]), m), [0, -0.05 * Math.sin(PI * m), arc(m, 0.3)]), q: qmix(lies, head.q, m) };
}

/** And what was in it. */
export function loosePiece(t: number): Placed | null {
  if (t < HAT_OFF || t >= HAT_ON) return null;
  const from = atHatOff();
  const to: Vec3 = [1.21, -0.95, 0.006];
  const lies = turnZ(PI / 2 + 0.16);
  const k = (t - HAT_OFF) / (CLACK - HAT_OFF);
  if (k < 1)
    return {
      p: add(between(inside(from.p, from.q, scale([-0.12, 0.02, 1.15], from.r)), to, k), [0, -0.06 * Math.sin(PI * k), arc(k, 0.44)]),
      q: qmul(qmix(qmul(from.q, TUCKED), lies, k), turnY(TAU * k)),
    };
  const since = t - CLACK;
  if (t < 9.08) {
    const w = 0.15 * Math.exp(-since * 13) * Math.abs(Math.cos(since * 30)) * smooth(since, 0, 0.02);
    return { p: add(to, [0, 0, arc(since / 0.13, 0.035) + w * 0.14]), q: qmul(lies, turnY(w)) };
  }
  const m = smooth(t, 9.08, 9.27);
  const head = crown(follow(t, FLAT_KEYS, blend), HIM);
  const s = Math.sin(PI * m);
  return {
    p: add(between(to, inside(head.p, head.q, scale([-0.08, 0, 0.96], head.r)), m), [-0.1 * s, -0.1 * s, arc(m, 0.14)]),
    q: qmix(lies, qmul(head.q, turnZ(0.62)), m),
  };
}

/* -------------------------------------------------------------------------- */
/*  The driver                                                                */
/* -------------------------------------------------------------------------- */

/** A sheep. It has never once touched the brake. */
export interface Driver {
  turn: number;
  nod: number;
  tilt: number;
  /** How far its eyelids are down: -1 shut, above 0 is wide open... for a sheep. */
  lids: number;
  look: [number, number];
  /** An arm up to the whistle, and the pull. */
  reach: number;
  pull: number;
  ears: number;
}
const sheep = (d: Partial<Driver> = {}): Driver => ({ turn: -1.12, nod: -0.3, tilt: 0, lids: 0.38, look: [0, 0], reach: 0, pull: 0, ears: 0, ...d });
const mixDriver = (a: Driver, b: Driver, k: number): Driver => ({
  turn: mix(a.turn, b.turn, k),
  nod: mix(a.nod, b.nod, k),
  tilt: mix(a.tilt, b.tilt, k),
  lids: mix(a.lids, b.lids, k),
  look: [mix(a.look[0], b.look[0], k), mix(a.look[1], b.look[1], k)],
  reach: mix(a.reach, b.reach, k),
  pull: mix(a.pull, b.pull, k),
  ears: mix(a.ears, b.ears, k),
});
const SHEEP_KEYS: Keys<Driver> = [
  [4.6, sheep()],
  [5.2, sheep({ turn: -0.55, nod: -0.26, lids: 0.48 }), 0.24],
  [5.46, sheep({ turn: -0.55, reach: 1, lids: 0.3 }), 0.14],
  [5.52, sheep({ turn: -0.55, nod: -0.36, lids: -0.35, reach: 1, pull: 1, ears: -0.4 }), 0.05],
  [5.86, sheep({ turn: -0.55, nod: -0.36, lids: -0.35, reach: 1, pull: 1, ears: -0.4 })],
  [5.92, sheep({ turn: -0.6, nod: -0.28, reach: 1 }), 0.06],
  [6.24, sheep({ turn: -0.85, nod: -0.26, lids: 0.55 }), 0.18],
  [7, sheep({ turn: -1.05 }), 0.2],
  // looks at the piece, then at you
  [8.16, sheep({ turn: -2.02, nod: -0.24, lids: 0.66, look: [0, -0.42], ears: 0.25 }), 0.15],
  [8.72, sheep({ turn: -1.16, nod: -0.2, lids: 0.16, look: [0, -0.5], tilt: 0.12 }), 0.22],
  [9.3, sheep({ turn: -1.12, nod: -0.24, lids: 0.3 }), 0.2],
  // two toots, and off
  [9.5, sheep({ turn: -1.05, nod: -0.3, lids: 0.1, reach: 1, pull: 1 }), 0.04],
  [9.58, sheep({ turn: -1.05, nod: -0.28, lids: 0.2, reach: 1 }), 0.05],
  [9.64, sheep({ turn: -1.05, nod: -0.34, lids: -0.3, reach: 1, pull: 1, ears: -0.3 }), 0.05],
  [9.84, sheep({ turn: -1.05, reach: 1, lids: 0.3 }), 0.06],
  [10.02, sheep(), 0.16],
];
export const driving = (t: number | null): Driver => (t === null ? sheep() : follow(t, SHEEP_KEYS, mixDriver));
