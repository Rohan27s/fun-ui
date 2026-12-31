/**
 * Bomb squad OTP - what it sounds like.
 *
 * No sound files. A fuse that hisses, chicks that peep, tin helmets, plucked
 * strings and one bang, all worked out here when the page has a moment. While
 * a code is being checked it sounds the same whatever the answer is going to
 * be. Everything goes through one small room and one limiter, so the bang is
 * a bang and not a fright.
 *
 * MIT licensed. Made by Rohan Gotwal - https://x.com/rohangotwal
 */
import { TAU, clamp, type Cue } from "./story";

export interface Sounds {
  /** Call it when someone comes near: getting the speakers ready takes a moment. */
  warm: () => void;
  /** Call it from a click or a key press. Browsers stay silent until then. */
  wake: () => void;
  cue: (cue: Cue, who: number) => void;
  /** The hiss: how loud, and where, from -1 to 1. */
  fuse: (loud: number, where: number) => void;
  destroy: () => void;
}

const RATE = 48000;
const noise = () => Math.random() * 2 - 1;
const { sin, exp, min, max, abs, PI } = Math;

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
    const v = noise();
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

/** Everything there is to play, at the pitch written next to it. Faster or slower makes the other notes. */
const RECIPES = {
  tap: () => {
    const click = hiss(900, 6500);
    return wave(0.08, (t) => 0.8 * sin(TAU * 1150 * t) * exp(-t / 0.0035) + 0.7 * sin(TAU * 310 * t) * exp(-t / 0.012) + 0.9 * click() * exp(-t / 0.003));
  },
  // a plucked string, D3
  pluck: () => {
    const finger = hiss(250, 2600);
    const parts = Array.from({ length: 11 }, (_, i) => [(i + 1) * Math.sqrt(1 + 0.0002 * (i + 1) ** 2), (i + 1) ** -1.25, 1 / (5.5 + 2.2 * (i + 1))] as const);
    const string = struck(146.83, parts);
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
  // a chick: a tiny whistle that jumps up and falls off
  peep: () => {
    const turn = gliding((_, u) => 2500 * (1 + 0.35 * sin(PI * min(1, u * 1.25)) ** 0.8 - 0.12 * u));
    return wave(0.085, (t, u) => {
      const p = turn(t, u);
      return (sin(p) + 0.22 * sin(2 * p) + 0.07 * sin(3 * p)) * min(1, t / 0.008) * (1 - u) ** 0.7 * 0.2;
    });
  },
  // and one that isn't happy
  sad: () => {
    const turn = gliding((_, u) => 1850 * (1 + 0.1 * sin(PI * min(1, u * 1.25)) - 0.22 * u));
    return wave(0.11, (t, u) => {
      const p = turn(t, u);
      return (sin(p) + 0.22 * sin(2 * p)) * min(1, t / 0.008) * (1 - u) ** 0.7 * 0.2;
    });
  },
  // a tin helmet on a small head
  tonk: () => {
    const tin = struck(620, [[1, 0.8, 0.11], [1.012, 0.4, 0.1], [2.32, 0.42, 0.055], [3.71, 0.2, 0.03], [5.6, 0.1, 0.015]]);
    return wave(0.5, (t) => (tin(t) + 0.6 * sin(TAU * 190 * t) * exp(-t / 0.018)) * min(1, t / 0.0008) * 0.36);
  },
  pomf: () => {
    const fluff = hiss(120, 900);
    const turn = gliding((t) => 80 * (1 + 1.2 * exp(-t * 30)));
    return wave(0.28, (t, u) => (fluff() * exp(-t / 0.05) * 2.4 + sin(turn(t, u)) * exp(-t / 0.07) * 0.7) * min(1, t / 0.006));
  },
  flutter: () => {
    const air = hiss(350, 2600);
    return wave(0.36, (t, u) => air() * (0.25 + 0.75 * abs(sin(PI * 26 * t))) * sin(PI * u) ** 0.7 * 1.3);
  },
  heart: () => {
    const turn = gliding((t) => 118 * (1 + 0.55 * exp(-t * 45)));
    return wave(0.26, (t, u) => {
      const p = turn(t, u);
      return (sin(p) + 0.45 * sin(2 * p + 0.5) + 0.18 * sin(3 * p)) * exp(-t / 0.05) * min(1, t / 0.004);
    });
  },
  // a match being struck
  strike: () => {
    const fire = hiss(2200, 11000);
    return wave(0.4, (t) => fire() * (exp(-t / 0.035) * 1.6 + 0.45 * exp(-t / 0.16)) * min(1, t / 0.003));
  },
  whoosh: () => {
    const air = hiss(500, 2400);
    return wave(0.5, (_, u) => air() * sin(PI * u) ** 1.6);
  },
  bang: () => {
    const [wide, sharp, low, tail] = [hiss(170, 1300), hiss(900, 6500), hiss(70, 320), hiss(1500, 7000)];
    const turn = gliding((t) => 52 * (1 + 0.9 * exp(-t * 16)));
    return wave(1.9, (t, u) => {
      const p = turn(t, u);
      const body = (0.72 * sin(p) + 0.42 * sin(2 * p + 0.4) * exp(-t / 0.3)) * exp(-t / 0.4);
      const blast = wide() * 3 * exp(-t / 0.2) + sharp() * 1.8 * exp(-t / 0.075) + low() * 3 * exp(-t / 0.34) + tail() * 0.14 * exp(-t / 0.55);
      // ears ringing, a little
      return Math.tanh((body * 0.9 + blast * 0.75) * min(1, t / 0.0012)) * 0.9 + 0.008 * sin(TAU * 3150 * t) * min(1, t / 0.12) * exp(-t / 0.5);
    });
  },
  cough: () => {
    const [breath, hack] = [hiss(900, 3800), hiss(500, 2600)];
    const turn = gliding((t) => 620 * (1 - 0.45 * clamp((t - 0.24) / 0.17)));
    return wave(0.56, (t, u) => {
      const p = turn(t, u);
      const out = (s: number) => (s < 0 ? 0 : (hack() * 1.6 * exp(-s / 0.032) + 0.5 * sin(p) * exp(-s / 0.03)) * min(1, s / 0.004));
      return (t < 0.24 ? breath() * (t / 0.24) ** 1.6 * 0.3 : 0) + (out(t - 0.24) + 0.45 * out(t - 0.375)) * 0.8;
    });
  },
  // something round, falling from high up
  fall: () => {
    const turn = gliding((t, u) => 1750 * 0.36 ** u * (1 + 0.006 * sin(TAU * 9 * t)));
    return wave(0.62, (t, u) => sin(turn(t, u)) * u ** 1.1 * 0.19);
  },
  // and landing: heavy, hollow iron
  iron: () => {
    const shell = struck(168, [[1, 0.7, 0.45], [1.006, 0.6, 0.42], [2.41, 0.45, 0.25], [2.43, 0.3, 0.22], [4.02, 0.25, 0.12], [5.93, 0.14, 0.07]]);
    const turn = gliding((t) => 84 * (1 + 0.8 * exp(-t * 28)));
    const dirt = hiss(100, 700);
    return wave(1.1, (t, u) => (shell(t) * 0.24 + sin(turn(t, u)) * exp(-t / 0.1) * 0.8 + dirt() * exp(-t / 0.04)) * min(1, t / 0.001));
  },
  // the fuse dying: a small rude noise
  fizz: () => {
    const air = hiss(500, 3600);
    const [flap, turn] = [gliding((_, u) => 46 - 26 * u), gliding((_, u) => 520 * (1 - 0.55 * u))];
    return wave(0.42, (t, u) => (air() * (0.55 + 0.45 * Math.sign(sin(flap(t, u)))) * (1 - u) ** 1.5 * 0.5 + 0.1 * sin(turn(t, u)) * (1 - u) ** 2) * min(1, t / 0.006));
  },
  // iron that would rather not
  creak: () => {
    const [turn, slip] = [gliding((t, u) => 210 * (1 + 0.5 * u + 0.02 * sin(TAU * 37 * t))), gliding((_, u) => 30 + 45 * u)];
    return wave(0.24, (t, u) => {
      const p = turn(t, u);
      return (sin(p) + 0.6 * sin(2.06 * p) + 0.3 * sin(4.3 * p)) * (0.5 + 0.5 * Math.sign(sin(slip(t, u)))) * sin(PI * u) * 0.06;
    });
  },
  // D major, warm, going away slowly
  chord: () => {
    const notes = [146.83, 220, 293.66, 369.99, 440, 587.33].map((f, i) => struck(f, [[1, 1, 0.9], [1.003, 0.8, 0.8], [2.002, 0.4, 0.45], [3.01, 0.15 / (1 + i), 0.25]]));
    return wave(2.4, (t) => notes.reduce((v, note) => v + note(t), 0) * min(1, t / 0.03) * 0.045);
  },
  /** Loops: hiss, and lots of tiny snaps. */
  fuse: () => {
    const [air, snap] = [hiss(3200, 10500), hiss(1500, 12000)];
    let [left, loud, dies] = [0, 0, 1];
    return wave(2.6, () => {
      if (--left < 0) [left, loud, dies] = [-Math.log(1 - Math.random()) * 0.021 * RATE + 60, 1.6 * Math.random() ** 2.2, exp(-1 / ((0.0007 + 0.0022 * Math.random()) * RATE))];
      loud *= dies;
      return air() * 0.05 + snap() * loud * 0.62;
    });
  },
};
type Sound = keyof typeof RECIPES;

/** The code goes up this ladder, and only "Verified" gets to the top of it. */
const LADDER = [587.33, 659.26, 698.46, 783.99, 880, 880, 987.77, 1108.73];

/* -------------------------------------------------------------------------- */
/*  Playing them                                                              */
/* -------------------------------------------------------------------------- */

export function createSounds(count: number): Sounds {
  const possible = typeof AudioContext !== "undefined";
  const made = new Map<Sound, AudioBuffer>();
  let context: AudioContext | null = null;
  let out: AudioNode | null = null;
  let room: AudioNode | null = null;
  let burning: { gain: GainNode; pan: StereoPannerNode } | null = null;
  let nerves: { stop: () => void } | null = null;
  let hissing = [0, 0];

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
    const volume = new GainNode(context, { gain: 0.72 });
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
    loud?: number;
    pan?: number;
    after?: number;
    /** Faster is higher. */
    speed?: number;
    /** How much of the room you hear. */
    wet?: number;
  }
  function play(name: Sound, { loud = 1, pan = 0, after = 0, speed = 1, wet = 0.3 }: How = {}) {
    if (context?.state !== "running" || !out || !room) return;
    const source = new AudioBufferSourceNode(context, { buffer: make(name), playbackRate: speed });
    const volume = new GainNode(context, { gain: loud });
    const side = new StereoPannerNode(context, { pan: clamp(pan, -0.9, 0.9) });
    source.connect(volume).connect(side).connect(out);
    side.connect(new GainNode(context, { gain: wet })).connect(room);
    source.start(context.currentTime + after);
  }
  const pluck = (pitch: number, loud: number, how: How = {}) => play("pluck", { ...how, loud, speed: pitch / 146.83 });
  const bar = (pitch: number, loud: number, how: How = {}) => play("bar", { wet: 0.5, ...how, loud, speed: pitch / 880 });
  const glass = (pitch: number, loud: number, how: How = {}) => play("glass", { wet: 0.8, ...how, loud, speed: pitch / 1174.66 });
  /** Where somebody sits, from left to right. */
  const seat = (i: number) => (count > 1 ? -0.55 + (0.85 * i) / (count - 1) : 0);
  const BOMB = 0.6;

  /** The strings under a check: they start quietly and stay on edge for as long as it takes. */
  function getNervous() {
    if (context?.state !== "running" || !out || !room) return;
    const now = context.currentTime;
    const volume = new GainNode(context, { gain: 0 });
    const soft = new BiquadFilterNode(context, { type: "lowpass", frequency: 700, Q: 0.4 });
    const shiver = new GainNode(context, { gain: 0.6 });
    const shake = new OscillatorNode(context, { frequency: 13 });
    shake.connect(new GainNode(context, { gain: 0.4 })).connect(shiver.gain);
    const strings = [293.66, 349.23, 415.3, 493.88].flatMap((f) => [-5, 6].map((detune) => new OscillatorNode(context!, { type: "sawtooth", frequency: f, detune })));
    for (const string of strings) string.connect(soft);
    soft.connect(shiver).connect(volume).connect(out);
    volume.connect(room);
    volume.gain.linearRampToValueAtTime(0.034, now + 1.5);
    soft.frequency.linearRampToValueAtTime(2100, now + 1.6);
    for (const node of [shake, ...strings]) node.start(now);
    nerves = {
      stop() {
        if (!context) return;
        volume.gain.cancelAndHoldAtTime?.(context.currentTime);
        volume.gain.setTargetAtTime(0, context.currentTime, 0.02);
        for (const node of [shake, ...strings]) node.stop(context.currentTime + 0.2);
        nerves = null;
      },
    };
  }

  const each = (what: (i: number) => void) => Array.from({ length: count }, (_, i) => what(i));

  const cues: Partial<Record<Cue, (who: number) => void>> = {
    digit(i) {
      const step = LADDER[Math.round((i / max(1, count - 1)) * 7)]!;
      play("tap", { loud: 0.6, pan: seat(i) });
      bar(step, 0.42, { pan: seat(i) * 0.6 });
      pluck(i === count - 1 ? 110 : 146.83, 0.5, { pan: -0.1 });
      play("peep", { loud: 0.32, pan: seat(i), after: 0.045, speed: 0.84 + 0.05 * i });
    },
    wipe: (i) => play("pomf", { loud: 0.2, pan: seat(i), after: 0.01 }),
    erase: (i) => play("tap", { loud: 0.4, pan: seat(i), speed: 0.75 }),
    check() {
      pluck(73.42, 0.75, { wet: 0.5 });
      pluck(146.83, 0.5, { wet: 0.5 });
      play("whoosh", { loud: 0.14, speed: 0.7 });
      nerves?.stop();
      getNervous();
    },
    heart() {
      play("heart", { loud: 0.42, wet: 0.1 });
      play("heart", { loud: 0.26, after: 0.115, wet: 0.1 });
      bar(1174.66, 0.09, { pan: 0.35 });
      each((i) => play("tonk", { loud: 0.022, pan: seat(i), after: 0.12 + 0.2 * Math.random(), speed: 2.4 + 0.3 * i }));
    },
    in() {
      nerves?.stop();
      play("strike", { loud: 0.16, pan: BOMB, wet: 0.1 });
      play("creak", { loud: 0.9, pan: BOMB, after: 0.09 });
    },
    bang() {
      nerves?.stop();
      play("bang", { loud: 0.85, wet: 0.35 });
      for (let k = 0; k < 14; k++) play("tonk", { loud: 0.05 + 0.1 * Math.random(), pan: 0.8 * noise(), after: 0.32 + 0.95 * Math.random() ** 1.4, speed: 0.7 + 1.4 * Math.random() });
      each((i) => [0.5, 0.28, 0.14].forEach((loud, k) => play("tap", { loud, pan: seat(i), after: [0.06, 0.27, 0.5][k]! + 0.02 * (count - i) })));
    },
    rise(i) {
      play("pomf", { loud: 0.2, pan: seat(i), after: 0.04 });
      play("sad", { loud: 0.36, pan: seat(i), after: 0.17, speed: [0.95, 1.07, 0.88, 1.16][i % 4]! });
    },
    wrong() {
      pluck(146.83, 0.8, { wet: 0.5 });
      pluck(103.83, 0.8, { after: 0.17, wet: 0.5 });
    },
    tonk(i) {
      play("tonk", { loud: 0.85, pan: seat(i) });
      play("tonk", { loud: 0.2, pan: seat(i), after: 0.15, speed: 1.12 });
      play("peep", { loud: 0.4, pan: seat(i), after: 0.05, speed: 0.76 });
    },
    cough: (i) => play("cough", { loud: 0.8, pan: seat(i) }),
    whistle: () => play("fall", { pan: BOMB }),
    land() {
      play("iron", { loud: 0.85, pan: BOMB });
      play("tonk", { loud: 0.4, pan: BOMB, speed: 0.48 });
      pluck(73.42, 0.5);
      pluck(146.83, 0.5);
      each((i) => play("peep", { loud: 0.42, pan: seat(i), after: 0.035 + 0.016 * i, speed: 0.94 + 0.055 * (i % 4) }));
    },
    laid() {
      play("whoosh", { loud: 0.22, pan: 0.2, speed: 1.5 });
      play("tap", { loud: 0.42, after: 0.3 });
    },
    lit: () => play("strike", { loud: 0.4, pan: hissing[1] }),
    fizz: () => play("fizz", { pan: BOMB }),
    peek(i) {
      bar(i ? 1174.66 : 880, 0.22, { pan: seat(i) });
      play("peep", { loud: 0.18, pan: seat(i), after: 0.07, speed: 0.84 });
    },
    verified() {
      play("chord", { wet: 0.5 });
      pluck(73.42, 0.45);
      pluck(146.83, 0.45);
      each((i) => {
        const note = [880, 1174.66, 1479.98, 1760][Math.round((i / max(1, count - 1)) * 3)]!;
        bar(note, 0.4, { pan: seat(i), after: 0.07 * i });
        glass(note, 0.16, { pan: seat(i), after: 0.07 * i });
      });
    },
    shake(i) {
      play("flutter", { loud: 0.36, pan: seat(i) });
      play("pomf", { loud: 0.18, pan: seat(i), after: 0.03 });
      play("peep", { loud: 0.6, pan: seat(i), after: 0.17, speed: 1.08 + 0.076 * (i % 4) });
    },
    toss() {
      play("whoosh", { loud: 0.24, speed: 0.95 });
      [587.33, 739.99, 880, 1174.66, 1479.98, 1760].forEach((note, i) => glass(note, 0.11, { pan: -0.5 + 0.2 * i, after: 0.05 + 0.05 * i }));
    },
    jump(k) {
      each((i) => play("peep", { loud: 0.48 - 0.06 * k, pan: seat(i), after: 0.02 + 0.035 * i, speed: [1.16, 1.3, 1.08, 1.4][(i + k) % 4]! }));
      pluck(k === 1 ? 110 : 146.83, 0.6, { after: 0.02 });
      pluck(k === 1 ? 392 : 369.99, 0.24, { after: 0.155, pan: 0.25 });
      pluck(440, 0.24, { after: 0.155, pan: 0.25 });
    },
    caught(i) {
      const note = [440, 493.88, 554.37, 587.33][i % 4]!;
      play("tonk", { loud: 0.62, pan: seat(i), speed: note / 620 });
      pluck(note, 0.3, { pan: seat(i) * 0.6 });
      play("peep", { loud: 0.26, pan: seat(i), after: 0.05, speed: 0.92 + 0.05 * i });
    },
  };

  return {
    warm,
    wake() {
      warm();
      if (context && context.state !== "running") void context.resume();
    },
    cue: (cue, who) => cues[cue]?.(who),
    fuse(loud, where) {
      hissing = [loud, where];
      if (context?.state !== "running" || !out) return;
      if (!burning) {
        if (!loud) return;
        const source = new AudioBufferSourceNode(context, { buffer: make("fuse"), loop: true });
        burning = { gain: new GainNode(context, { gain: 0 }), pan: new StereoPannerNode(context) };
        source.connect(burning.gain).connect(burning.pan).connect(out);
        source.start();
      }
      burning.gain.gain.setTargetAtTime(loud * 0.8, context.currentTime, loud ? 0.05 : 0.02);
      burning.pan.pan.setTargetAtTime(clamp(where, -0.85, 0.85), context.currentTime, 0.05);
    },
    destroy() {
      clearTimeout(later);
      void context?.close();
      context = out = room = burning = nerves = null;
    },
  };
}
