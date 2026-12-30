/**
 * Bubble wrap list - what it sounds like.
 *
 * No sound files: every pop is worked out here, from what happens when one
 * goes off. The film tears in under a millisecond, the trapped air rings once,
 * the table gets a small thump, and then the plastic crackles as it settles.
 * MIT licensed. Made by Rohan Gotwal - https://x.com/rohangotwal
 */

export interface Sounds {
  /** Call it when someone comes near. Getting the speakers ready takes a moment, and the first pop shouldn't wait for it. */
  warm: () => void;
  /** Call it from a click or a key press: browsers stay silent until then. */
  wake: () => void;
  pop: (big?: boolean) => void;
  fill: () => void;
  destroy: () => void;
}

const noise = () => Math.random() * 2 - 1;
const RATE = 48000;
/** Notes for a bubble filling up, one after the other. */
const NOTES = [392, 440, 494, 587];

export function createSounds(): Sounds {
  let context: AudioContext | null = null;
  const pops: AudioBuffer[] = [];
  let bang: AudioBuffer | null = null;
  let pen: AudioBuffer | null = null;
  let turn = 0;

  /** One ringing tone, set off by whatever is in `hit`. */
  function rung(hit: Float32Array, pitch: number, length: number) {
    const w = (2 * Math.PI * pitch) / RATE;
    const r = Math.exp(-w / (2 * length));
    const rings = new Float32Array(hit.length);
    let a = 0, b = 0, loudest = 1e-9;
    for (let i = 0; i < hit.length; i++) {
      const now = (1 - r) * hit[i]! + 2 * r * Math.cos(w) * a - r * r * b;
      b = a;
      a = now;
      rings[i] = now;
      loudest = Math.max(loudest, Math.abs(now));
    }
    for (let i = 0; i < rings.length; i++) rings[i]! /= loudest;
    return rings;
  }
  /** Leaves out what's below and above. */
  function between(x: Float32Array, low: number, high: number) {
    const [a, b] = [1 - Math.exp((-2 * Math.PI * low) / RATE), 1 - Math.exp((-2 * Math.PI * high) / RATE)];
    let l1 = 0, l2 = 0, h1 = 0, h2 = 0;
    return x.map((v) => {
      l1 += a * (v - l1);
      l2 += a * (v - l1 - l2);
      const top = v - l1 - l2;
      h1 += b * (top - h1);
      h2 += b * (h1 - h2);
      return h2;
    });
  }

  function makePop(pitch: number, big: number) {
    const length = Math.floor(0.42 * RATE);
    const at = (fill: (t: number) => number) => Float32Array.from({ length }, (_, i) => fill(i / RATE));
    const jump = 0.00084 * big; // how long the film takes to go
    const burst = at((t) => (t < jump ? (u => -u * Math.exp(-u * u) * 2.3)((t / jump) * 4.8 - 2.4) : 0));
    const rip = at((t) => noise() * Math.exp(-t / 0.0009));
    const puff = between(at((t) => noise() * Math.exp(-t / (0.0055 * big)) * Math.min(1, t / 0.0004)), 900, 7000);
    const hit = burst.map((v, i) => v + rip[i]! * 0.5);
    const sharp = between(rip, 1500, 15000);
    const dry = burst.map((v, i) => v + sharp[i]! * 3.2 + puff[i]! * 4);
    for (const [times, long, loud] of [
      [1, 5.2, 3.4],
      [1.73, 6, 2.7],
      [2.61, 7, 2.1],
      [3.9, 8, 1.3],
      [0.52, 3.6, 1.7 * big],
    ] as const) {
      const tone = rung(hit, pitch * times * (1 + 0.05 * noise()), long);
      for (let i = 0; i < length; i++) dry[i]! += tone[i]! * loud * 0.36;
    }
    let phase = 0;
    for (let i = 0; i < length; i++) {
      const t = i / RATE;
      phase += (2 * Math.PI * 150 * (1 + 0.9 * Math.exp(-t * 90))) / RATE;
      dry[i]! += Math.sin(phase) * Math.exp(-t / (0.016 * big)) * 0.27 * big * Math.min(1, t / 0.0008);
    }
    // the film settling: tiny snaps, fewer and fewer
    for (let t = 0.012; t < 0.36; t += -Math.log(1 - Math.random()) / (150 * (1 - t / 0.36) ** 2 + 4)) {
      const [tone, dies, loud] = [2400 * 4 ** Math.random(), 0.0005 + 0.0016 * Math.random(), 0.05 + 0.34 * Math.random() ** 3];
      const from = Math.floor(t * RATE);
      for (let k = 0; k < 0.009 * RATE && from + k < length; k++) dry[from + k]! += Math.sin((2 * Math.PI * tone * k) / RATE) * Math.exp(-k / RATE / dies) * loud;
    }
    // a small room around it
    const buffer = new AudioBuffer({ numberOfChannels: 2, length, sampleRate: RATE });
    for (const side of [0, 1]) {
      const channel = buffer.getChannelData(side);
      channel.set(dry);
      for (const [late, loud, right] of [
        [0.0031, 0.3, 0.7],
        [0.0052, 0.24, 0.25],
        [0.0089, 0.2, 0.8],
        [0.0137, 0.14, 0.2],
        [0.021, 0.1, 0.6],
      ] as const) {
        const by = Math.floor(late * RATE);
        const share = loud * (side ? right : 1 - right);
        for (let i = by; i < length; i++) channel[i]! += dry[i - by]! * share;
      }
      for (let i = 0; i < length; i++) channel[i] = Math.tanh(channel[i]! * 0.62) * Math.min(1, (length - i) / (0.05 * RATE));
    }
    return buffer;
  }

  /** A marker crossing something off. */
  function makePen() {
    const length = Math.floor(0.25 * RATE);
    const line = between(Float32Array.from({ length }, noise), 1100, 4200);
    const buffer = new AudioBuffer({ length, sampleRate: RATE });
    buffer.getChannelData(0).set(line.map((v, i) => v * Math.sin((Math.PI * i) / length) ** 0.5));
    return buffer;
  }

  function play(buffer: AudioBuffer | null, loud: number, after = 0, speed = 1) {
    if (!context || !buffer) return;
    const source = new AudioBufferSourceNode(context, { buffer, playbackRate: speed });
    const volume = new GainNode(context, { gain: loud });
    source.connect(volume).connect(context.destination);
    source.start(context.currentTime + after);
  }

  // They're made one by one while the page has nothing better to do, so the first pop doesn't have to wait for them.
  const toMake = [
    ...[1180, 1420, 1300, 1530].map((pitch) => () => void pops.push(makePop(pitch, 1))),
    () => void (bang = makePop(980, 1.45)),
    () => void (pen = makePen()),
  ];
  const possible = typeof AudioContext !== "undefined";
  let later: ReturnType<typeof setTimeout> | undefined;
  const makeNext = () => {
    toMake.shift()?.();
    if (toMake.length) later = setTimeout(makeNext, 60);
  };
  if (possible) later = setTimeout(makeNext, 1200);

  const warm = () => {
    if (possible) context ??= new AudioContext({ latencyHint: "interactive" });
  };

  return {
    warm,
    wake() {
      warm();
      clearTimeout(later);
      while (possible && toMake.length) toMake.shift()!();
      if (context && context.state !== "running") void context.resume();
    },
    destroy() {
      clearTimeout(later);
      void context?.close();
      context = null;
    },
    pop(big = false) {
      play(big ? bang : pops[turn++ % pops.length]!, big ? 0.62 : 0.5, 0, 0.96 + Math.random() * 0.08);
      play(pen, 0.09, 0.22, 1);
    },
    fill() {
      if (!context) return;
      const now = context.currentTime;
      const note = NOTES[turn++ % NOTES.length]!;
      const tone = new OscillatorNode(context, { frequency: note * 0.55 });
      tone.frequency.setTargetAtTime(note, now, 0.05);
      const volume = new GainNode(context, { gain: 0 });
      volume.gain.linearRampToValueAtTime(0.16, now + 0.015);
      volume.gain.setTargetAtTime(0, now + 0.085, 0.03);
      tone.connect(volume).connect(context.destination);
      tone.start(now);
      tone.stop(now + 0.35);
    },
  };
}
