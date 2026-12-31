/**
 * Owl toggle - what he does.
 *
 * Asleep all day with his mask on. Switch to dark and he rolls across, takes
 * the daylight with him, and wakes up. From then on he can't stop looking at
 * your mouse, and if you go round him his head goes with it until the spring
 * lets go. Switch back and he'd like a word with you first. Nothing here
 * draws anything: owl.ts asks for a pose every frame.
 *
 * MIT licensed. Made by Rohan Gotwal - https://x.com/rohangotwal
 */
export type Vec3 = [number, number, number];
export type Pair = [number, number];

export const TAU = Math.PI * 2;
export const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const mix = (a: number, b: number, k: number) => a + (b - a) * k;
/** 0 before a, 1 after b, eased between. */
export const smooth = (x: number, a = 0, b = 1) => {
  const k = clamp((x - a) / (b - a));
  return k * k * (3 - 2 * k);
};
const between = (a: number, b: number) => a + (b - a) * Math.random();
/** Up and down again between a and b, 0 everywhere else. */
const hump = (x: number, a: number, b: number) => (x <= a || x >= b ? 0 : Math.sin((Math.PI * (x - a)) / (b - a)) ** 2);

/** The switch, in his units: a pill let into the page. x is right, y is into the page, z is up. */
export const PILL = { half: 1.34, radius: 1.2, depth: 0.46, lip: 0.075 };
/** How tall the switch is, and how wide for a height of 1. */
export const TALL = 2 * (PILL.radius + PILL.lip);
export const ASPECT = (2 * (PILL.half + PILL.radius + PILL.lip)) / TALL;
/** How high up the page his head is. */
const HEAD = -0.05;

/** Everything there is to hear. */
export type Cue =
  | "off" | "roll" | "arrive" | "up" | "open" | "blink" | "notice"
  | "tick" | "loose" | "land"
  | "on" | "stare" | "tap" | "hmph" | "down" | "snore" | "whistle";

export interface Feather {
  /** 0, 1 or 2: he has three to lose. */
  which: number;
  at: Vec3;
  /** Which way it's turned: round the axis you look along, tipped, and rolled. */
  turn: Vec3;
  size: number;
}

export interface Pose {
  x: number;
  z: number;
  /** The whole ball, as it rolls along. */
  spin: number;
  /** Only the head, as he looks round. */
  roll: number;
  /** Where the head leans: right and up. */
  tilt: Pair;
  /** 1 when he's full of himself, or of air. */
  puff: number;
  cheek: number;
  /** Taller and thinner above 0, flatter below. */
  stretch: number;
  /** 0 over his eyes, 1 up on his forehead. */
  mask: number;
  /** The eyelids: from above, from below, and how cross they hang. */
  lid: number;
  low: number;
  slant: number;
  pupil: number;
  look: Vec3;
  /** Eyes that go round by themselves: how far, and where they are. */
  dizzy: Pair;
  glow: number;
  /** The light from his eyes, and where on the page it lands. */
  beam: number;
  aim: Pair;
  /** How far open his beak is. */
  hoot: number;
  ears: Pair;
  wings: Pair;
  /** The tuft on his head, dragging behind. */
  trail: number;
  splay: number;
  tap: number;
  /** 1 by day, 0 at night. */
  day: number;
  /** The moment the light comes on. */
  flash: number;
  feathers: Feather[];
}

export interface ActingOptions {
  dark: boolean;
  /** For prefers-reduced-motion: only how things end up. */
  still: boolean;
  /** `amount` is how hard, how long or how far, depending on what it is. */
  onCue: (cue: Cue, amount: number, where: number) => void;
}

/** A number on a spring. Less than 1 for `calm` and it wobbles when it gets there. */
class Spring {
  speed = 0;
  constructor(public at = 0) {}
  step(to: number, stiff: number, calm: number, dt: number) {
    this.speed += (stiff * stiff * (to - this.at) - 2 * calm * stiff * this.speed) * dt;
    this.at += this.speed * dt;
  }
}

/** The way across: gets going from whatever speed he has now, and stops at the end. */
interface Trip {
  from: number;
  to: number;
  speed: number;
  time: number;
  gone: number;
  heard: boolean;
}

/** Two and a half turns, and that's it. */
const MOST = 15;
/** A tooth of the ratchet in his neck. */
const TOOTH = TAU / 13;
/** When he does what, after the light came on: eyelids, his foot twice, and the mask. */
const CAUGHT = { lids: 0.42, taps: [0.66, 0.94], drop: 1.28 } as const;
const BREATH = { every: 3.9, long: 1.55 };

export function createActing(options: ActingOptions) {
  const { still, onCue } = options;
  let dark = options.dark;
  const side = () => (dark ? PILL.half : -PILL.half);

  let clock = 0;
  // where he is
  let at = side();
  let pace = 0;
  let trip: Trip | null = null;
  let leaveIn = -1;
  let since = 9; // the last click
  let arrived = 9;
  // what he's up to
  let awake = dark;
  let open = dark;
  let sinceWake = 9;
  let sinceOpen = 9;
  let caught = -1; // since the light came on, or below 0
  let day = dark ? 0 : 1;
  let flash = 0;
  // your mouse
  let pointer: Pair | null = null;
  let idle = 9;
  let noticed = false;
  let near = 0;
  let pressed = false;
  let edges = { left: -4, right: 4, top: 3, bottom: -3 };
  // his neck
  let turned = 0;
  let lastAngle: number | null = null;
  let teeth = 0;
  let loose: { from: number; time: number; gone: number; power: number } | null = null;
  let landed = 9;
  let dizzyFor = 0;
  let feathers: { which: number; seed: number; age: number; from: Pair; to: number; drop: number; size: number }[] = [];
  // looking round by himself
  let wander: Pair | null = null;
  let wanderFor = 0.8;
  let blinkIn = 2;
  let blink = 9;
  // breathing
  let breath = 0;
  let snores = 3;
  let hoots: { age: number; long: number; loud: number }[] = [];
  let twitch: Pair = [9, 9];

  const roll = new Spring();
  const eyes = [new Spring(side() - 0.9), new Spring(0.9)] as const;
  const lean = [new Spring(), new Spring()] as const;
  const mask = new Spring(dark ? 1 : 0);
  const lid = new Spring(0);
  const pupil = new Spring(0.62);
  const fluff = new Spring();
  const bounce = new Spring();
  const jolt = new Spring();
  const squeeze = new Spring();
  const daze = new Spring();
  const beam = new Spring(0);
  const front = new Spring(dark && still ? 1 : 0); // 1 when he looks at you and not at the page
  const ears = [new Spring(), new Spring()] as const;

  const cue = (name: Cue, amount = 1) => onCue(name, amount, at / PILL.half);
  const hoot = (after: number, long: number, loud: number) => hoots.push({ age: -after, long, loud });

  function leave() {
    const far = Math.abs(side() - at) / (2 * PILL.half);
    if (far < 0.004 && Math.abs(pace) < 0.1) return;
    // halfway back takes less time, but never no time
    trip = { from: at, to: side(), speed: pace, time: mix(0.45, 0.98, Math.sqrt(far)), gone: 0, heard: false };
    cue("roll", trip.time);
  }

  function set(to: boolean) {
    if (to === dark) return;
    dark = to;
    since = 0;
    if (still) {
      at = side();
      awake = open = dark;
      day = dark ? 0 : 1;
      mask.at = front.at = dark ? 1 : 0;
      return;
    }
    snores = 3;
    if (dark) {
      cue("off");
      if (caught >= 0) caught = -1; // oh, dark again
      else leaveIn = 0.06;
    } else {
      cue("on", awake ? 1 : 0);
      flash = 1;
      if (awake) {
        caught = 0;
        fluff.speed = 0;
        bounce.speed += 1.9;
        hoots = [];
        hoot(0.04, 0.44, 1);
        settle();
      } else leaveIn = 0.04; // he never woke up
    }
  }

  /** His neck, back to normal, whatever it was doing. */
  function settle() {
    turned = 0;
    lastAngle = null;
    dizzyFor = 0;
    if (loose) {
      roll.at = loosened(loose);
      loose = null;
    }
    // the short way round
    roll.at -= Math.round(roll.at / TAU) * TAU;
    roll.speed = clamp(roll.speed, -9, 9);
    teeth = 0;
  }

  /** The spring in his neck, all at once: gets faster and overshoots. */
  function loosened({ from, time, gone, power }: NonNullable<typeof loose>) {
    const u = clamp(gone / time);
    return from * (2 * u ** 3 - 3 * u ** 2 + 1) - Math.sign(from) * 13 * Math.sqrt(power) * time * (u ** 3 - u ** 2);
  }

  function letGo() {
    const power = clamp(Math.abs(roll.at) / MOST);
    loose = { from: roll.at, time: 0.3 + 0.34 * power, gone: 0, power };
    turned = 0;
    lastAngle = null;
    teeth = 0;
    cue("loose", power);
    if (power < 0.36) return;
    const many = power > 0.62 ? 3 : 1;
    feathers = [];
    for (let i = 0; i < many; i++) {
      const way = [1.7, -2.6, 2.4][i]! * (roll.at < 0 ? 1 : -1);
      feathers.push({ which: i, seed: between(0, TAU), age: -0.06 - 0.13 * i, from: [at, 1.1], to: at + way * between(0.8, 1.1), drop: between(0.4, 0.5), size: [1, 0.86, 0.78][i]! });
    }
  }

  function step(seconds: number) {
    if (still) return;
    const steps = Math.max(1, Math.ceil(seconds * 120));
    for (let i = 0; i < steps; i++) tick(seconds / steps);
  }

  function tick(dt: number) {
    clock += dt;
    since += dt;
    idle += dt;
    landed += dt;
    sinceWake += dt;
    sinceOpen += dt;

    /* ---- where he is ---- */
    if (leaveIn >= 0 && (leaveIn -= dt) < 0) leave();
    if (trip) {
      trip.gone += dt;
      const { from, to, speed, time, gone } = trip;
      const u = clamp(gone / time);
      const before = at;
      const go = u * u * u * (u * (u * 6 - 15) + 10);
      at = from + (to - from) * go + speed * time * (u - 6 * u ** 3 + 8 * u ** 4 - 3 * u ** 5);
      pace = (at - before) / dt;
      if (!trip.heard && time - gone < 0.12) {
        trip.heard = true;
        jolt.speed += Math.sign(to - from) * 15;
        cue("arrive", clamp(Math.abs(to - from) / 2));
      }
      if (u >= 1) {
        trip = null;
        pace = 0;
        arrived = 0;
        if (!dark) breath = BREATH.every - 0.35;
      }
    } else arrived += dt;
    jolt.step(0, 15, 0.28, dt);
    const here = (at + PILL.half) / (2 * PILL.half); // 0 on the left, 1 on the right

    /* ---- he takes the light with him, and somebody turns it on again ---- */
    if (dark) day = Math.max(day - dt / 0.34, Math.min(day, 1 - smooth(here, 0.03, 0.97)));
    else day = Math.min(1, day + dt / 0.13);
    flash = Math.max(0, flash - dt * 7 * flash - dt * 0.05);

    /* ---- waking up ---- */
    if (dark && !awake && !trip && leaveIn < 0 && here > 0.98 && arrived > 0.2) {
      awake = true;
      noticed = false;
      sinceWake = 0;
      lid.at = 1;
      cue("up");
    }
    if (awake && !open && sinceWake > 0.15) {
      open = true;
      sinceOpen = 0;
      pupil.at = 0.28;
      bounce.speed += 2.9;
      blinkIn = 0.32;
      wanderFor = 0.8;
      wander = null;
      cue("open");
      hoot(0.04, 0.34, 0.75);
    }

    /* ---- who turned the light on ---- */
    if (caught >= 0) {
      const before = caught;
      caught += dt;
      const passed = (time: number) => before < time && caught >= time;
      if (passed(CAUGHT.lids)) cue("stare");
      for (const tap of CAUGHT.taps) if (passed(tap + 0.12)) cue("tap");
      if (passed(CAUGHT.drop - 0.14)) cue("hmph");
      if (passed(CAUGHT.drop)) {
        awake = open = false;
        caught = -1;
        leaveIn = 0.16;
        cue("down");
      }
    }
    const watching = awake && open && caught < 0;

    /* ---- your mouse ---- */
    let aim: Pair;
    const mine = pointer && idle < 6 ? pointer : null;
    if (mine) {
      aim = mine;
      wander = null;
      wanderFor = 0.5;
      if (watching && !noticed) {
        noticed = true;
        cue("notice");
      }
    } else {
      // nobody there: he looks round by himself, and at you
      if (watching && (wanderFor -= dt) < 0) {
        wanderFor = between(1.5, 3);
        if (wander && Math.random() < 0.4) wander = null;
        else {
          const angle = between(-0.35, 1.2) * Math.PI;
          wander = [at + Math.cos(angle) * between(2.3, 3.6), HEAD + Math.sin(angle) * between(1.8, 2.6)];
        }
        if (Math.random() < 0.5) blinkIn = Math.min(blinkIn, 0.05);
      }
      aim = wander ?? [at - 0.6, 0.4];
    }
    const [across, up] = [aim[0] - at, aim[1] - HEAD];
    const far = Math.hypot(across, up);
    const quick = mine ? 27 : 7;
    front.step(watching && (mine || wander) ? 0 : 1, 14, 1, dt);
    eyes[0].step(aim[0], quick, 1, dt);
    eyes[1].step(aim[1], quick, 1, dt);

    /* ---- his neck: it follows you round, and further, until it won't ---- */
    const wound = smooth(Math.abs(roll.at), 8.5, 14.5);
    if (loose) {
      loose.gone += dt;
      const before = roll.at;
      roll.at = loosened(loose);
      roll.speed = (roll.at - before) / dt;
      if (loose.gone >= loose.time) {
        const { power, from } = loose;
        roll.at = 0;
        roll.speed = -Math.sign(from) * 13 * Math.sqrt(power);
        loose = null;
        landed = 0;
        bounce.speed += 1.6 * power;
        dizzyFor = power > 0.5 ? 0.35 + 0.85 * power : 0;
        cue("land", power);
        if (dizzyFor) hoot(0.2, 0.52, 0.45);
      }
    } else if (watching && landed > dizzyFor + 0.15) {
      const angle = Math.atan2(up, across);
      if (mine && lastAngle !== null) {
        let by = angle - lastAngle;
        by -= Math.round(by / TAU) * TAU;
        turned += by * smooth(far, 0.35, 1.05); // right on top of him it would only be noise
      }
      lastAngle = mine ? angle : null;
      if (idle > 0.8 || !mine) turned *= Math.exp(-dt * 2.2);
      const much = Math.abs(turned);
      const k = smooth(much, 1.6, 5);
      roll.step(turned * mix(0.16, 1, k), mix(21, 14, wound), 1, dt);
      const now = Math.floor(Math.abs(roll.at) / TOOTH);
      if (now > teeth && now > 3) cue("tick", Math.abs(roll.at) / MOST);
      teeth = now;
      if (Math.abs(roll.at) > MOST || (idle > 0.8 && Math.abs(roll.at) > 2.6)) letGo();
    } else roll.step(0, 9.5, 0.3, dt);
    dizzyFor = landed > dizzyFor + 1 ? 0 : dizzyFor;
    const spinning = dizzyFor > 0 && landed < dizzyFor;
    daze.step(spinning || (loose && loose.power > 0.5 && loose.gone > 0.3) ? 1 : 0, spinning ? 14 : 11, 1, dt);

    const lift = watching ? 0.31 * Math.min(1, far / 1.3) * (1 - daze.at) * (1 - front.at) : 0;
    lean[0].step((lift * across) / (far || 1), 13, 0.75, dt);
    lean[1].step((lift * 0.72 * up) / (far || 1), 13, 0.75, dt);
    const reach = smooth(far, 0.85, 1.6);
    beam.step(watching ? (1 - front.at) * reach * (1 - 0.45 * daze.at) * (mine ? 1 : 0.75) : 0, watching ? 14 : 40, 1, dt);

    /* ---- his face ---- */
    if (watching && (blinkIn -= dt) < 0) {
      blink = 0;
      if (sinceOpen < 0.6) cue("blink");
      blinkIn = Math.random() < 0.22 || (sinceOpen < 0.45 && sinceOpen > 0) ? 0.2 : between(1.9, 4.6);
    }
    blink += dt;
    mask.step(awake ? 1 : 0, awake ? 27 : 34, awake ? 0.5 : 0.85, dt);
    const cross = caught >= CAUGHT.lids;
    const closing = caught >= CAUGHT.drop - 0.14;
    lid.step(!open || closing ? 1 : cross ? 0.5 : 0.26 * daze.at, closing ? 34 : cross ? 15 : 38, open && !closing ? 0.68 : 1, dt);
    const tight = smooth(Math.abs(roll.at), 12, 14.6);
    pupil.step(caught >= 0 ? (cross ? 0.14 : 0.05) : 0.6 + (noticed ? 0.05 : 0) - 0.26 * tight, caught >= 0 && !cross ? 42 : 8, 1, dt);
    fluff.step(caught >= 0 && !closing ? 1 : 0, caught >= 0 && !closing ? 19 : 9, caught >= 0 && !closing ? 0.26 : 1, dt);
    bounce.step(0, 20, 0.22, dt);
    squeeze.step(pressed ? 1 : 0, 26, 0.6, dt);
    for (const h of hoots) h.age += dt;
    hoots = hoots.filter((h) => h.age < h.long);

    /* ---- asleep ---- */
    const sleeping = !awake && !trip && leaveIn < 0;
    if (sleeping || breath % BREATH.every < BREATH.long) {
      const before = breath;
      breath = (breath + dt) % BREATH.every;
      if (sleeping && snores > 0 && !dark) {
        if (breath < before) cue("snore");
        if (before < BREATH.long * 0.5 && breath >= BREATH.long * 0.5) {
          cue("whistle");
          snores--;
        }
      }
    }
    // an ear for whoever comes near, without waking up
    const close = pointer && idle < 1.5 ? Math.hypot(pointer[0] - at, pointer[1] - HEAD) < 1.7 : false;
    if (sleeping && close && (near -= dt) < 0) {
      twitch[pointer![0] > at ? 1 : 0] = 0;
      near = between(0.9, 1.7);
    }
    twitch = [twitch[0] + dt, twitch[1] + dt];
    const flying = loose ? smooth(loose.gone, 0, 0.12) * loose.power : 0;
    const rolling = clamp(Math.abs(pace) / 5);
    ears.forEach((ear, i) => {
      const flick = 0.55 * (hump(twitch[i]!, 0, 0.13) + 0.6 * hump(twitch[i]!, 0.17, 0.3));
      ear.step(0.3 * rolling + 0.75 * flying + daze.at * (i ? -0.1 : 0.32) + 0.5 * fluff.at + flick - (awake ? 0.1 : 0), 24, 0.42, dt);
    });

    for (const f of feathers) f.age += dt;
    feathers = feathers.filter((f) => f.age < 4);
  }

  function pose(): Pose {
    const breathing = (() => {
      const u = breath / BREATH.long;
      return u >= 1 || awake ? 0 : u < 0.48 ? smooth(u, 0, 0.48) : u < 0.55 ? 1 : 1 - smooth(u, 0.55, 1);
    })();
    const here = (at + PILL.half) / (2 * PILL.half);
    const wound = smooth(Math.abs(roll.at), 7.5, 14.5) * (loose ? 0 : 1);
    const tight = smooth(Math.abs(roll.at), 12.5, 14.6) * (loose ? 0 : 1);
    const wobble = 9.2 * landed;
    const daz = daze.at;
    const fly = loose ? hump(loose.gone / loose.time, 0, 1.4) * loose.power : 0;
    const blinking = hump(blink, 0, 0.17);
    const away = leaveIn >= 0 || since < 0.3 ? 0.1 * hump(since, 0, 0.3) * (caught < 0 && trip ? 1 : 0) : 0;
    const shut = clamp(Math.max(lid.at, blinking), -0.03, 1);
    const open1 = open ? 1 - clamp(shut * 1.15 - 0.1) : 0;
    const night = 1 - smooth(day, 0.04, 0.5);
    const full = clamp(fluff.at, -0.1, 1.4);
    const cross = caught >= CAUGHT.lids ? smooth(caught, CAUGHT.lids, CAUGHT.lids + 0.25) * (1 - smooth(shut, 0.52, 0.85)) : 0;
    const foot = CAUGHT.taps.reduce((v, t) => v + hump(caught, t, t + 0.18), 0);
    const look = front.at;
    const [ex, ez] = [eyes[0].at, eyes[1].at];
    const far = Math.hypot(ex - at, ez - HEAD) || 1;
    // the light lands beside him, and never off the edge
    let long = Math.max(far, 1.9);
    const [ux, uz] = [(ex - at) / far, (ez - HEAD) / far];
    if (ux > 0.01) long = Math.min(long, (edges.right - at) / ux);
    if (ux < -0.01) long = Math.min(long, (edges.left - at) / ux);
    if (uz > 0.01) long = Math.min(long, (edges.top - HEAD) / uz);
    if (uz < -0.01) long = Math.min(long, (edges.bottom - HEAD) / uz);
    long = Math.max(long, 0.6);
    const beak = hoots.reduce((v, h) => {
      const u = h.age / h.long;
      return u <= 0 ? v : Math.max(v, h.loud * smooth(u, 0, 0.18) * (1 - smooth(u, 0.62, 1)));
    }, awake ? 0 : 0.34 * hump(breath / BREATH.long, 0.5, 1.02));
    const speed = roll.speed + (pace / (2 * PILL.half)) * TAU;

    return {
      x: at - Math.sign(side()) * away + 0.055 * jolt.at + 0.05 * daz * Math.sin(wobble * 0.5 + 0.6),
      z: 0.02 + 0.05 * clamp(Math.abs(pace) / 4.8) + 0.012 * breathing,
      spin: TAU * here + 0.16 * jolt.at + 0.1 * wound * Math.sign(roll.at) * -1 + 0.012 * tight * Math.sin(clock * 85),
      roll: roll.at + 0.035 * tight * Math.sin(clock * 92),
      tilt: [lean[0].at + 0.17 * daz * Math.cos(wobble), lean[1].at + 0.1 * daz * Math.sin(wobble)],
      puff: 1 + 0.3 * full + 0.052 * breathing - 0.045 * wound,
      cheek: Math.max(0, full),
      stretch: 0.05 * breathing + bounce.at - 0.05 * wound + 0.05 * fly - 0.07 * squeeze.at,
      mask: mask.at,
      lid: shut > 0.5 ? mix(0.5, 0.86, (shut - 0.5) / 0.5) : shut,
      low: Math.max(0.22 * cross, 0.68 * smooth(shut, 0.45, 1)),
      slant: 0.46 * cross,
      pupil: pupil.at,
      look: [mix(ex, at, look), mix(-0.2 - 2.6 * (1 - smooth(far, 0.6, 1.9)), -9, look), mix(ez, 0.2, look)],
      dizzy: [0.3 * daz, wobble * 1.35],
      glow: open1 * night * (1 + 0.75 * Math.exp(-sinceOpen * 5)),
      beam: open1 * night * clamp(beam.at),
      aim: [at + ux * long + daz * Math.cos(wobble) * 0.5, HEAD + uz * long + daz * Math.sin(wobble) * 0.35],
      hoot: beak,
      ears: [ears[0].at - 0.1 * breathing, ears[1].at - 0.1 * breathing],
      wings: [
        Math.max(0, full) + daz * (0.55 + 0.35 * Math.sin(wobble)) * (1 - fly) - 0.12 * wound + 0.55 * fly,
        Math.max(0, full) + daz * (0.55 - 0.35 * Math.sin(wobble)) * (1 - fly) - 0.12 * wound + 0.55 * fly,
      ],
      trail: -1.5 * Math.tanh(speed / 7),
      splay: Math.max(0, full),
      tap: 0.8 * foot,
      day,
      flash,
      feathers: feathers.filter((f) => f.age > 0).map(({ which, age, seed, from, to, drop, size }) => {
        const out = 1 - Math.exp(-age * 3.2);
        const later = Math.max(age - 0.18, 0);
        const sway = Math.sin(age * 2.9 + seed) * smooth(age, 0.15, 0.7);
        return {
          which,
          at: [mix(from[0], to, out) + 0.34 * sway, -1.35 + 0.12 * age, from[1] + 1.05 * (1 - Math.exp(-age * 5)) - drop * later - 0.42 * later * later],
          turn: [seed + 0.75 * Math.cos(age * 2.9 + seed) + 5 * Math.exp(-age * 3.5), 0.35 * sway, 0.55 * Math.cos(age * 2.9 + seed)],
          size: size * smooth(age, 0, 0.09) * (1 - smooth(age, 2.6, 3.4)),
        };
      }),
    };
  }

  return {
    set,
    step,
    pose,
    press(down: boolean) {
      pressed = down;
    },
    /** Your mouse, in his units from the middle of the switch, or null when it's gone. */
    point(to: Pair | null) {
      if (to && pointer && Math.hypot(to[0] - pointer[0], to[1] - pointer[1]) < 0.004) return;
      if (to || pointer) idle = to ? 0 : Math.max(idle, 1);
      pointer = to;
    },
    /** How far the light may go. */
    within(box: typeof edges) {
      edges = box;
    },
    /** Whether anything moves but his breathing. */
    busy: () => trip !== null || leaveIn >= 0 || since < 1 || awake || feathers.length > 0 || pressed || arrived < 1.2 || twitch[0] < 1 || twitch[1] < 1,
  };
}
