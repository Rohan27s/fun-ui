/**
 * Owl toggle - what it sounds like.
 *
 * No sound files. A snore with a whistle in it, a clay ball in a groove, the
 * ratchet in his neck, a music box and three kinds of hoo, all worked out here
 * when the page has a moment. Everything goes through one small room and one
 * limiter, so he can be cross without anybody getting a fright.
 *
 * MIT licensed. Made by Rohan Gotwal - https://x.com/rohangotwal
 */
import { TAU, clamp, mix, type Cue } from "./acting";

export interface Sounds {
  /** Call it when someone comes near: getting the speakers ready takes a moment. */
  warm(): void;
  /** Call it from a click or a key press. Browsers stay silent until then. */
  wake(): void;
  /** What happened, how much of it, and where from -1 to 1. */
  cue(cue: Cue, amount: number, where: number): void;
  destroy(): void;
}

const RATE = 48000;
const { sin, exp, min, max, abs, sign, PI } = Math;

/* -------------------------------------------------------------------------- */
/*  Making a sound: a function of time, written down 48,000 times a second     */
/* -------------------------------------------------------------------------- */

type Wave = Float32Array<ArrayBuffer>;

function wave(seconds: number, at: (t: number, u: number) => number): Wave {
  const n = Math.floor(seconds * RATE);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = at(i / RATE, i / n) * min(1, (n - i) / (0.02 * RATE));
  return out;
}
/** A tone whose pitch can move: keeps count of how far round it is. */
function gliding(pitch: (t: number, u: number) => number) {
  let round = 0;
  return (t: number, u: number) => (round += (TAU * pitch(t, u)) / RATE);
}
/** Noise with only what's between two pitches left in it. */
function hiss(low: number, high: number) {
  const [a, b] = [1 - exp((-TAU * low) / RATE), 1 - exp((-TAU * min(high, 15000)) / RATE)];
  let [l1, l2, h1, h2] = [0, 0, 0, 0];
  return () => {
    const v = Math.random() * 2 - 1;
    l1 += a * (v - l1);
    l2 += a * (v - l1 - l2);
    h1 += b * (v - l1 - l2 - h1);
    h2 += b * (h1 - h2);
    return h2 * 2.2;
  };
}
/** Several tones struck at once, each dying in its own time: [how high, how loud, how long]. */
const struck = (pitch: number, parts: readonly (readonly [number, number, number])[]) => (t: number) => {
  let v = 0;
  for (const [times, loud, long] of parts) v += loud * sin(TAU * pitch * times * t + times) * exp(-t / long);
  return v;
};
/** Straight lines between points: [when, what]. */
const lines = (points: readonly (readonly [number, number])[]) => (u: number) => {
  const i = max(1, points.findIndex(([when]) => when >= u));
  const [[a, from], [b, to]] = [points[i - 1]!, points[i]!];
  return mix(from, to, clamp((u - a) / (b - a)));
};

/** An owl: round and breathy, low in the throat. */
function hoo(seconds: number, pitch: number, bend: readonly [number, number, number], { rasp = 0, wobble = 0 } = {}) {
  const line = lines([[0, bend[0]], [0.22, bend[1]], [0.7, bend[1]], [1, bend[2]]]);
  const turn = gliding((t, u) => pitch * line(u) * (1 + wobble * sin(TAU * 5.2 * t)));
  const breath = hiss(pitch * 0.8, pitch * 2.6);
  return wave(seconds, (t, u) => {
    const p = turn(t, u);
    const tone = (sin(p) + 0.3 * sin(2 * p + 0.4) + 0.1 * sin(3 * p + 1)) * (1 + rasp * sin(TAU * 58 * t));
    return Math.tanh((tone + 0.45 * breath()) * (1 + rasp)) * min(1, t / 0.045) ** 1.3 * min(1, (1 - u) / 0.35) ** 1.2 * 0.34;
  });
}

/** Everything there is to play, at the pitch written next to it. Faster or slower makes the other notes. */
const RECIPES = {
  click: () => {
    const snap = hiss(1800, 15000);
    const one = (t: number) => (t < 0 ? 0 : sin(TAU * 2100 * t) * exp(-t / 0.0035) + 0.7 * sin(TAU * 950 * t) * exp(-t / 0.006) + 0.5 * snap() * exp(-t / 0.0016));
    return wave(0.17, (t) => (one(t) + 0.5 * one(t - 0.072)) * 0.5);
  },
  tap: () => {
    const edge = hiss(900, 6500);
    return wave(0.08, (t) => 0.8 * sin(TAU * 1150 * t) * exp(-t / 0.0035) + 0.7 * sin(TAU * 310 * t) * exp(-t / 0.012) + 0.9 * edge() * exp(-t / 0.003));
  },
  // a tooth of the ratchet, at 520
  tick: () => {
    const edge = hiss(1500, 8000);
    return wave(0.055, (t) => sin(TAU * 520 * t) * exp(-t / 0.007) + 0.5 * sin(TAU * 1368 * t) * exp(-t / 0.004) + 0.9 * edge() * exp(-t / 0.0022));
  },
  // a music box, A4
  box: () => {
    const tine = struck(440, [[1, 1, 0.42], [2.01, 0.3, 0.16], [5.95, 0.16, 0.035]]);
    return wave(1.5, (t) => tine(t) * min(1, t / 0.0015) * 0.34);
  },
  // a plucked string, D3
  pluck: () => {
    const finger = hiss(250, 2600);
    const string = struck(146.83, Array.from({ length: 11 }, (_, i) => [(i + 1) * Math.sqrt(1 + 0.0002 * (i + 1) ** 2), (i + 1) ** -1.25, 1 / (5.5 + 2.2 * (i + 1))] as const));
    return wave(0.8, (t) => (string(t) + 0.6 * finger() * exp(-t / 0.006) + 0.35 * sin(PI * 146.83 * t) * exp(-t * 16)) * min(1, t / 0.0025) * 0.36);
  },
  // a wooden bar, A5
  bar: () => {
    const wood = struck(880, [[1, 1, 0.16], [3.93, 0.28, 0.035], [9.2, 0.1, 0.01]]);
    return wave(0.7, (t) => wood(t) * min(1, t / 0.0015) * 0.5);
  },
  // D6
  glass: () => {
    const rim = struck(1174.66, [[1, 1, 0.55], [2.756, 0.22, 0.2], [5.4, 0.08, 0.06]]);
    return wave(1.6, (t) => rim(t) * min(1, t / 0.003) * 0.36);
  },
  // D major, warm, going away slowly
  chord: () => {
    const notes = [293.66, 369.99, 440, 587.33].map((f, i) => struck(f, [[1, 1, 0.7], [2.002, 0.42, 0.42], [3.01, 0.2 / (1 + i), 0.25]]));
    return wave(1.4, (t) => notes.reduce((v, note) => v + note(t), 0) * min(1, t / 0.004) * 0.085);
  },
  pop: () => {
    const turn = gliding((t) => 520 * (1 + 1.1 * exp(-t * 45)));
    return wave(0.11, (t, u) => sin(turn(t, u)) * exp(-t / 0.026) * min(1, t / 0.001));
  },
  thud: () => {
    const turn = gliding((t) => 96 * (1 + 1.3 * exp(-t * 34)));
    const dirt = hiss(40, 420);
    return wave(0.45, (t, u) => sin(turn(t, u)) * exp(-t / 0.11) + 0.9 * dirt() * exp(-t / 0.03));
  },
  pomf: () => {
    const fluff = hiss(120, 900);
    const turn = gliding((t) => 80 * (1 + 1.2 * exp(-t * 30)));
    return wave(0.28, (t, u) => (fluff() * exp(-t / 0.05) * 2.4 + sin(turn(t, u)) * exp(-t / 0.07) * 0.7) * min(1, t / 0.006));
  },
  // his foot, and the end of the switch
  tonk: () => {
    const clay = struck(410, [[1, 0.8, 0.11], [1.012, 0.4, 0.1], [2.32, 0.42, 0.055], [3.71, 0.2, 0.03]]);
    return wave(0.4, (t) => (clay(t) + 0.6 * sin(TAU * 190 * t) * exp(-t / 0.018)) * min(1, t / 0.0008) * 0.36);
  },
  // a clay ball in a wide groove, for a second: three soft bumps in it
  rolling: () => {
    const [low, high] = [hiss(70, 420), hiss(500, 1500)];
    return wave(1, (t, u) => {
      const go = u * u * u * (u * (u * 6 - 15) + 10);
      const bump = [0.36, 0.5, 0.64].reduce((v, at) => v + (t < at ? 0 : sin(TAU * 135 * (t - at)) * exp(-(t - at) / 0.05)), 0);
      return ((low() * 4.2 + high() * 0.9) * (0.72 + 0.28 * Math.cos(TAU * 3 * go)) + bump * 1.1) * max(sin(PI * u), 0) ** 1.3 * 0.17;
    });
  },
  whoosh: () => {
    const air = hiss(450, 1800);
    return wave(0.5, (_, u) => air() * max(sin(PI * u), 0) ** 1.6);
  },
  flutter: () => {
    const air = hiss(320, 2600);
    return wave(0.78, (t, u) => air() * (0.25 + 0.75 * abs(sin(PI * 31 * t))) * max(sin(PI * u), 0) ** 0.7 * 1.3);
  },
  // something letting go, from high up
  fall: () => {
    const turn = gliding((t, u) => 1500 * 0.22 ** u * (1 + 0.03 * sin(TAU * 15 * t)));
    return wave(0.66, (t, u) => sin(turn(t, u)) * max(sin(PI * u ** 0.6), 0) * 0.15);
  },
  // elastic
  snap: () => {
    const edge = hiss(900, 7000);
    const turn = gliding((t) => 260 * (1 + 2.6 * exp(-t * 60)) * (1 + 0.1 * sin(TAU * 38 * t) * exp(-t * 14)));
    return wave(0.2, (t, u) => (sin(turn(t, u)) * exp(-t / 0.04) + 1.2 * edge() * exp(-t / 0.006)) * 0.62);
  },
  boing: () => {
    const turn = gliding((t, u) => (170 + 65 * u) * (1 + 0.13 * sin(TAU * 17 * t) * exp(-t * 3.2)));
    return wave(0.62, (t, u) => {
      const p = turn(t, u);
      return (sin(p) + 0.35 * sin(2 * p) + 0.15 * sin(3 * p)) * exp(-t / 0.22) * min(1, t / 0.002) * 0.36;
    });
  },
  // a rubbery squeak: something round gets bigger
  squeeze: () => {
    const turn = gliding((t, u) => 330 * 2.6 ** (u ** 0.8) * (1 + 0.03 * sin(TAU * 31 * t)));
    return wave(0.24, (t, u) => {
      const p = turn(t, u);
      return [1, 2, 3, 4].reduce((v, k) => v + sin(k * p + k) / k ** 1.5, 0) * max(sin(PI * u ** 0.6), 0) * 0.15;
    });
  },
  hmph: () => {
    const nose = hiss(500, 2300);
    const turn = gliding((_, u) => 290 * (1 - 0.35 * u));
    return wave(0.17, (t, u) => (nose() * 2.2 + 0.7 * sin(turn(t, u))) * exp(-t / 0.055) * min(1, t / 0.008) * 0.3);
  },
  // in through a small nose
  snore: () => {
    const air = hiss(190, 780);
    const [flap, hum] = [gliding((_, u) => 24 + 9 * u), gliding((_, u) => 92 + 20 * u)];
    let soft = 0;
    return wave(0.72, (t, u) => {
      soft += (0.5 + 0.5 * sign(sin(flap(t, u))) - soft) / (0.0035 * RATE);
      return (air() * 3.4 * (0.25 + 0.75 * soft) + 0.35 * sin(hum(t, u)) * soft) * max(sin(PI * u ** 0.8), 0) ** 1.1 * 0.36;
    });
  },
  // and out through the beak
  whistle: () => {
    const line = lines([[0, 980], [0.18, 1320], [0.55, 1180], [1, 760]]);
    const turn = gliding((t, u) => line(u) * (1 + 0.012 * sin(TAU * 6.5 * t)));
    const air = hiss(900, 2600);
    return wave(0.7, (t, u) => (sin(turn(t, u)) + 0.8 * air()) * max(sin(PI * u ** 0.75), 0) ** 1.2 * 0.155);
  },
  hoo: () => hoo(0.34, 372, [0.8, 1, 0.9]),
  dizzy: () => hoo(0.5, 300, [1.12, 1, 0.8], { wobble: 0.07 }),
  cross: () => hoo(0.4, 505, [0.7, 1, 0.82], { rasp: 0.32 }),
};
type Sound = keyof typeof RECIPES;

const [A3, D4, F4, FS4, A4, C5, D5, FS5, A5] = [220, 293.66, 349.23, 369.99, 440, 523.25, 587.33, 739.99, 880];
/** The day going, and coming back. */
const LULLABY = { down: [A5, FS5, D5, C5, A4, F4, D4, A3], up: [A3, D4, FS4, A4, D5, FS5] };
/** What his neck plays as it winds up, a step for every quarter turn. */
const CLIMB = [146.83, 174.61, 220, 174.61, 155.56, 185, 233.08, 185, 164.81, 196, 246.94];
const TEETH = 31;

/* -------------------------------------------------------------------------- */
/*  Playing them                                                              */
/* -------------------------------------------------------------------------- */

export function createSounds(): Sounds {
  const possible = typeof AudioContext !== "undefined";
  const made = new Map<Sound, AudioBuffer>();
  let context: AudioContext | null = null;
  let out: AudioNode | null = null;
  let room: AudioNode | null = null;
  let woken = -1e9;

  function make(name: Sound) {
    let buffer = made.get(name);
    if (!buffer) {
      const data = RECIPES[name]();
      buffer = new AudioBuffer({ length: data.length, sampleRate: RATE });
      buffer.copyToChannel(data, 0);
      made.set(name, buffer);
    }
    return buffer;
  }

  // made one by one while the page has nothing better to do
  const toMake = Object.keys(RECIPES) as Sound[];
  let later: ReturnType<typeof setTimeout> | undefined;
  const makeNext = () => {
    const name = toMake.shift();
    if (name) make(name);
    if (toMake.length) later = setTimeout(makeNext, 50);
  };
  if (possible) later = setTimeout(makeNext, 1200);

  function warm() {
    if (!possible || context) return;
    context = new AudioContext({ latencyHint: "interactive" });
    const limit = new DynamicsCompressorNode(context, { threshold: -11, knee: 8, ratio: 9, attack: 0.002, release: 0.16 });
    const volume = new GainNode(context, { gain: 0.8 });
    limit.connect(volume).connect(context.destination);
    out = limit;

    // the room: noise that dies away in half a second, different in each ear
    // (at the speed of the speakers: a headset can be slower, and this one has to match)
    const { sampleRate } = context;
    const walls = new AudioBuffer({ numberOfChannels: 2, length: Math.floor(0.55 * sampleRate), sampleRate });
    for (const side of [0, 1]) {
      const air = hiss(250, 7000);
      const wall = walls.getChannelData(side);
      for (let i = 0.006 * sampleRate; i < wall.length; i++) wall[Math.floor(i)] = air() * exp((-13 * i) / sampleRate);
    }
    room = new GainNode(context, { gain: 0.5 });
    room.connect(new ConvolverNode(context, { buffer: walls })).connect(limit);
  }

  interface How {
    pan?: number;
    after?: number;
    /** Faster is higher. */
    speed?: number;
    /** How much of the room you hear. */
    wet?: number;
  }
  function play(name: Sound, loud: number, { pan = 0, after = 0, speed = 1, wet = 0.3 }: How = {}) {
    // the speakers take a moment to start after the first click, and what's played meanwhile waits for them
    if (!context || !out || !room || (context.state !== "running" && performance.now() - woken > 400)) return;
    const source = new AudioBufferSourceNode(context, { buffer: make(name), playbackRate: speed });
    const volume = new GainNode(context, { gain: loud });
    const side = new StereoPannerNode(context, { pan: clamp(pan, -0.9, 0.9) });
    source.connect(volume).connect(side).connect(out);
    side.connect(new GainNode(context, { gain: wet })).connect(room);
    source.start(context.currentTime + after);
  }
  const box = (pitch: number, loud: number, how: How = {}) => play("box", loud, { wet: 0.9, ...how, speed: pitch / A4 });
  const pluck = (pitch: number, loud: number, how: How = {}) => play("pluck", loud, { wet: 0.4, ...how, speed: pitch / 146.83 });
  const bar = (pitch: number, loud: number, how: How = {}) => play("bar", loud, { wet: 0.5, ...how, speed: pitch / A5 });
  const glass = (pitch: number, loud: number, how: How = {}) => play("glass", loud, { wet: 0.8, ...how, speed: pitch / 1174.66 });

  const cues: Record<Cue, (amount: number, pan: number) => void> = {
    off(_, pan) {
      play("click", 0.62, { pan, wet: 0.12 });
      play("pomf", 0.26, { pan, after: 0.05 });
    },
    roll(seconds, pan) {
      const tune = pan < 0 ? LULLABY.down : LULLABY.up;
      play("rolling", 1.1, { pan: pan * 0.3, speed: 1 / seconds, wet: 0.15 });
      tune.forEach((note, i) => {
        const k = i / (tune.length - 1);
        box(note, 0.34 - 0.1 * k, { pan: pan * (1 - 2 * k), after: 0.08 + seconds * 0.92 * k });
      });
    },
    arrive(hard, pan) {
      play("thud", 0.42 * hard, { pan, wet: 0.2 });
      play("tonk", 0.16 * hard, { pan, speed: 0.8, wet: 0.2 });
      play("pomf", 0.16 * hard, { pan, after: 0.2, wet: 0.2 });
    },
    up: (_, pan) => play("snap", 0.6, { pan }),
    // two lamps come on
    open(_, pan) {
      [A5, 1174.66].forEach((note, i) => {
        glass(note, 0.4, { pan: pan - 0.1 + 0.2 * i, after: 0.028 * i });
        play("pop", 0.26, { pan: pan - 0.1 + 0.2 * i, after: 0.028 * i, speed: 1 + 0.23 * i });
      });
      pluck(73.42, 0.5);
      pluck(146.83, 0.4);
      play("hoo", 1, { pan, after: 0.04, wet: 0.55 });
    },
    blink(_, pan) {
      bar(1760, 0.16, { pan: pan - 0.05, after: 0.05 });
      bar(1318.5, 0.12, { pan: pan + 0.05, after: 0.085 });
    },
    // oh, a mouse
    notice(_, pan) {
      play("pop", 0.2, { pan, speed: 0.7 });
      pluck(174.61, 0.36, { after: 0.02 });
      pluck(164.81, 0.3, { after: 0.24 });
    },
    tick(wound, pan) {
      play("tick", 0.26 + 0.2 * wound, { pan, speed: 2 ** (1.55 * wound), wet: 0.18 });
      const tooth = Math.round(wound * TEETH);
      if (tooth % 3) return;
      const note = CLIMB[tooth / 3] ?? CLIMB[10]!;
      pluck(note, 0.34 + 0.16 * wound, { pan: -0.15 });
      bar(note * 4, 0.09 + 0.13 * wound, { pan: 0.3 });
    },
    loose(power, pan) {
      play("flutter", 0.42 * power, { pan, wet: 0.2 });
      play("whoosh", 0.34 * power, { pan, speed: 1.3 });
      if (power > 0.3) play("fall", power, { pan, after: 0.01, wet: 0.35 });
    },
    land(power, pan) {
      play("boing", 0.3 + 0.6 * power, { pan });
      play("thud", 0.32 * power, { pan, wet: 0.2 });
      if (power <= 0.5) return;
      // stars, going round
      [A5, 1046.5, 830.6, 987.77, 783.99].forEach((note, i) => glass(note, 0.2 - 0.02 * i, { pan: 0.6 * sin(1.6 * i), after: 0.1 + 0.128 * i }));
      play("dizzy", 0.55, { pan, after: 0.2, wet: 0.5 });
    },
    on(awake, pan) {
      play("click", 0.68, { pan, wet: 0.1 });
      play("chord", 0.5, { wet: 0.5 });
      if (!awake) return;
      play("squeeze", 0.9, { pan, after: 0.02, wet: 0.2 });
      play("pomf", 0.36, { pan, after: 0.02, wet: 0.2 });
      play("cross", 1.45, { pan, after: 0.04, wet: 0.45 });
    },
    stare(_, pan) {
      pluck(73.42, 0.66);
      pluck(103.83, 0.42);
      play("tap", 0.16, { pan, speed: 1.3 });
    },
    tap(_, pan) {
      play("tonk", 0.2, { pan, wet: 0.15 });
      play("tap", 0.22, { pan, wet: 0.15 });
    },
    hmph: (_, pan) => play("hmph", 1, { pan }),
    down(_, pan) {
      play("whoosh", 0.18, { pan, speed: 1.2 });
      play("snap", 0.55, { pan, after: 0.08 });
    },
    snore: (_, pan) => play("snore", 0.7, { pan: pan * 0.4 }),
    whistle: (_, pan) => play("whistle", 0.8, { pan: pan * 0.4, wet: 0.4 }),
  };

  return {
    warm,
    wake() {
      warm();
      woken = performance.now();
      if (context && context.state !== "running") void context.resume();
    },
    cue: (cue, amount, where) => cues[cue](amount, where * 0.5),
    destroy() {
      clearTimeout(later);
      void context?.close();
      context = out = room = null;
    },
  };
}
