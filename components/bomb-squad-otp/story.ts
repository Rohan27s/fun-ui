/**
 * Bomb squad OTP - what happens.
 *
 * It follows the person typing, not a recording. Every digit brings the spark
 * a box closer. Once the code is complete it runs for the bomb, and waits at
 * the last moment for your answer: nobody can tell from the picture or the
 * sound how it's going to end, because the story doesn't know either. Only
 * the two endings have a script. squad.ts draws whatever comes out of here.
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
export const mix3 = (a: Vec3, b: Vec3, k: number): Vec3 => [mix(a[0], b[0], k), mix(a[1], b[1], k), mix(a[2], b[2], k)];
/** 0 before a, 1 after b, eased between. */
export const smooth = (x: number, a = 0, b = 1) => {
  if (x <= a) return 0;
  const u = Math.min(1, (x - a) / (b - a));
  return u * u * (3 - 2 * u);
};
export const normalize = (v: Vec3): Vec3 => {
  const l = Math.hypot(...v) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};
/** The same random number every time for the same n. */
const chance = (n: number) => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};
/** Up and down again while x goes from 0 to 1. */
const hop = (x: number) => (x > 0 && x < 1 ? Math.sin(Math.PI * x) : 0);
/** 0 to 1, past it and back, `s` seconds after it was let go. */
const spring = (s: number, speed: number, dies: number) => (s <= 0 ? 0 : 1 - Math.exp(-dies * s) * Math.cos(speed * s));
/** Something that was knocked `s` seconds ago. */
const ring = (s: number, speed: number, dies: number) => (s <= 0 ? 0 : Math.exp(-dies * s) * Math.sin(speed * s));
/** Dies away from 1, starting `s` seconds ago. */
const fade = (s: number, speed: number) => (s < 0 ? 0 : Math.exp(-speed * s));
const easeOut = (x: number) => 1 - (1 - clamp(x)) ** 3;

/* -------------------------------------------------------------------------- */
/*  Where things are. x runs along the boxes, y away from you, z up.          */
/* -------------------------------------------------------------------------- */

export const BOX = { width: 1.24, height: 1.3, depth: 0.26 };
const APART = 1.42;
/** The boxes are counted from the bomb, which never moves. */
export const boxX = (i: number, count: number) => 1.21 - APART * (count - 1 - i);
export const CHICK = { y: 0.7, r: 0.505 };
export const BOMB = { p: [2.92, -0.02, 0.84] as Vec3, r: 0.84, leans: normalize([-0.46, -0.3, 0.84]) };
/** Where the fuse goes in. */
const NECK = BOMB.p.map((v, k) => v + BOMB.leans[k]! * (BOMB.r + 0.19)) as Vec3;

/** The fuse on the ground, in front of the boxes. It's never quite straight. */
export const FUSE = { y: -0.86, z: 0.062, wave: 0.05, waves: 1.5, starts: 0.6 };
export const fuseX = (count: number) => -3.72 - APART * (count - 4);

export interface Path {
  /** How long the fuse is, and the point that far along it. */
  length: number;
  at: (distance: number) => Vec3;
}
export function layFuse(count: number): Path {
  const points: Vec3[] = [];
  const from = fuseX(count);
  const ground = (x: number): Vec3 => [x, FUSE.y + FUSE.wave * Math.sin(x * FUSE.waves + FUSE.starts), FUSE.z];
  const up = ground(1.45);
  for (let i = 0; i < 160; i++) points.push(ground(mix(from, up[0], i / 160)));
  // off the ground and up the side of the bomb
  const a: Vec3 = [2.25, FUSE.y - 0.03, 0.01];
  const b: Vec3 = [NECK[0] + BOMB.leans[0] * 0.55 - 0.1, NECK[1] + BOMB.leans[1] * 0.55, NECK[2] + BOMB.leans[2] * 0.55];
  for (let i = 0; i <= 120; i++) {
    const t = i / 120;
    const s = 1 - t;
    points.push([0, 1, 2].map((k) => s ** 3 * up[k]! + 3 * s * s * t * a[k]! + 3 * s * t * t * b[k]! + t ** 3 * NECK[k]!) as Vec3);
  }
  const far = [0];
  for (let i = 1; i < points.length; i++) far.push(far[i - 1]! + Math.hypot(...points[i]!.map((v, k) => v - points[i - 1]![k]!)));
  const length = far[far.length - 1]!;
  return {
    length,
    at(distance) {
      const d = clamp(distance, 0, length);
      let [lo, hi] = [0, far.length - 1];
      while (hi - lo > 1) {
        const m = (lo + hi) >> 1;
        if (far[m]! <= d) lo = m;
        else hi = m;
      }
      return mix3(points[lo]!, points[hi]!, (d - far[lo]!) / (far[hi]! - far[lo]! || 1));
    },
  };
}

/* -------------------------------------------------------------------------- */
/*  What there is to draw                                                     */
/* -------------------------------------------------------------------------- */

export interface Box {
  x: number;
  z: number;
  tilt: number;
  /** 1, or a little less while it's being pressed. */
  size: number;
  /** -1 for none. */
  digit: number;
  digitSize: number;
  soot: number;
  green: number;
  /** The line round the box that's next, and the caret in it. */
  ring: number;
  caret: number;
}

export interface Chick {
  /** Which of the four: they each have something of their own. */
  who: number;
  x: number;
  z: number;
  turn: number;
  tilt: number;
  nod: number;
  soot: number;
  /** 0 to 1: how far the eyelids are down, and which eyes are squeezed shut. */
  lid: number;
  shut: [number, number];
  joy: boolean;
  wide: number;
  fear: number;
  mouth: number;
  look: Vec3;
  /** -1 is off the box, 0 is holding on to it, 1 is up in the air. */
  wings: number;
  hat: { x: number; z: number; tilt: number; nod: number; off: number };
  /** Fluff standing on end, tips still glowing, and how far it trails behind. */
  puff: number;
  ember: number;
  trail: Vec3;
  twist: number;
}

export interface Puff {
  p: Vec3;
  r: number;
  shade: number;
  thick: number;
  /** How much fire is still in it. */
  heat: number;
  seed: number;
}

export interface Streak {
  /** Where it was thrown from, and its two ends from there: right and up on the screen. */
  p: Vec3;
  from: [number, number];
  to: [number, number];
  /** How bright it still is, and how thick. */
  heat: number;
  thick: number;
}

export interface Scene {
  t: number;
  boxes: Box[];
  chicks: Chick[];
  bomb: { shown: boolean; p: Vec3; size: Vec3 };
  /** What's left of it starts at `tip`. The page is marked up to `mark`. */
  fuse: { tip: number; lit: boolean; lift: number; mark: number; marked: number };
  /** How bright the spark is, and the fire of the bang. */
  spark: number;
  blast: number;
  flash: number;
  /** 0 is day, 1 is only the spark. */
  dusk: number;
  scorch: number;
  camera: { x: number; z: number; zoom: number };
  puffs: Puff[];
  streaks: Streak[];
  bits: { p: Vec3; r: number }[];
}

/* -------------------------------------------------------------------------- */
/*  The four of them                                                          */
/* -------------------------------------------------------------------------- */

/** How high they peek over their box: calm, scared and covered in soot. */
const HIGH = { calm: [0.25, 0.29, 0.24, 0.27], scared: [0.15, 0.11, 0.16, 0.1], sooty: [0.27, 0.23, 0.29, 0.25] };
const TILT = { calm: [0.05, -0.03, -0.05, -0.08], sooty: [0.07, -0.05, 0.08, -0.1] };
const HAT = { calm: [0.05, -0.04, 0.03, -0.06], sooty: [0.24, -0.2, 0.12, 0.42], x: [0.03, -0.03, 0.02, 0.07], z: [0.03, 0.02, 0.04, 0.01] };
/** How much soot comes off a box when its digit lands, and how crooked the bang leaves it. */
const WIPED = [0.35, 0.45, 0.62, 0.74];
const CROOKED = [0.012, -0.02, 0.03, -0.035];

/* The two endings, in seconds. After the bang... */
const BANG = { rise: 0.77, last: 1.17, says: 0.83, tonk: 2.0, cough: 2.57, lands: 3.2 };
/** ...from the new bomb landing... */
const NEW = { out: 0.09, laid: 0.39, lit: 0.43 };
/** ...and from the spark going out. */
const SAFE = { peek: [0.3, 0.5], ok: 0.66, shake: 0.12, toss: 0.46, caught: 1.2, done: 1.75 };
/** From the spark going in to what comes out: everybody holds their breath. */
const HOLD = 0.4;
/** The spark takes at least this long to get there, however quick your server is. */
const QUICKEST = 0.95;
const NOT_YET = Infinity;

export type Say = "enter" | "checking" | "wrong" | "late" | "again" | "verified";
export type Cue =
  | "digit" | "wipe" | "erase" | "check" | "heart" | "in" | "bang" | "rise" | "wrong" | "tonk" | "cough" | "whistle"
  | "land" | "laid" | "lit" | "fizz" | "peek" | "verified" | "shake" | "toss" | "jump" | "caught" | "done";

export interface StoryOptions {
  length: number;
  /** Seconds to type the code in. 0 is no hurry. */
  seconds: number;
  /** Reduced motion: only the outcomes, none of the acting. */
  still: boolean;
  onSay: (what: Say) => void;
  onBang: (late: boolean) => void;
  onDone: () => void;
  onCue: (cue: Cue, who: number) => void;
}

export type Story = ReturnType<typeof createStory>;

export function createStory({ length: count, seconds, still, onSay, onBang, onDone, onCue }: StoryOptions) {
  const path = layFuse(count);
  const last = count - 1;
  /** The one who coughs, and the one whose helmet comes back late. */
  const cougher = Math.max(0, count - 3);
  const spots = Array.from({ length: count }, (_, i) => i);
  const whoIs = (i: number) => (((i - count) % 4) + 4) % 4;
  const xs = spots.map((i) => boxX(i, count));
  const later = (i: number) => (count > 1 ? i / last : 0);
  /** Where the spark waits: under the box that's next, and under the last one. */
  const under = (typed: number) => mix(0.5, path.length - 3.45, typed / count);

  let t = 0;
  let before = 0;
  let phase: "enter" | "check" | "bang" | "done" = "enter";
  let focused = false;
  let waiting = false; // the code is complete, but there's no fuse to burn yet
  let answer: boolean | null = null;
  let late = false;
  let sooty = false; // since the last bang

  // when things happened, or will
  let burn = NOT_YET;
  let dims = NOT_YET;
  let went = NOT_YET;
  let boom = NOT_YET;
  let tonk = NOT_YET;
  let cough = NOT_YET;
  let lands = NOT_YET;
  let ok = NOT_YET;
  let again = NOT_YET;
  let lit = 0.35;
  let touched = 0;

  const fuse = { tip: 0.1, from: 0.1, speed: 0, burning: false };
  /** After a bang there's less of it left. */
  const shorter = path.length - 4.8 - (count - 4) * APART * 0.5;
  const boxes = spots.map(() => ({ digit: -1, on: false, at: -9, off: -9, wiped: NOT_YET }));
  const squad = spots.map((i) => ({
    look: [xs[i]!, -3, 1] as Vec3,
    turn: 0,
    blink: 0.8 + i * 0.9 + Math.random() * 2,
    glance: 4 + Math.random() * 6,
    glanceAt: 0,
    was: [xs[i]!, 0, 0] as Vec3,
    // two springs each: for the fluff that trails behind, and for how it twists
    sway: [0, 0, 0, 0, 0, 0],
  }));
  const thrown: { p: Vec3; way: number; speed: number; age: number; life: number; thick: number; tail: number }[] = [];
  let owed = 0;
  let pointer: { p: Vec3; at: number } | null = null;

  const typed = () => boxes.filter((box) => box.on).length;
  const passed = (time: number) => before < time && time <= t;
  const rises = (i: number) => boom + mix(BANG.rise, BANG.last, later(i));
  const shakes = (i: number) => ok + SAFE.shake + 0.07 * i;
  const catches = (i: number) => ok + SAFE.caught + [0, 0.1, 0.2, 0.3][whoIs(i)]!;
  const fallen = (time: number) => (time < lands ? 54 * (lands - time) ** 2 : 0);

  /* ---- what can happen -------------------------------------------------- */

  function goOff(tooLate: boolean) {
    phase = "bang";
    late = tooLate;
    sooty = true;
    waiting = false;
    fuse.burning = false;
    burn = dims = went = ok = again = NOT_YET;
    boom = t;
    tonk = boom + BANG.tonk;
    cough = boom + BANG.cough;
    lands = boom + BANG.lands;
    lit = lands + NEW.lit;
    for (const box of boxes) box.wiped = NOT_YET;
    onCue("bang", last);
    onBang(tooLate);
    if (still) onSay(tooLate ? "late" : "wrong");
  }

  function goOut() {
    phase = "done";
    fuse.burning = false;
    burn = NOT_YET;
    ok = t + (sooty ? SAFE.ok : 0.42);
    onCue("fizz", last);
  }

  /** Somebody is already typing again, so the next bomb had better hurry. */
  function hurry() {
    const soon = Math.max(t + 0.75, boom + BANG.last + 0.5);
    if (lands <= soon) return;
    lands = soon;
    lit = lands + NEW.lit;
    if (tonk > t + 0.65) tonk = Math.min(tonk, Math.max(t + 0.65, lands - 0.12));
    if (cough > t && cough > lands - 0.4) cough = NOT_YET;
  }

  /** Reduced motion: straight to how it ends up. */
  function settle() {
    if (!still) return;
    if (phase === "bang") {
      boom = tonk = lands = t - 60;
      cough = NOT_YET;
      lit = t;
      phase = "enter";
      fuse.tip = fuse.from = shorter;
      fuse.burning = true;
    } else if (phase === "done" && ok > t - 30) {
      ok = t - 60;
    } else if (again < NOT_YET && again > t - 30) {
      again = t - 60;
      lit = t;
      fuse.tip = fuse.from = 0.1;
      fuse.burning = true;
    }
    before = t;
  }

  return {
    path,

    /** The code so far. */
    type(code: string) {
      const had = typed();
      if (phase === "done") {
        if (code) return;
        // cleared after it was verified: a new code, and a new fuse
        phase = "enter";
        sooty = false;
        boom = tonk = cough = lands = ok = went = dims = NOT_YET;
        again = t;
        lit = t + NEW.lit;
        touched = t;
        fuse.tip = path.length;
        onSay("enter");
        for (const box of boxes) box.wiped = NOT_YET;
      }
      boxes.forEach((box, i) => {
        const digit = i < code.length ? Number(code[i]) : -1;
        if (digit >= 0) {
          if (box.on && box.digit === digit) return;
          Object.assign(box, { digit, on: true, at: t });
          touched = t;
          if (box.wiped === NOT_YET) box.wiped = t;
          onCue("digit", i);
          if (sooty) onCue("wipe", i);
        } else if (box.on) {
          Object.assign(box, { on: false, off: t });
          touched = t;
          if (code || had === 1) onCue("erase", i);
        }
      });
      if (phase === "bang" && code) hurry();
    },

    /** The code is complete: off it goes. */
    check() {
      waiting = true;
      answer = null;
      onSay("checking");
    },

    /** What came back. */
    answer(right: boolean) {
      if (!waiting && phase !== "check") return;
      answer = right;
      if (!still) return;
      waiting = false;
      if (right) {
        goOut();
        ok = t;
        onSay("verified");
        onDone();
      } else goOff(false);
      settle();
    },

    focus(on: boolean) {
      focused = on;
      if (on) touched = t;
    },

    /** They keep an eye on whoever comes near. */
    notice(p: Vec3) {
      pointer = { p, at: t };
    },

    settle,

    /** Whether there's more going on than a spark. */
    busy: () => phase !== "enter" || waiting || t - touched < 2 || t < lit + 1,

    step(gap: number) {
      before = t;
      t += gap;

      /* ---- the fuse ------------------------------------------------------ */
      if (phase === "bang" && passed(lit)) phase = "enter";
      if (passed(lit)) {
        fuse.tip = fuse.from = lands < NOT_YET ? shorter : 0.1;
        fuse.burning = true;
        fuse.speed = 0;
        onCue("lit", 0);
      }
      if (phase === "enter" && fuse.burning) {
        if (waiting && t > lit + 0.12) {
          phase = "check";
          waiting = false;
          burn = dims = t;
          onCue("check", last);
        } else {
          // a digit pulls it closer, and with a time limit it never stands still
          const time = seconds > 0 ? mix(fuse.from, path.length, clamp((t - lit) / seconds)) : 0;
          const rest = under(typed()) + 0.3 * (1 - Math.exp(-(t - touched) / 7));
          fuse.tip = Math.max(fuse.tip, time, mix(fuse.tip, rest, 1 - Math.exp(-gap * 4.5)));
          if (time >= path.length - 0.01) {
            // out of time
            fuse.burning = false;
            went = t;
            answer = false;
            late = true;
            phase = "check";
            dims = t - 0.1;
            onCue("in", last);
          }
        }
      }
      if (phase === "check") {
        if (fuse.burning) {
          const left = path.length - fuse.tip;
          const known = answer !== null && t - burn > QUICKEST;
          const want = known ? Math.max(3, left * 2.6) : clamp((left - 0.28) * 1.9, 0, 2.6);
          fuse.speed = mix(fuse.speed, want, 1 - Math.exp(-gap * 7));
          fuse.tip += fuse.speed * gap;
          for (const beat of [0.1, 0.47, 0.8, 1.08, 1.32]) if (passed(burn + beat)) onCue("heart", 0);
          if (t - burn > 1.5 && Math.floor((t - burn) / 0.32) !== Math.floor((before - burn) / 0.32)) onCue("heart", 0);
          if (fuse.tip >= path.length) {
            if (known) {
              fuse.burning = false;
              went = t;
              onCue("in", last);
            } else fuse.tip = path.length - 0.01;
          }
        } else if (t >= went + HOLD) {
          if (answer) goOut();
          else goOff(late);
          answer = null;
        }
      }

      /* ---- everything that makes a sound, or says something -------------- */
      for (const i of spots) {
        if (passed(rises(i))) onCue("rise", i);
        if (passed(shakes(i)) && phase === "done") onCue("shake", i);
        if (passed(catches(i)) && phase === "done") onCue("caught", i);
      }
      if (passed(boom + BANG.says)) {
        if (!waiting) onSay(late ? "late" : "wrong");
        late = false;
        onCue("wrong", 0);
      }
      if (passed(tonk)) onCue("tonk", last);
      if (passed(cough)) onCue("cough", cougher);
      if (passed(lands - 0.62)) onCue("whistle", last);
      if (passed(lands)) {
        onCue("land", last);
        if (!waiting) onSay("again");
      }
      if (passed(lands + NEW.out) || passed(again)) onCue("laid", 0);
      if (phase === "done") {
        if (sooty) SAFE.peek.forEach((at, k) => passed(went + HOLD + at) && onCue("peek", Math.min(last, k * 2)));
        if (passed(ok)) {
          onSay("verified");
          onCue("verified", 0);
        }
        if (passed(ok + SAFE.toss)) onCue("toss", 0);
        for (let k = 0; k < 3; k++) if (passed(ok + SAFE.toss - 0.1 + 0.27 * k)) onCue("jump", k);
        if (passed(ok + SAFE.done)) {
          onCue("done", 0);
          onDone();
        }
      }

      /* ---- sparks: thrown out where the fuse burns, and pulled down ------ */
      if (fuse.burning) {
        for (owed += gap * 230; owed >= 1; owed--) {
          thrown.push({
            p: path.at(fuse.tip),
            way: TAU * Math.random(),
            speed: (0.5 + 2.6 * Math.random() ** 1.7) * (Math.random() < 0.12 ? 1.5 : 1),
            age: 0,
            life: 0.2 + 0.26 * Math.random(),
            thick: Math.random(),
            tail: 0.13 + 0.05 * Math.random(),
          });
        }
      }
      for (const s of thrown) s.age += gap;
      while (thrown.length && thrown[0]!.age > 0.5) thrown.shift();

      /* ---- where everybody looks ----------------------------------------- */
      const sinceBang = t - boom;
      const spark = path.at(fuse.tip);
      const bomb: Vec3 = [2.6, -0.4, 1.35];
      const near = pointer && t - pointer.at < 1.4 ? pointer.p : null;
      squad.forEach((chick, i) => {
        const x = xs[i]!;
        const you: Vec3 = [x, -9, BOX.height + 2.9];
        const next = (side: number, z = 0): Vec3 => [x + side * 3, -1.4, BOX.height + 0.42 + z];
        const at = (j: number, z: number): Vec3 => [xs[j]!, -0.9, BOX.height + z];
        const side = i === last ? -1 : i % 2 ? -1 : 1;
        let look = spark;
        if (phase === "done") look = t < ok - 0.1 ? bomb : t < ok + SAFE.toss + 0.03 ? you : t < catches(i) + 0.03 ? [x, -1.6, BOX.height + 2.6] : (near ?? you);
        else if (sinceBang > 0 && t < lit) {
          if (sinceBang < 0.2) look = bomb;
          else if (t > lands - 0.24) look = [2.8, -0.5, 1 + Math.min(4, fallen(t))];
          else if (t > cough + 0.03) look = i === cougher ? [x + 1.5, -3, BOX.height - 0.5] : at(cougher, 0.35);
          else if (t > tonk + 0.3) look = next(-side, -0.05);
          else if (t > tonk + 0.05) look = i === last ? [x + 0.3, -1.2, BOX.height + 1.7] : at(last, 1);
          else if (sinceBang > 1.49 + 0.05 * i) look = next(side);
          else look = you;
        } else if (phase === "check") look = fuse.burning ? spark : bomb;
        else if (near) look = near;
        else if (t - touched > 1.6) {
          if (t > chick.glance) {
            chick.glanceAt = t;
            chick.glance = t + 3.5 + 6 * Math.random();
          }
          if (t - chick.glanceAt < 0.9) look = i % 3 === 1 ? next(side) : you;
        }
        chick.look = mix3(chick.look, look, 1 - Math.exp(-gap * 30));
        const turn = clamp((look[0] - x) * 0.105, -0.34, 0.34);
        chick.turn = mix(chick.turn, turn, 1 - Math.exp(-gap * 12));
        if (t > chick.blink + 0.15) chick.blink = t + 1.6 + 3.6 * Math.random();
      });
      settle();
    },

    /** Everything at this moment. */
    scene(gap: number): Scene {
      const sinceBang = t - boom;
      const banged = sinceBang > 0;
      const sinceLanding = t - lands;
      const landed = sinceLanding > 0 && sinceLanding < 9;
      const holding = t >= went && t < went + HOLD ? smooth(t, went, went + HOLD) : 0;
      const safe = smooth(t, ok - 0.03, ok + 0.15);
      const checking = !still && t >= dims;
      const dusk = checking ? smooth(t, dims, dims + 0.45) * (1 - safe) : 0;
      const fear = checking ? smooth(t, dims + 0.05, dims + 0.7) * (1 - smooth(t, ok - 0.03, ok + 0.12)) : 0;
      const push = checking ? smooth(t, dims, dims + 1.7) * (1 - smooth(t, ok - 0.05, ok + 0.45)) : 0;
      const on = typed();

      /* ---- the boxes ----------------------------------------------------- */
      const sceneBoxes = boxes.map((box, i): Box => {
        const near = (i + 1) / count;
        const green = t - (ok + 0.07 * i);
        const isNext = i === on && !waiting && phase !== "check" && phase !== "done" && !(banged && sinceBang < BANG.last);
        const since = t - box.at;
        const knocked = banged && sinceBang < 1.4 && !still ? near * Math.exp(-5 * sinceBang) * Math.cos(13 * sinceBang) : 0;
        const size = box.on ? Math.min(1.25, 0.35 + 0.65 * spring(since, 26, 15)) : 1 - smooth(t, box.off, box.off + 0.1);
        return {
          x: xs[i]! - 0.34 * knocked,
          z: (landed ? 0.075 * hop(sinceLanding / 0.24) * (0.6 + 0.4 * near) : 0) + 0.1 * hop(green / 0.26),
          tilt: (sooty ? CROOKED[whoIs(i)]! * (1 - smooth(green, 0, 0.2)) : 0) - 0.1 * knocked,
          size: 1 - (box.on ? 0.13 * ring(since, 30, 13) : 0) + 0.13 * ring(green, 24, 8) - (landed ? 0.08 * ring(sinceLanding, 30, 10) : 0),
          digit: size > 0.02 ? box.digit : -1,
          digitSize: still ? 1 : size * (1 + 0.16 * ring(green, 24, 8)),
          soot: sooty && sinceBang > 0.02 ? (1 - smooth(green, 0, 0.16)) * (1 - WIPED[whoIs(i)]! * smooth(t, box.wiped + 0.01, box.wiped + 0.13)) : 0,
          green: smooth(green, 0, 0.1),
          ring: isNext ? (focused ? 1 : 0.45) : 0,
          caret: isNext && focused && (still || (t - touched + 0.3) % 1 < 0.6) ? 1 : 0,
        };
      });

      /* ---- the squad ----------------------------------------------------- */
      const sceneChicks = squad.map((chick, i): Chick => {
        const who = whoIs(i);
        const x = xs[i]!;
        const rise = t - rises(i);
        const shake = t - shakes(i);
        const caught = t - catches(i);
        const done = phase === "done";
        const clean = done ? smooth(shake, 0.03, 0.17) : 0;
        const soot = sooty && sinceBang > 0.02 ? 1 - clean : 0;
        const dirty = sooty ? 1 - (done ? smooth(shake, 0, 0.2) : 0) : 0;
        const joy = done && shake > 0.16 && caught < 0.1 && !still;
        const down = banged && sinceBang > 0.03 && rise < 0.8 && !still;

        // up and down behind the box
        let z = mix(mix(HIGH.calm[who]!, HIGH.sooty[who]!, dirty), HIGH.scared[who]!, fear);
        if (down) z = mix(-1.05, HIGH.sooty[who]!, spring(rise, 15, 8.5));
        let tilt = mix(TILT.calm[who]!, TILT.sooty[who]!, dirty);
        let nod = 0.05 - 0.03 * fear;
        let turn = chick.turn;
        if (!still) {
          boxes.forEach((box, j) => (z += box.on ? (j === i ? 0.1 : 0.022) * hop((t - box.at) / 0.24) : 0));
          if (landed) z += 0.11 * hop(sinceLanding / 0.24) * (0.7 + (0.3 * (i + 1)) / count);
          if (done) {
            z += 0.1 * hop((shake - 0.12) / 0.26);
            for (let k = 0; k < 3; k++) z += 0.13 * hop((t - (ok + SAFE.toss - 0.1) - 0.27 * k - 0.035 * i) / 0.25);
            if (caught > 0) z -= 0.11 * smooth(caught, 0, 0.045) * Math.exp(-11 * caught) * Math.cos(20 * caught);
            if (shake > 0 && shake < 0.5) turn += 0.5 * Math.sin(shake * 42) * (1 - smooth(shake, 0.1, 0.42));
          }
          const bonk = t - tonk;
          if (i === last && bonk > 0) z -= 0.15 * smooth(bonk, 0, 0.05) * Math.exp(-10 * bonk) * Math.cos(17 * bonk);
          z += 0.01 * Math.sin(3.7 * t + i * 1.3);
          tilt += 0.012 * Math.sin(2.3 * t + i * 2.2) + (joy ? 0.07 * Math.sin((t - ok) * 11.6 + i * 1.1) : 0);
        }
        const coughing = i === cougher && banged ? t - cough : -9;
        if (coughing > -0.3 && !still) {
          const breath = coughing < 0 ? smooth(coughing, -0.3, -0.04) : Math.exp(-12 * coughing);
          nod += -0.2 * breath + (coughing > 0 ? 0.34 * Math.exp(-6 * coughing) * Math.min(1, coughing / 0.03) : 0);
          z += 0.05 * breath;
        }

        // the helmet: crooked after the bang, one of them blown off and back late, all of them thrown up at the end
        const hat = { x: mix(0, HAT.x[who]!, dirty), z: mix(0, HAT.z[who]!, dirty), tilt: mix(HAT.calm[who]!, HAT.sooty[who]!, dirty), nod: -0.05 * dirty, off: 0 };
        const thrownFor = catches(i) - ok - SAFE.toss;
        const u = done && !still ? (t - ok - SAFE.toss) / thrownFor : -1;
        if (!still) {
          if (i === last && banged && sinceBang > 0.03 && t < tonk) {
            const falls = tonk - t;
            hat.z += 16 * falls * falls;
            hat.tilt += falls * 7;
            hat.off = smooth(falls, 0.05, 0.15);
          }
          if (i === last && banged) hat.z += 0.07 * Math.abs(ring(t - tonk, 14, 9));
          if (i !== last && down) hat.z += 0.1 * Math.abs(ring(rise - 0.12, 11, 6));
          if (landed) hat.z += 0.09 * hop((sinceLanding - 0.03) / 0.26);
          if (u > 0 && u < 1) {
            const way = i % 2 ? -1 : 1;
            hat.z += (1.1 + 0.16 * who) * 4 * u * (1 - u);
            hat.tilt += TAU * u * way;
            hat.x += 0.1 * Math.sin(Math.PI * u) * -way;
            hat.off = smooth(Math.min(u, 1 - u), 0.03, 0.12);
          }
          if (done) hat.z += 0.06 * Math.abs(ring(caught, 15, 9));
        }

        // eyes
        const closed = checking && sooty && t > dims + 0.95 + 0.1 * i && t < ok - 0.02;
        const peeks = (k: number) => phase === "done" && t > went + HOLD + SAFE.peek[k]!;
        const sleepy = i === cougher && banged && sinceBang > 1.2 && t < lands - 0.25 ? 0.22 : 0;
        const lid = still ? 0 : Math.max(sleepy, 1.3 * hop((t - chick.blink) / 0.15) ** 0.7);

        // the fluff follows a moment later
        const px = x + (still ? 0 : fear * 0.0075 * Math.sin(t * 151 + i * 2.1) - (banged && sinceBang < 0.6 ? 0.25 * Math.exp(-6 * sinceBang) : 0));
        const s = chick.sway;
        const moved = [px - chick.was[0], z - chick.was[1], turn - chick.was[2]];
        const [c, n, d] = [Math.cos(24 * gap), Math.sin(24 * gap), Math.exp(-9 * gap)];
        const jumped = Math.abs(moved[1]!) > 0.5;
        moved.forEach((by, k) => {
          const [a, b] = [s[k * 2]!, s[k * 2 + 1]!];
          s[k * 2] = (a * c - b * n) * d - (jumped ? 0 : by);
          s[k * 2 + 1] = (a * n + b * c) * d;
        });
        chick.was = [px, z, turn];
        const far = Math.hypot(s[0]!, s[2]!);
        const trails = far > 1e-5 ? (0.085 * Math.tanh((far * 0.62) / 0.085)) / far : 0;

        return {
          who,
          x: px,
          z: BOX.height + z,
          turn,
          tilt,
          nod,
          soot,
          lid,
          shut: [closed && !(i === Math.min(last, 2) && peeks(1)) ? 1 : 0, closed && !(i === 0 && peeks(0)) ? 1 : 0],
          joy,
          wide: clamp(0.45 * fear + (banged && sinceBang < 1.65 ? 0.4 : 0) + (sinceLanding > -0.2 && sinceLanding < 0.4 ? 0.5 : 0)),
          fear,
          mouth: still ? 0 : clamp((joy ? 0.9 : 0) + (sinceLanding > -0.15 && sinceLanding < 0.35 ? 0.8 : 0) + (coughing > -0.28 && coughing < 0.25 ? 1 : 0)),
          look: chick.look,
          wings: still ? 0 : down && rise < 0.16 ? -1 + smooth(rise, 0, 0.16) : u > -0.12 && u < 0.95 ? smooth(u, -0.12, 0.05) * (1 - smooth(u, 0.72, 0.95)) : 0,
          hat,
          puff: done && shake > 0 && !still ? 1 + 0.32 * Math.exp(-6 * shake) * Math.cos(17 * shake) : 1,
          ember: banged && !still ? Math.exp(-Math.max(0, rise) * 2.4) * (1 - smooth(rise, 0.7, 1.2)) : 0,
          trail: still ? [0, 0, 0] : [s[0]! * trails, 0, s[2]! * trails],
          twist: still ? 0 : 0.3 * Math.tanh((s[4]! * 0.75) / 0.3),
        };
      });

      /* ---- the bomb and its fuse ----------------------------------------- */
      const fizzled = t - (went + HOLD);
      const swells = 1 + 0.085 * holding * holding + (phase === "done" && fizzled > 0 && !still ? 0.085 * Math.exp(-7 * fizzled) * Math.cos(20 * fizzled) : 0);
      const squash = landed && !still ? -0.17 * Math.exp(-8 * sinceLanding) * Math.cos(21 * sinceLanding) : 0;
      const falling = banged && t < lands ? fallen(t) : 0;
      const size: Vec3 = [swells * (1 - squash * 0.55), swells * (1 - squash * 0.55), swells * (1 + squash)];
      const gone = banged && t < lands - 0.42;
      let tip = fuse.tip;
      if (phase === "done" || t >= went) tip = path.length + 1;
      if (banged && t < lit) {
        tip = gone ? path.length + 1 : mix(path.length - 0.55, shorter, easeOut((sinceLanding - NEW.out) / (NEW.laid - NEW.out)));
      } else if (t < lit && again < NOT_YET) tip = mix(path.length - 0.05, 0.1, smooth(t, again, again + NEW.laid) ** 0.8);
      const marked = phase === "done" ? 1 - smooth(t, ok, ok + 0.35) : t < lit && again < NOT_YET ? 0 : 1;

      const talk = banged ? smooth(t, boom + 1.05, boom + 2.25) * (1 - smooth(t, lands - 0.35, lands)) : 0;
      const quake = banged ? 0.2 * Math.exp(-4.2 * sinceBang) : 0;
      const thud = landed ? 0.055 * Math.exp(-9 * sinceLanding) : 0;
      const burning = fuse.burning && t < went;

      return {
        t,
        boxes: sceneBoxes,
        chicks: sceneChicks,
        bomb: {
          shown: !gone || sinceBang < 0.02,
          p: [BOMB.p[0] + 0.012 * holding * Math.sin(t * 173), BOMB.p[1], BOMB.p[2] + falling + (size[2] - 1) * BOMB.r],
          size,
        },
        fuse: { tip, lit: burning, lift: falling + (landed ? (size[2] - 1) * BOMB.r : 0), mark: sooty ? path.length + 1 : tip > path.length ? path.length + 1 : tip, marked },
        spark: burning ? 1 + (still ? 0 : 1.2 * fade(t - lit, 9)) : 0,
        blast: banged && !still ? Math.exp(-7 * sinceBang) : 0,
        flash: banged && !still ? (sinceBang < 0.035 ? 1 : Math.exp(-24 * (sinceBang - 0.035))) : 0,
        dusk,
        scorch: sooty && banged ? 1 - (phase === "done" ? smooth(t, ok, ok + 0.35) : 0) : 0,
        camera: still
          ? { x: 0, z: 0, zoom: 1 }
          : {
              x: 0.06 * push - 0.12 * talk + quake * Math.sin(t * 71),
              z: 0.05 * push + quake * Math.sin(t * 93 + 1) + (landed ? thud * Math.sin(sinceLanding * 60) : 0),
              zoom: 1 + 0.055 * push + 0.03 * talk - (banged ? 0.08 * Math.exp(-3.4 * sinceBang) : 0),
            },
        puffs: still ? [] : smoke(dusk),
        streaks: still ? [] : streaks(),
        bits: still ? [] : bits(),
      };
    },
  };

  /* ---- smoke: every puff only knows how old it is ------------------------ */
  function smoke(dusk: number): Puff[] {
    const out: Puff[] = [];
    const [bx, by] = BOMB.p;
    const puff = (p: Vec3, r: number, shade: number, thick: number, seed: number, heat = 0) => {
      if (thick > 0.012 && r > 0.01) out.push({ p, r, shade, thick, seed, heat });
    };
    const a = t - boom;
    if (a > 0 && a < 1.8) {
      const reach = 1 + 0.12 * (count - 4);
      for (let i = 0; i < 46; i++) {
        const [u, v, w] = [chance(i + 0.3), chance(i + 7.7), chance(i + 19.1)];
        const over = i < 30; // over the squad, or just round the bomb
        const way = over ? Math.PI * (0.62 + 0.5 * u) : TAU * u;
        const far = over ? (1.2 + 6.2 * v) * reach : 0.5 + 3.4 * v;
        const e = 1 - Math.exp(-a * (5.2 + 3 * w));
        const old = a / (0.55 + 0.75 * w + (over ? 0 : 0.12));
        if (old >= 1) continue;
        puff(
          [bx + Math.cos(way) * far * e * 0.98, by - 0.9, 0.9 + Math.abs(Math.sin(way)) * far * e * 0.75 + 0.5 * a * w - (over ? 0.35 * u : 0)],
          (0.55 + 1.25 * w) * (0.45 + 0.95 * e),
          mix(0.05, 0.46, smooth(a, 0.05, 0.55)) * (0.8 + 0.4 * w),
          1.35 * (1 - old) ** 1.1 * Math.min(1, a / 0.02),
          i,
          3.1 * Math.exp(-a * (5.4 + 4.5 * w)),
        );
      }
    }
    // what's left keeps smoking until the next bomb lands on it
    if (a > 0.2 && t < lands + 0.55)
      for (let i = 0; i < 34; i++) {
        const age = a - 0.25 - i * 0.098;
        if (age <= 0 || age >= 1.5) continue;
        const old = age / 1.5;
        puff(
          [bx + 0.1 * Math.sin(i * 2.4 + age * 2) + 0.12 * old, by - 0.2, 0.18 + 2.35 * old ** 0.8],
          0.3 + 0.46 * old,
          0.52,
          (1 - old) ** 1.2 * Math.min(1, age / 0.15) * (1 - smooth(t, lands - 0.25, lands + 0.25)),
          60 + i,
        );
      }
    // and so does the one who sat closest
    if (a > 1.2 && t < lands + 0.8)
      for (let i = 0; i < 14; i++) {
        const born = BANG.last + 0.1 + i * 0.16;
        const old = (a - born) / 0.95;
        if (old <= 0 || old >= 1 || boom + born > lands - 0.25) continue;
        puff([xs[last]! + 0.22 + 0.26 * old + 0.05 * Math.sin(i * 2 + old * 5), 0.3, BOX.height + 0.86 + 0.72 * old], 0.085 + 0.17 * old, 0.6, 0.95 * (1 - old) * Math.min(1, old * 9), 120 + i);
      }
    const hack = t - cough;
    if (hack > 0 && hack < 1.6)
      for (let i = 0; i < 13; i++) {
        const old = (hack - i * 0.014) / (0.8 + 0.35 * chance(i));
        if (old <= 0 || old >= 1) continue;
        const e = 1 - Math.exp(-old * 4);
        puff([xs[cougher]! + 0.05 + (0.42 + 0.62 * chance(i + 3)) * e, -0.65 - 0.3 * e, BOX.height + 0.17 + 0.2 * chance(i + 9) * e + 0.34 * old], 0.06 + 0.23 * e, 0.24, 1.15 * (1 - old) * Math.min(1, old * 14), 150 + i);
      }
    const thud = t - lands;
    if (thud > 0 && thud < 0.75)
      for (let i = 0; i < 40; i++) {
        const way = TAU * chance(i + 31.7);
        const w = chance(i + 5.3);
        const e = 1 - Math.exp(-thud * (6 + 5 * w));
        const old = thud / (0.4 + 0.32 * chance(i + 2.9));
        if (old >= 1) continue;
        puff(
          [bx + Math.cos(way) * (0.42 + (0.45 + 0.75 * w) * e), by + Math.sin(way) * (0.36 + (0.25 + 0.45 * w) * e) - 0.3, 0.1 + (0.1 + 0.34 * chance(i + 8.1)) * e],
          0.13 + (0.16 + 0.16 * w) * e, 0.455, 0.5 * (1 - old) ** 1.4 * Math.min(1, thud / 0.025), 700 + i,
        );
      }
    // soot, jumping off a box when its digit lands
    if (sooty)
      boxes.forEach((box, c) => {
        const age = t - box.wiped;
        if (whoIs(c) < 2 || age <= 0 || age > 0.6) return;
        for (let i = 0; i < 34; i++) {
          const way = TAU * chance(i * 1.7 + c * 9);
          const w = chance(i + c * 23);
          const old = age / (0.26 + 0.3 * chance(i * 3 + c));
          if (old >= 1) continue;
          const e = 1 - Math.exp(-age * (8 + 6 * w));
          puff([xs[c]! + Math.cos(way) * (0.46 + (0.28 + 0.46 * w) * e), -0.34, 0.66 + Math.sin(way) * (0.46 + (0.22 + 0.4 * w) * e) - 0.6 * age * age], 0.11 + (0.14 + 0.14 * w) * e, 0.2, 0.3 * (1 - old) ** 1.4 * Math.min(1, age / 0.03), 770 + c * 40 + i);
        }
      });
    if (phase === "done") {
      // the last breath of the fuse
      const out_ = t - (went + HOLD);
      if (out_ > 0 && out_ < 1)
        for (let i = 0; i < 8; i++) {
          const old = (out_ - i * 0.03) / (0.6 + 0.2 * chance(i + 4));
          if (old <= 0 || old >= 1) continue;
          const e = 1 - Math.exp(-old * 3);
          puff([NECK[0] - 0.22 * e - 0.12 * chance(i), NECK[1] - 0.1, NECK[2] - 0.05 + 0.85 * e], 0.08 + 0.21 * e, 0.62 + 1.9 * dusk, 1.15 * (1 - old) * Math.min(1, old * 12), 190 + i);
        }
      // and all of the soot at once
      if (sooty)
        for (const c of spots) {
          const age = t - shakes(c);
          if (age <= 0 || age > 0.85) continue;
          for (let i = 0; i < 30; i++) {
            const way = Math.PI * (-0.22 + 1.44 * chance(i + c * 37));
            const old = age / (0.38 + 0.44 * chance(i * 3 + c));
            if (old >= 1) continue;
            const e = 1 - Math.exp(-age * 10);
            const d = 0.6 + 0.7 * chance(i * 5 + c);
            puff([xs[c]! + Math.cos(way) * (0.4 + 0.72 * e * d), i % 5 ? CHICK.y + 0.42 : CHICK.y - 0.72, BOX.height + 0.28 + Math.sin(way) * (0.36 + 0.66 * e * d) - 0.3 * age * age], 0.1 + 0.24 * e, 0.092, 0.44 * (1 - old) ** 1.5 * Math.min(1, age / 0.03), 320 + c * 30 + i);
          }
        }
    }
    return out;
  }

  function streaks(): Streak[] {
    return thrown.flatMap((s) => {
      const age = s.age / s.life;
      if (age >= 1) return [];
      const at = (u: number): [number, number] => {
        const e = ((1 - Math.exp(-3.2 * u)) / 0.96) * s.life;
        const fallen = u * s.life;
        return [Math.cos(s.way) * s.speed * e, Math.sin(s.way) * s.speed * e + 0.25 * fallen - 3.2 * fallen * fallen];
      };
      return [{ p: s.p, from: at(Math.max(0, age - s.tail)), to: at(age), heat: (1 - age) ** 0.8, thick: s.thick }];
    });
  }

  function bits() {
    const a = t - boom;
    if (!(a > 0 && a < 0.9)) return [];
    return Array.from({ length: 14 }, (_, i) => {
      const way = Math.PI * (0.12 + 0.8 * chance(i + 2.2));
      const v = 6 + 7 * chance(i + 5.1);
      const p: Vec3 = [BOMB.p[0] + Math.cos(way) * v * a, -0.6 - 4.2 * chance(i) * a, 1 + Math.sin(way) * v * a - 9 * a * a];
      // gone before they reach the edge of the picture
      return { p, r: (0.05 + 0.08 * chance(i + 8)) * clamp((5 - p[0]) / 0.5) };
    });
  }
}
