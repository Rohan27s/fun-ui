/**
 * Owl toggle - the drawing.
 *
 * One WebGL2 canvas over a plain switch, no libraries, no 3D models and no
 * pictures. The owl is one ball that a shader pushes into shape and paints,
 * and the mask, the beak, the toes and the wings are bent tubes and pressed
 * balls, made here when the page has a moment. The canvas is see-through:
 * it only adds his shadow and his light, so he sits on any page. What he does
 * is in acting.ts. React users want OwlToggle.tsx.
 *
 * MIT licensed. Made by Rohan Gotwal - https://x.com/rohangotwal
 */
import { PILL, TALL, TAU, clamp, createActing, mix, smooth, type Cue, type Pose, type Vec3 } from "./acting";

export interface OwlOptions {
  /** Height of the switch in CSS pixels. It's a little over twice as wide. */
  size: number;
  dark: boolean;
  /**
   * How far his light may reach: pixels past the switch on every side,
   * "page" for the whole window, or an element whose box it should stay in.
   */
  roam?: number | "page" | HTMLElement;
  /** Skip the acting, e.g. for prefers-reduced-motion. */
  still: boolean;
  /**
   * Called on every frame the daylight changes: 1 is day, 0 is night. `x` is
   * where he is, in pixels from the middle of the switch, so a page can drain
   * its light into him.
   */
  onLight?: (light: number, x: number) => void;
  /** For the sounds: what, how much of it, and where from -1 to 1. */
  onCue: (cue: Cue, amount: number, where: number) => void;
  /** The graphics chip had something better to do. Show something plain. */
  onLost: () => void;
}

export interface Owl {
  set(dark: boolean): void;
  /** Push him in while a finger or the mouse is down. */
  press(down: boolean): void;
  destroy(): void;
}

/* -------------------------------------------------------------------------- */
/*  Maths                                                                     */
/* -------------------------------------------------------------------------- */

type Quat = [number, number, number, number];

const { sin, cos, sqrt, exp, abs, min, max, PI } = Math;
const qmul = (a: Quat, b: Quat): Quat => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];
const qaxis = (x: number, y: number, z: number, angle: number): Quat => {
  const s = sin(angle / 2) / (Math.hypot(x, y, z) || 1);
  return [x * s, y * s, z * s, cos(angle / 2)];
};
const rotate = ([x, y, z, w]: Quat, v: Vec3): Vec3 => {
  const tx = 2 * (y * v[2] - z * v[1]);
  const ty = 2 * (z * v[0] - x * v[2]);
  const tz = 2 * (x * v[1] - y * v[0]);
  return [v[0] + w * tx + y * tz - z * ty, v[1] + w * ty + z * tx - x * tz, v[2] + w * tz + x * ty - y * tx];
};
const NONE: Quat = [0, 0, 0, 1];
const add = (a: Vec3, b: Vec3, k = 1): Vec3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const sub = (a: Vec3, b: Vec3): Vec3 => add(a, b, -1);
const scale = (a: Vec3, k: number): Vec3 => [a[0] * k, a[1] * k, a[2] * k];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const normalize = (v: Vec3): Vec3 => scale(v, 1 / (Math.hypot(...v) || 1));
const mix3 = (a: Vec3, b: Vec3, k: number): Vec3 => [mix(a[0], b[0], k), mix(a[1], b[1], k), mix(a[2], b[2], k)];

/* -------------------------------------------------------------------------- */
/*  His measurements                                                          */
/* -------------------------------------------------------------------------- */

/** The ball he is, how far he sits out of the page, and a bit of extra owl. */
const R = 1.2;
const OUT = -0.42;
const BIG = 1.045;
/** He looks up a little: forward, and up, from his face. */
const NOD = PI / 18;
const FACE: Vec3 = [0, -cos(NOD), sin(NOD)];
const TOP: Vec3 = [0, sin(NOD), cos(NOD)];
const NODDED = qaxis(1, 0, 0, -NOD);
/** What his head turns round. */
const NECK: Vec3 = [0, -cos(0.3), sin(0.3)];
const EYE = 0.4;
const EYES = [-1, 1].map((e): Vec3 => {
  const [a, up] = [PI / 8, PI / 60];
  return add(add([e * sin(a) * cos(up), 0, 0], FACE, cos(a) * cos(up)), TOP, sin(up));
}) as [Vec3, Vec3];
const TUFTS = [-1, 1].map((e): Vec3 => normalize([e * 0.63, -0.15, 0.76])) as [Vec3, Vec3];

/** The camera: far away, looking down on the page a tiny bit. */
const EYE_FAR = 30;
const [LOW, FLAT] = [sin(PI / 36), cos(PI / 36)];

const f = (x: number) => x.toFixed(5);
const v3 = (v: Vec3) => `vec3(${v.map(f).join()})`;

/* ---- the lights: a sun, and four pieces of sky ---- */
const SUN = normalize([-0.55, -0.98, 0.92]);
const SKY = normalize([0, -0.92, 0.4]);
const basis = (to: Vec3): [Vec3, Vec3, Vec3] => {
  const right = normalize(cross([0.02, 0.01, 1], to));
  return [right, cross(to, right), to];
};
const LIGHTS = (() => {
  const [right, up] = basis(SKY);
  const [r, a] = [0.66, 0.4];
  return [SUN, ...[0, 1, 2, 3].map((k) => add(add(scale(SKY, sqrt(1 - r * r)), right, r * cos(a + (k * PI) / 2)), up, r * sin(a + (k * PI) / 2)))].map(basis);
})();
/** What the lights can see: the middle of it, and how far to each side. */
const MIDDLE: Vec3 = [0, -0.4, 0.1];
const REACH: Vec3 = [3.9, 3, 5];

/* -------------------------------------------------------------------------- */
/*  Shaders                                                                   */
/* -------------------------------------------------------------------------- */

const CAMERA = /* glsl */ `
precision highp float;
uniform bool uCasting;
uniform mat3 uLight;
uniform vec2 uHalf, uOffset;  // half the canvas, and where the switch is in it
uniform vec2 uSquash;         // where he stands, and how far he's stretched
vec4 camera(vec3 p) {
  if (uCasting) {
    vec3 c = (p - ${v3(MIDDLE)}) * uLight / ${v3(REACH)};
    return vec4(c.xy, -c.z, 1.);
  }
  vec3 q = vec3(p.x, p.y * ${f(LOW)} + p.z * ${f(FLAT)}, p.z * ${f(LOW)} - p.y * ${f(FLAT)});
  float w = ${f(EYE_FAR)} - q.z;
  return vec4((q.xy * ${f(EYE_FAR)} + uOffset * w) / uHalf, w * 5. - 144., w);
}
/** Taller and thinner, or flatter and wider, with his feet where they are. */
vec3 squash(vec3 p) {
  const float FEET = -1.22;
  float thin = 1. - .45 * uSquash.y;
  return vec3(uSquash.x + (p.x - uSquash.x) * thin, ${f(OUT)} + (p.y - ${f(OUT)}) * thin, FEET + (p.z - FEET) * (1. + uSquash.y));
}
vec3 spin(vec4 q, vec3 v) { return v + 2. * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
`;

/** Shapes and colours that only depend on where you are on his head. */
const HEAD = /* glsl */ `
const vec3 FACE = ${v3(FACE)}, TOP = ${v3(TOP)}, NECK = ${v3(NECK)};
const vec3 EYE_L = ${v3(EYES[0])}, EYE_R = ${v3(EYES[1])}, TUFT_L = ${v3(TUFTS[0])}, TUFT_R = ${v3(TUFTS[1])};
const vec3 BROWN = vec3(.400, .186, .080), DARK = vec3(.150, .062, .028), CREAM = vec3(.955, .845, .675);
uniform float uRoll, uLean, uCheeks;
uniform vec3 uLeanAxis;
uniform vec2 uEars;

float angle(vec3 a, vec3 b) { return acos(clamp(dot(a, b), -1., 1.)); }
vec3 turn(vec3 v, vec3 axis, float a) { float c = cos(a); return v * c + cross(axis, v) * sin(a) + axis * dot(axis, v) * (1. - c); }
float softMax(float a, float b, float k) { float h = max(k - abs(a - b), 0.) / k; return max(a, b) + h * h * k * .25; }

/** When he looks round his face goes all the way, and his coat follows less and less towards the back. */
float follows(vec3 m) { return 1. - smoothstep(${f((50 * PI) / 180)}, ${f((88 * PI) / 180)}, angle(m, NECK)); }
/** How far a point is from the nearest ear: 0 at the tip, 1 where it starts. */
float ear(vec3 m) { return min(angle(m, turn(TUFT_L, NECK, uRoll)), angle(m, turn(TUFT_R, NECK, uRoll))) / .33; }
float eyes(vec3 n) { return min(distance(n, EYE_L), distance(n, EYE_R)); }
/** The pale face: two discs that meet over the beak, with a point of brown between them on top. Below 0 inside it. */
float face(vec3 n) {
  if (dot(n, FACE) < 0.) return 1.;
  float z = dot(n, TOP), d = eyes(n) + .09 * smoothstep(0., -.6, z) - .585;
  return softMax(d, ((z - .075) * .46 - sqrt(n.x * n.x + .0004)) * .92, .07);
}
float belly(vec3 n) {
  if (n.y > .5) return n.y;
  return max(max((length(vec2(n.x / .66, (n.z + .83) / .50)) - 1.) * .5, .055 - face(n)), n.y - .1);
}
/** The hollow of an ear. */
float hollow(vec3 n) {
  float d = 9.;
  for (int i = 0; i < 2; i++) {
    vec3 tip = i == 0 ? TUFT_L : TUFT_R, v = (n - tip * dot(n, tip)) / .33;
    vec3 side = normalize(cross(tip, FACE)), front = cross(side, tip);
    float forward = dot(v, front);
    d = min(d, softMax(abs(dot(v, side)) * .92 - .40 * forward + .055, forward - .84, .12));
  }
  return d;
}
/** Folds in his neck when it's wound up. */
float folds(float w, float e) { return 4. * w * (1. - w) * clamp(abs(uRoll) / 4.5, 0., 1.) * smoothstep(.7, 1.05, e); }
float around(vec3 m) {
  vec3 u = normalize(cross(NECK, vec3(1., 0., 0.)));
  return atan(dot(m, cross(NECK, u)), dot(m, u));
}

/** Where a point of the ball really is: with a raised face, cheeks, ears, and folds. */
vec3 shape(vec3 m) {
  float w = follows(m);
  vec3 n = turn(m, NECK, -uRoll * w);
  float e = ear(m), r = ${f(R)} + (.030 * smoothstep(.022, -.030, face(n)) + .012 * smoothstep(0., -.05, belly(n))) * smoothstep(.80, 1., e);
  if (e < 1.1) r -= .020 * smoothstep(.03, -.10, hollow(turn(m, NECK, -uRoll)));
  if (uCheeks > .001)
    for (int i = 0; i < 2; i++) {
      float d = angle(n, vec3(i == 0 ? -.5382 : .5382, -.7659, -.3519));
      r += uCheeks * .17 * exp(-d * d * 12.) * smoothstep(.36, .62, eyes(n));
    }
  float fold = folds(w, e);
  if (fold > 0.) r += fold * (.040 * sin(5. * around(m)) - .075);
  vec3 p = m * r;
  for (int i = 0; i < 2; i++) {
    float s = angle(m, turn(i == 0 ? TUFT_L : TUFT_R, NECK, uRoll)) / .33;
    if (s >= 1.) continue;
    s = sqrt(s * s + .012);
    float down = i == 0 ? uEars.x : uEars.y, h = pow(max(1. - s, 0.), 1.6) * (1. + .6 * s);
    vec3 up = normalize(vec3((i == 0 ? -1. : 1.) * (.74 + .95 * down), -.02 + .20 * down, 1. - .80 * down));
    p += turn(up, NECK, uRoll) * h * mix(.70, .52, down);
  }
  return turn(p, uLeanAxis, uLean * w);
}
`;

const LIGHT = /* glsl */ `
precision highp int;
precision highp sampler2DShadow;
uniform sampler2DShadow uShadows;
uniform mat3 uLights[5];
uniform float uNight, uFlash;
uniform vec3 uLampL, uLampR, uAim;  // his eyes, and where their light lands
uniform float uGlow, uBeam;
const vec3 YOU = vec3(0., ${f(-FLAT)}, ${f(LOW)}), SKYWARD = ${v3(SKY)}, AMBER = vec3(1., .60, .15);
vec3 sunColor() { return mix(vec3(1., .955, .880), vec3(.13, .17, .34), uNight) * .86; }
vec3 skyColor() { return mix(vec3(.960, .975, .995), vec3(.20, .27, .52), uNight); }
vec3 ambient() { return mix(vec3(.110), vec3(.030, .042, .085), uNight); }
vec3 pageColor() { return mix(vec3(.521, .745, .863), vec3(.012, .019, .097), uNight); }
float shuffle() { return fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))); }

/** How much of a light reaches p: a few looks in a circle this wide. Each light's map is a tile of one texture. */
float reaches(int i, vec3 p, float wide, int looks, float turned) {
  vec3 c = (p - ${v3(MIDDLE)}) * uLights[i] / ${v3(REACH)} * vec3(.5, .5, -.5) + .5;
  if (max(abs(c.x - .5), abs(c.y - .5)) > .495) return 1.;
  vec2 corner = i == 0 ? vec2(0.) : vec2(.5 + .25 * float((i - 1) & 1), .5 * float((i - 1) >> 1)), tile = i == 0 ? vec2(.5, 1.) : vec2(.25, .5);
  float s = 0.;
  for (int k = 0; k < looks; k++) {
    float a = turned + float(k) * 2.39996;
    vec2 at = c.xy + vec2(cos(a), sin(a)) * sqrt((float(k) + .5) / float(looks)) * wide * vec2(${f(0.5 / REACH[0])}, ${f(0.5 / REACH[1])});
    s += textureLod(uShadows, vec3(corner + clamp(at, .006, .994) * tile, c.z - (i == 0 ? .0016 : .0030)), 0.);
  }
  return s / float(looks);
}
float shine(vec3 n, vec3 l, float rough) {
  vec3 h = normalize(l + YOU);
  float a2 = pow(rough, 4.), nh = max(dot(n, h), 0.), nl = max(dot(n, l), 0.), nv = max(dot(n, YOU), .05);
  float d = nh * nh * (a2 - 1.) + 1., k = (rough + 1.) * (rough + 1.) / 8.;
  float f = .04 + .96 * pow(clamp(1. - dot(h, YOU), 0., 1.), 5.);
  return a2 / (3.14159 * d * d) * f / (4. * (nl * (1. - k) + k) * (nv * (1. - k) + k)) * nl;
}
/** The sun and the sky on a surface at p facing n. \`wrap\` lets it reach round the side, \`soft\` is how blurry a shadow is there. */
vec3 light(vec3 p, vec3 n, float wrap, float rough, float soft, out vec3 gloss) {
  vec3 q = p + n * .016, sun = uLights[0][2];
  float turned = 6.2832 * shuffle(), s = reaches(0, q, soft, soft > .08 ? 20 : 10, turned), open = 0.;
  for (int i = 1; i < 5; i++) {
    vec3 to = uLights[i][2];
    open += min(max(dot(n, to) + wrap * .3, 0.) / max(dot(SKYWARD, to), .12), 3.) * reaches(i, q, .16, 4, turned) * .25;
  }
  gloss = sunColor() * 1.163 * s * shine(n, sun, rough) + skyColor() * open * .02;
  return sunColor() * max((dot(n, sun) + wrap) / (1. + wrap), 0.) * s + skyColor() * .40 * open + pageColor() * skyColor() * .15 * (1. + n.y) + ambient();
}
/** The light of his eyes on something close to them. */
vec3 lamps(vec3 p, vec3 n, float wrap) {
  vec3 c = vec3(0.);
  if (uGlow > 0.)
    for (int i = 0; i < 2; i++) {
      vec3 to = (i == 0 ? uLampL : uLampR) - p;
      float far = dot(to, to);
      c += AMBER * max((dot(n, to / sqrt(far)) + wrap) / (1. + wrap), 0.) * .20 / (far + .06);
    }
  return c * uGlow;
}
/** ...and on the page: a warm pool where he looks, and how much of the glow round it there's room for. */
vec3 pool(vec2 p, float room) {
  if (uBeam <= 0.) return vec3(0.);
  vec2 along = normalize(uAim.xz - (uLampL.xz + uLampR.xz) * .5), d = p - uAim.xz;
  d = vec2(dot(d, along) / 1.06, dot(d, vec2(-along.y, along.x)));
  float r = length(vec2(d.x, max(abs(d.y) - .26, 0.)));
  float k = .34 * smoothstep(1.32, .42, r) + (.46 * exp(-r * r * 2.1) + .12 * exp(-r * r * .32)) * room;
  return mix(vec3(1., .60, .20), vec3(1., .83, .50), smoothstep(0., 1., k)) * k * uBeam;
}
/** Linear light to screen colour, rolling off the brightest parts. */
vec3 develop(vec3 c) {
  c *= 1.06 * (1. + .22 * uFlash);
  float p = max(c.r, max(c.g, c.b));
  if (p > .8) {
    float n = 1. - .04 / (p - .6);
    c = mix(c * n / p, vec3(n), 1. - 1. / (.1 * (p - n) + 1.));
  }
  return mix(c * 12.92, 1.055 * pow(max(c, 1e-5), vec3(1. / 2.4)) - .055, step(.0031308, c));
}
/** What light c adds to a dark page, as something to put on top of one. */
const vec3 DARK_PAGE = vec3(.0055, .0085, .030);
vec3 added(vec3 c) { return max(develop(DARK_PAGE + c) - develop(DARK_PAGE) + (shuffle() - .5) / 255., 0.); }
float speck(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * .1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float clouds(vec2 p) {
  vec2 i = floor(p), k = fract(p);
  k = k * k * (3. - 2. * k);
  return mix(mix(speck(i), speck(i + vec2(1, 0)), k.x), mix(speck(i + vec2(0, 1)), speck(i + 1.), k.x), k.y);
}
`;

const CAST_FS = /* glsl */ `#version 300 es
precision lowp float;
void main() {}`;

/* ---- the page: his shadow on it, and his light ----------------------------- */

const PAGE_VS = /* glsl */ `#version 300 es
layout(location = 0) in vec2 aCorner;
uniform vec4 uBox;
out vec2 vPage;
${CAMERA}
void main() {
  vPage = mix(uBox.xy, uBox.zw, aCorner);
  gl_Position = camera(vec3(vPage.x, 0., vPage.y));
}`;

const SHADE_FS = /* glsl */ `#version 300 es
precision highp float;
${LIGHT}
uniform vec4 uBox;
in vec2 vPage;
out vec4 color;
/** Where he keeps the light off the page: 0 is as bright as ever. */
float shade(vec3 p, vec3 n, float turned) {
  vec3 sun = sunColor() * max(dot(n, uLights[0][2]), 0.), sky = skyColor() * .40, rest = ambient();
  float open = 0., full = 0.;
  for (int i = 1; i < 5; i++) {
    float k = max(dot(n, uLights[i][2]), 0.);
    open += k * reaches(i, p, .34, 6, turned);
    full += k;
  }
  vec3 lit = sun * reaches(0, p, .21, 24, turned) + sky * open / full + rest;
  return 1. - min(pow(dot(lit, vec3(.3, .5, .2)) / dot(sun + sky + rest, vec3(.3, .5, .2)), .4545), 1.);
}
/** Light from somewhere, gone by the time it's at the edge of the drawing, whichever side that is. */
float room(vec2 from) {
  vec2 d = vPage - from;
  return 1. - smoothstep(.25, 1., length(d / max(mix(from - uBox.xy, uBox.zw - from, step(0., d)), .01)));
}
void main() {
  vec3 p = vec3(vPage.x, -.02, vPage.y), n = vec3(0., -1., 0.);
  float grain = shuffle(), a = 0.;
  // nothing left of either where the drawing stops
  vec2 e = min(vPage - uBox.xy, uBox.zw - vPage), s = min(vPage + vec2(4.4, 3.7), vec2(4.6, 2.9) - vPage);
  if (min(s.x, s.y) > 0.) a = shade(p, n, 6.2832 * grain) * smoothstep(0., 1.1, min(s.x, e.x)) * smoothstep(0., .8, min(s.y, e.y));
  a = max(a + (grain - .5) / 255., 0.);
  // a shadow on a light page isn't black: the sky still gets there
  color = vec4(vec3(.07, .15, .22) * a * (1. - uNight), a);
  if (uGlow > 0.) {
    vec3 c = vec3(.90, .74, .46) * pool(vPage, room(uAim.xz)) * 1.30 + (DARK_PAGE + .10) * lamps(p, n, .7) * 2.6 * room((uLampL.xz + uLampR.xz) * .5);
    color.rgb += added(c * smoothstep(0., .2, min(e.x, e.y))) * (1. - a);
  }
}`;

/** What his eyes put in the air in front of everything: two shafts, and a haze. */
const GLOW_FS = /* glsl */ `#version 300 es
precision highp float;
${LIGHT}
uniform vec4 uBox;
in vec2 vPage;
out vec4 color;
vec2 seen(vec3 e) { return e.xz + vec2(0., e.y * ${f(LOW / FLAT)}); }
void main() {
  vec3 c = vec3(0.);
  vec2 l = seen(uLampL), r = seen(uLampR);
  if (uBeam > 0.) {
    vec2 along = normalize(uAim.xz - (l + r) * .5), side = vec2(-along.y, along.x);
    for (int i = 0; i < 2; i++) {
      vec2 e = i == 0 ? l : r, to = uAim.xz + side * (i == 0 ? -.34 : .34) * sign(side.x + 1e-4) - e;
      float far = length(to), u = dot(vPage - e, to / far);
      if (u < 0. || u > far) continue;
      float w = mix(.26, 1.05, u / far), d = length(vPage - e - to * (u / far)) / w;
      c += vec3(1., .72, .34) * smoothstep(1., .0, d) * smoothstep(0., .30, u) * w / (w * w * 5. + .35) * mix(1., .4, u / far) * smoothstep(1., .45, u / far) * .30 * uBeam;
    }
  }
  float a = dot(vPage - l, vPage - l), b = dot(vPage - r, vPage - r);
  c += AMBER * uGlow * (.045 * (exp(-a * 5.) + exp(-b * 5.)) + .018 * (exp(-a * .9) + exp(-b * .9)));
  // it can't be cut off by the edge of the canvas
  vec2 e = min(vPage - uBox.xy, uBox.zw - vPage);
  color = vec4(added(c * smoothstep(0., .7, e.x) * smoothstep(0., .7, e.y)), 0.);
}`;

/* ---- the switch ----------------------------------------------------------- */

const PILL_VS = /* glsl */ `#version 300 es
layout(location = 0) in vec3 aPoint;
layout(location = 1) in vec3 aNormal;
out vec3 vPoint, vNormal;
${CAMERA}
void main() {
  vPoint = aPoint;
  vNormal = aNormal;
  gl_Position = camera(aPoint);
}`;

const PILL_FS = /* glsl */ `#version 300 es
precision highp float;
${LIGHT}
in vec3 vPoint, vNormal;
out vec4 color;
/** Pressed into the floor: a sun where he sleeps, a moon where he doesn't. Below 0 inside them. */
float marks(vec2 p) {
  vec2 m = p - vec2(1.42, 0.), u = p + vec2(1.42, 0.);
  float moon = max(length(m) - .40, .335 - length(m - vec2(.200, .135)));
  float ray = 6.28319 / 8., a = (fract(atan(u.y, u.x) / ray + .5) - .5) * ray;
  vec2 q = length(u) * vec2(cos(a), sin(a));
  return min(moon, min(length(u) - .205, length(vec2(max(abs(q.x - .365) - .050, 0.), q.y)) - .034));
}
void main() {
  vec3 n = normalize(vNormal), gloss;
  float bottom = smoothstep(.40, .44, vPoint.y), d = marks(vPoint.xz);
  if (d < .06 && bottom > 0.) {
    const float E = .012;
    #define DEEP(q) smoothstep(.030, -.030, marks(q))
    vec2 slope = vec2(DEEP(vPoint.xz + vec2(E, 0.)) - DEEP(vPoint.xz - vec2(E, 0.)), DEEP(vPoint.xz + vec2(0., E)) - DEEP(vPoint.xz - vec2(0., E)));
    n = normalize(n - vec3(slope.x, 0., slope.y) * (.030 / (2. * E)) * -bottom);
  }
  vec3 paint = mix(vec3(.815, .888, .922), vec3(.144, .112, .745), uNight);
  paint = mix(paint, mix(paint * vec3(.735, .800, .875), paint * 1.55 + vec3(.10, .09, .12), uNight), smoothstep(fwidth(d) + .003, -fwidth(d) - .003, d) * bottom);
  vec3 c = paint * light(vPoint, n, 0., .45, mix(.05, .16, smoothstep(.1, .45, vPoint.y)), gloss) + gloss * .35;
  c += (paint * 1.3 + vec3(.22, .18, .14)) * pool(vPoint.xz, 1.) + paint * lamps(vPoint, n, .6) * 3.2 * uNight + paint * vec3(.34, .30, .52) * uNight * .55;
  color = vec4(develop(c), 1.);
}`;

/* ---- his body ------------------------------------------------------------- */

const BODY_VS = /* glsl */ `#version 300 es
layout(location = 0) in vec3 aPoint;
uniform vec4 uTurn, uPlace;  // the ball as it rolls: which way up, where, and how big
out vec3 vPoint, vBall;
${CAMERA}
${HEAD}
void main() {
  vBall = normalize(aPoint);
  vPoint = squash(spin(uTurn, shape(vBall) * uPlace.w) + uPlace.xyz);
  gl_Position = camera(vPoint);
}`;

const BODY_FS = /* glsl */ `#version 300 es
precision highp float;
${LIGHT}
${HEAD}
uniform vec4 uTurn;
in vec3 vPoint, vBall;
out vec4 color;
vec3 spin(vec4 q, vec3 v) { return v + 2. * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
/** 1 where d is below 0, with an edge as sharp as the screen can show. */
float inside(float d, float w) { w = clamp(w, .006, .2); return smoothstep(w, -w, d); }

/** His chest: rows of soft feathers over each other. How thick they are here, how brown, and how much light gets in. */
vec3 feathers(vec3 n, float edge) {
  vec3 all = vec3(0.);
  float left = 1.;
  for (int k = 0; k < 7 && left > .01; k++) {
    float row = -.352 - .116 * float(k), x = (fract(n.x / .196 + .5 * float(k & 1)) - .5) * .196, y = (row - n.z) / .128;
    float d = length(vec2(x / .112, y)), on = left * smoothstep(edge, -edge, (d - 1.) * .11);
    all += on * vec3(.024 * (1. - d * d * d * d) + .010 * y, smoothstep(.74, .90, d) * smoothstep(-.10, .45, y), 1. - .26 * smoothstep(.80, 1., d));
    left -= on;
  }
  return all + vec3(0., 0., .66 * left);
}
float thick(vec3 n, float edge) {
  float b = belly(n);
  return b > 0. ? 0. : smoothstep(0., -.05, b) * feathers(n, edge).x;
}
void main() {
  vec3 m = normalize(vBall), gloss;
  float w = follows(m), e = ear(m);
  vec3 n = turn(m, NECK, -uRoll * w);
  float edge = max(.006, .7 * length(fwidth(vBall)));

  // which way it faces, worked out from the shape itself, so it's smooth however few points the ball has
  vec3 a = normalize(cross(m, abs(m.x) < .9 ? vec3(1., 0., 0.) : vec3(0., 1., 0.))), b = cross(m, a);
  const float E = .005;
  vec3 at = shape(m), N = normalize(cross(shape(normalize(m + a * E)) - at, shape(normalize(m + b * E)) - at));
  if (dot(N, m) < 0.) N = -N;
  float bl = belly(n), fc = face(n), hw = e < 1.2 ? hollow(turn(m, NECK, -uRoll)) : 9., eye = eyes(n), skin = smoothstep(.86, 1.02, e);
  // his neck stretches them, and past a point they're only a smear
  float whole = 1. - smoothstep(.9, 2.6, abs(uRoll) * 4. * w * (1. - w));
  if (bl < 0.) {
    float h = thick(n, edge);
    vec2 slope = vec2(thick(turn(normalize(m + a * E), NECK, -uRoll * w), edge) - h, thick(turn(normalize(m + b * E), NECK, -uRoll * w), edge) - h) / (E * 1.2);
    slope = clamp(slope, -1.1, 1.1) * smoothstep(.05, .02, edge) * whole * skin;
    N = normalize(N - a * slope.x - b * slope.y);
  }
  N = normalize(spin(uTurn, N));

  // his colours, in clean shapes
  float inBelly = inside(bl, fwidth(bl)), inFace = inside(fc, fwidth(fc)), tip = (e - .44) * .4;
  vec3 q = bl < 0. ? feathers(n, edge) : vec3(0., 0., 1.), c = mix(BROWN, CREAM, inBelly);
  c = mix(c, vec3(.700, .400, .195), smoothstep(-.012, -.055, bl) * q.y * .92 * whole);
  if (n.y < 0.)
    for (int i = 0; i < 3; i++) {
      vec2 s = vec2(n.x - (float(i) - 1.) * .150, n.z - (i == 1 ? .872 : .842));
      c = mix(c, CREAM, .92 * smoothstep(edge, -edge, (length(vec2(s.x / (.026 * (1. - .55 * smoothstep(-.05, .07, s.y))), s.y / .060)) - 1.) * .03));
    }
  c = mix(c, BROWN * .5, smoothstep(.034, .012, fc) * smoothstep(-.004, .006, fc) * whole);
  c = mix(c, CREAM, inFace);
  c = mix(c, vec3(.905, .665, .430), .42 * smoothstep(.58, .37, eye) * inFace);
  for (int i = 0; i < 2; i++) c = mix(c, vec3(.93, .42, .34), .5 * smoothstep(.17, .05, angle(n, vec3(i == 0 ? -.5366 : .5366, -.8100, -.2379))) * inFace);
  c = mix(c, BROWN, smoothstep(1.02, .86, e));
  c = mix(c, DARK, inside(tip, fwidth(tip)));
  c = mix(c, vec3(.800, .455, .330), inside(hw * .33, edge));

  // the corners, where less light gets in
  float corners = (1. - .28 * smoothstep(.060, 0., fc) * step(0., fc) * whole * skin) * (1. - .38 * smoothstep(-.02, -.16, hw));
  corners *= mix(.72, 1., smoothstep(.27, .44, eye)) * mix(.12, 1., smoothstep(.29, .35, eye)) * mix(1., q.z, smoothstep(-.01, -.05, bl) * whole * skin);
  float fold = folds(w, e);
  if (fold > 0.) corners *= 1. - .5 * fold * (.5 - .5 * sin(5. * around(m)));

  vec3 lit = light(vPoint, N, .32, .50, .055, gloss);
  lit = mix(lit, dot(lit, vec3(.3, .5, .2)) * mix(vec3(1.05, .99, .90), vec3(.80, .95, 1.35), uNight), .40) + vec3(.070, .056, .040) * (1. - uNight);
  float rim = pow(clamp(1. - dot(N, YOU), 0., 1.), 2.8);
  c = c * (lit + lamps(vPoint, N, .95) * 1.5) * corners + (c * .75 + .02) * (sunColor() * .116 + skyColor() * mix(.22, 1., uNight)) * rim + gloss * .42;
  color = vec4(develop(c), 1.);
}`;

/* ---- everything he wears and holds ---------------------------------------- */

const KIND = { plain: 0, wing: 1, lid: 2, mask: 3, strap: 4, feather: 5 } as const;
const BONES = 26;

const KIT_VS = /* glsl */ `#version 300 es
layout(location = 0) in vec3 aPoint;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec4 aColor;
layout(location = 3) in vec3 aMore;
layout(location = 4) in vec2 aPart;  // which bone moves it, and what kind of thing it is
uniform vec4 uBones[${BONES * 2}];
uniform vec3 uLids;    // from above, from below, and how cross
uniform float uLifted; // how far the mask is up
out vec3 vPoint, vNormal, vMore;
out vec4 vColor;
flat out int vKind;
${CAMERA}
void main() {
  int bone = int(aPart.x + .5) * 2;
  vec4 q = uBones[bone], at = uBones[bone + 1];
  vec3 p = aPoint, n = aNormal;
  vKind = int(aPart.y + .5);
  vMore = aMore;
  vColor = aColor;
  if (vKind == ${KIND.lid}) {
    // a lid goes from its edge to the back of the eye
    float tilt = uLids.z * aMore.z, top = mix(1.75, -1.15, uLids.x) + tilt * p.x, bottom = mix(-1.75, -.25, uLids.y) + .4 * tilt * p.x;
    float edge = aMore.x > 0. ? top : bottom, a = mix(edge, aMore.x * 3.05, aMore.y), thin = sqrt(max(1. - p.x * p.x, 0.));
    p = n = vec3(p.x, -cos(a) * thin, sin(a) * thin);
    vMore = vec3(abs(a - edge), a - top, p.x);
  }
  if (vKind == ${KIND.strap}) {
    // the strap stays round the back of his head while the mask goes up
    float c = cos(uLifted), s = sin(uLifted), l = min(aMore.x, 6.28319 - aMore.x), t = (l - .90) / 2.24159, side = aMore.x > 3.14159 ? -1. : 1., v = aMore.y - .035;
    vec3 from = vec3(sin(.90), -cos(.90) * c, cos(.90) * s);
    float across = mix(atan(from.x, -from.y), 3.14159, t), up = mix(asin(from.z) + .035 * c, .035 + .30 * uLifted, smoothstep(0., 1., t)) + v * mix(1., .8, clamp(uLifted, 0., 1.));
    vec3 d = vec3(side * sin(across) * cos(up), -cos(across) * cos(up), sin(up));
    d = vec3(d.x, d.y * c - d.z * s, d.y * s + d.z * c);
    p = d * aPoint.x;
    n = normalize(d + vec3(0., 0., v * 8.));
  }
  p = spin(q, p * at.w) + at.xyz;
  vPoint = vKind == ${KIND.feather} ? p : squash(p);
  vNormal = spin(q, n);
  gl_Position = camera(vPoint);
}`;

const KIT_FS = /* glsl */ `#version 300 es
precision highp float;
${LIGHT}
in vec3 vPoint, vNormal, vMore;
in vec4 vColor;
flat in int vKind;
out vec4 color;
float segment(vec2 p, vec2 a, vec2 b) { vec2 q = p - a, d = b - a; return length(q - d * clamp(dot(q, d) / dot(d, d), 0., 1.)); }
/** How far from a stitch: two closed eyes with their lashes, sewn on. */
float lashes(vec2 p) {
  const float WIDE = .200;
  vec2 q = vec2(abs(p.x) - .385, p.y - .035);
  float t = clamp(q.x / WIDE, -1., 1.), d = length(vec2(max(abs(q.x) - WIDE, 0.), q.y + .100 * (1. - t * t) - .020)) * (.80 + .2 * abs(t));
  for (int i = 0; i < 5; i++) {
    float a = (float(i) - 2.) * .40, s = sin(a * 1.15);
    vec2 root = vec2(s * WIDE * .98, -.100 * (1. - s * s) + .020);
    d = min(d, segment(q, root, root + normalize(vec2(sin(a) * .95, -1.)) * .090));
  }
  return d;
}
void main() {
  vec3 n = normalize(vNormal), c = vColor.rgb, gloss, px = dFdx(vPoint), py = dFdy(vPoint);
  float h = 0., sewn = 0.;
  if (vKind == ${KIND.mask}) {
    float d = lashes(vMore.xy), w = max(fwidth(vMore.x), .0035);
    sewn = smoothstep(.018 + w, .018 - w, d);
    h = .0035 * sin(vMore.y * 30. + 4. * clouds(vMore.xy * 5.)) * clouds(vMore.xy * 4. + 3.) - .018 * smoothstep(.05, 0., d);
  } else if (vKind == ${KIND.strap}) h = .006 * sin(vMore.x * 64.);
  if (vKind == ${KIND.mask} || vKind == ${KIND.strap}) {
    vec3 r1 = cross(py, n), r2 = cross(n, px);
    float d = dot(px, r1);
    n = normalize(abs(d) * n - sign(d) * (dFdx(h) * r1 + dFdy(h) * r2));
    c = mix(c, vec3(.97, .94, .92), sewn);
    // satin: it catches the light where it curves away
    vec3 lit = light(vPoint, n, .18, .34, .045, gloss);
    float sheen = pow(1. - pow(clamp(1. - abs(dot(n, normalize(vec3(.1, -.55, .83)))), 0., 1.), 2.), 6.);
    c = c * (lit + lamps(vPoint, n, .4)) + gloss * mix(.9, .3, sewn) + c * skyColor() * .35 * pow(clamp(1. - dot(n, YOU), 0., 1.), 2.5) + c * sunColor() * .255 * sheen;
    color = vec4(develop(c), 1.);
    return;
  }
  float wrap = .18, rough = .38, close = .35, night = uNight;
  if (vKind == ${KIND.lid}) {
    c = mix(c, vec3(.050, .020, .010), smoothstep(.085, .060, vMore.x));
    c *= 1. - .42 * smoothstep(.045, 0., abs(vMore.y - .30)) * smoothstep(1., .80, abs(vMore.z));
    wrap = .30, rough = .6, close = .5, night = 0.;
  } else if (vKind == ${KIND.wing}) {
    c = mix(c, vec3(.665, .372, .178), smoothstep(-.35, -.92, vMore.y) * vMore.z);
    c *= 1. - .30 * exp(-vMore.x * vMore.x * 260.) * smoothstep(.75, .2, vMore.y) * vMore.z;
  } else if (vKind == ${KIND.feather}) {
    c = mix(vec3(.955, .845, .675), c, smoothstep(-.55, .15, vMore.y));
    c = mix(c, vec3(.95, .82, .62), exp(-vMore.x * vMore.x * 900.) * .8);
  }
  vec3 lit = light(vPoint, n, wrap, rough, .045, gloss);
  c = c * (lit + lamps(vPoint, n, close) + night * vec3(.16, .13, .10)) + gloss * vColor.a + c * skyColor() * .10 * pow(clamp(1. - dot(n, YOU), 0., 1.), 3.);
  color = vec4(develop(c), 1.);
}`;

/* ---- his eyes ------------------------------------------------------------- */

const EYE_VS = /* glsl */ `#version 300 es
layout(location = 0) in vec3 aPoint;
uniform vec4 uTurn, uPlace;
uniform vec3 uGaze;
out vec3 vPoint, vNormal, vBall, vGaze;
${CAMERA}
void main() {
  vBall = aPoint;
  vNormal = spin(uTurn, aPoint);
  vGaze = spin(uTurn, uGaze);
  vPoint = squash(vNormal * uPlace.w + uPlace.xyz);
  gl_Position = camera(vPoint);
}`;

const EYE_FS = /* glsl */ `#version 300 es
precision highp float;
${LIGHT}
uniform vec3 uGaze;
uniform float uPupil;
in vec3 vPoint, vNormal, vBall, vGaze;
out vec4 color;
void main() {
  const float IRIS = 1.18;
  vec3 n = normalize(vNormal), l = normalize(vBall), gaze = normalize(vGaze), gloss;
  float a = acos(clamp(dot(l, uGaze), -1., 1.)), pupil = mix(.13, .80, uPupil), k = clamp((a - pupil) / (IRIS - pupil), 0., 1.), soft = max(.018, fwidth(a) * .8);
  vec3 off = l - uGaze * dot(l, uGaze);
  float around = atan(off.z, off.x), low = smoothstep(-.1, .7, -off.z);
  // the iris: threads of amber, lighter where the light has gone through it
  vec3 iris = mix(vec3(1., .610, .050), vec3(.930, .235, .012), smoothstep(.10, .95, k));
  iris *= (.74 + .50 * clouds(vec2(around * 11. + 40., a * 7.)) + .22 * clouds(vec2(around * 29. + 99., a * 3.))) * mix(.78, 1.30, low);
  iris = mix(iris, vec3(1., .80, .22), .55 * smoothstep(.22, 0., abs(k - .10)));
  float black = smoothstep(pupil + soft, pupil - soft, a);
  vec3 c = mix(mix(iris, vec3(.045, .016, .007), smoothstep(.80, 1.05, k)), vec3(.0035, .0035, .0045), black);
  float shade = mix(.55, 1., smoothstep(.75, .15, l.z)) * mix(.55, 1., smoothstep(.45, .80, -l.y));
  c *= light(vPoint, n, .35, .24, .045, gloss) * shade + .10;
  c += uGlow * ((1. - black) * (iris * mix(1.9, 1.2, k) + vec3(.55, .34, .06) * smoothstep(.55, 0., k)) * (1. - smoothstep(.80, 1.02, k)) + black * vec3(.050, .022, .004)) + gloss * .25;
  float wide = smoothstep(.1, .5, uPupil);
  c = mix(c, vec3(mix(1.15, 1.25, uNight)), smoothstep(mix(.965, .925, wide), mix(.975, .940, wide), dot(n, normalize(gaze + vec3(-.36, 0., .42)))));
  c = mix(c, vec3(.95), smoothstep(.988, .992, dot(n, normalize(gaze + vec3(.30, 0., .20)))) * .85);
  c += vec3(.80, .52, .16) * smoothstep(.55, .98, k) * (1. - smoothstep(.96, 1.02, k)) * low * (1. - black) * mix(.30, .10, uNight);
  color = vec4(develop(c), 1.);
}`;

/* -------------------------------------------------------------------------- */
/*  Talking to the graphics chip                                              */
/* -------------------------------------------------------------------------- */

interface Shader {
  p: WebGLProgram;
  at: (name: string) => WebGLUniformLocation | null;
}
function program(gl: WebGL2RenderingContext, vs: string, fs: string): Shader {
  const p = gl.createProgram()!;
  for (const [type, source] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(p, shader);
  }
  gl.linkProgram(p);
  const known = new Map<string, WebGLUniformLocation | null>();
  return {
    p,
    at(name) {
      if (!known.has(name)) known.set(name, gl.getUniformLocation(p, name));
      return known.get(name)!;
    },
  };
}
const compile = (gl: WebGL2RenderingContext) => ({
  castPill: program(gl, PILL_VS, CAST_FS),
  castBody: program(gl, BODY_VS, CAST_FS),
  castKit: program(gl, KIT_VS, CAST_FS),
  shade: program(gl, PAGE_VS, SHADE_FS),
  pill: program(gl, PILL_VS, PILL_FS),
  body: program(gl, BODY_VS, BODY_FS),
  kit: program(gl, KIT_VS, KIT_FS),
  eye: program(gl, EYE_VS, EYE_FS),
  glow: program(gl, PAGE_VS, GLOW_FS),
});

interface Shape {
  verts: number[];
  /** Numbers per attribute. */
  layout: number[];
  index: number[];
}
/** Puts a shape on the graphics chip and gives back a way to draw it. */
function upload(gl: WebGL2RenderingContext, { verts, layout, index }: Shape) {
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(verts), gl.STATIC_DRAW);
  const stride = layout.reduce((a, b) => a + b, 0) * 4;
  let offset = 0;
  layout.forEach((size, i) => {
    gl.enableVertexAttribArray(i);
    gl.vertexAttribPointer(i, size, gl.FLOAT, false, stride, offset);
    offset += size * 4;
  });
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(index), gl.STATIC_DRAW);
  gl.bindVertexArray(null);
  return () => {
    gl.bindVertexArray(vao);
    gl.drawElements(gl.TRIANGLES, index.length, gl.UNSIGNED_SHORT, 0);
  };
}

/* -------------------------------------------------------------------------- */
/*  Shapes                                                                    */
/* -------------------------------------------------------------------------- */

/** Triangles for a grid of (w + 1) x (h + 1) points. */
function gridIndex(w: number, h: number, from = 0) {
  const out: number[] = [];
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      const a = from + j * (w + 1) + i;
      out.push(a, a + 1, a + w + 1, a + 1, a + w + 2, a + w + 1);
    }
  return out;
}

/** A ball made from the six sides of a cube, so its points are spread evenly. */
function ballShape(n: number): Shape {
  const verts: number[] = [];
  const index: number[] = [];
  const sides: ((u: number, v: number) => Vec3)[] = [
    (u, v) => [1, u, v], (u, v) => [-1, v, u], (u, v) => [v, 1, u], (u, v) => [u, -1, v], (u, v) => [u, v, 1], (u, v) => [v, u, -1],
  ];
  const even = (i: number) => Math.tan((((i / n) * 2 - 1) * PI) / 4);
  sides.forEach((side, k) => {
    for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) verts.push(...normalize(side(even(i), even(j))));
    index.push(...gridIndex(n, n, k * (n + 1) ** 2));
  });
  return { verts, layout: [3], index };
}

/** The pill: a soft lip, a wall, and a floor that curves up into it. */
function pillShape(): Shape {
  const { half, radius, depth, lip } = PILL;
  const ring: [number, number, number][] = [];
  for (const side of [1, -1])
    for (let i = 0; i <= 40; i++) {
      const a = (PI * i) / 40 - (side * PI) / 2;
      ring.push([side * half, cos(a), sin(a)]);
    }
  const cut: [number, number, number, number][] = [];
  for (let i = 0; i <= 8; i++) {
    const t = ((i / 8) * PI) / 2;
    cut.push([radius + lip - lip * sin(t), lip - lip * cos(t), -sin(t), -cos(t)]);
  }
  const curve = 0.34;
  for (let i = 0; i <= 10; i++) {
    const t = ((i / 10) * PI) / 2;
    cut.push([radius - curve + curve * cos(t), depth - curve + curve * sin(t), -cos(t), -sin(t)]);
  }
  cut.push([0, depth, 0, -1]);
  const verts: number[] = [];
  for (const [r, y, out, up] of cut) for (const [x, c, s] of [...ring, ring[0]!]) verts.push(x + r * c, y, r * s, out * c, up, out * s);
  return { verts, layout: [3, 3], index: gridIndex(ring.length, cut.length - 1) };
}

/** Which bone moves what. */
const BONE = { head: 0, rims: 1, mask: 2, beak: 3, jaw: 4, mouth: 5, tuft: 6, eyes: 7, toes: 9, wings: 15, long: 17, lost: 23 };
const LOST = 3;

/** Points round his head, for the mask: how far round, how high, and how far out. */
const onHead = (l: number, up: number, r: number): Vec3 => [sin(l) * cos(up) * r, -cos(l) * cos(up) * r, sin(up) * r];
const MASK_OUT = R + 0.048;
const maskTop = (l: number) => 0.345 * sqrt(max(1 - (abs(l) / 1.04) ** 3.2, 0));
const maskLow = (l: number) => -maskTop(l) * (1 - 0.4 * exp((-l * l) / 0.022));
/** The mask itself, u and v from -1 to 1: two soft pads and a dip for the beak. */
function onMask(u: number, v: number, extra = 0): { p: Vec3; l: number; up: number } {
  const l = 1.04 * sin((u * PI) / 2) * 0.9999;
  const up = 0.035 + mix(maskLow(l), maskTop(l), (sin((v * PI) / 2) + 1) / 2);
  const soft = sqrt(clamp(1 - v * v)) * clamp(1 - u * u) ** 0.35;
  return { p: onHead(l, up, MASK_OUT + 0.105 * soft * (1 - 0.45 * exp((-l * l) / 0.012)) + extra), l, up };
}

/** Everything that isn't the ball, in one shape. Every point knows which bone it belongs to. */
function kitShape(): Shape {
  const verts: number[] = [];
  const index: number[] = [];
  const size = 15;
  const point = (p: Vec3, n: Vec3, color: Vec3, gloss: number, more: Vec3, bone: number, kind: number) => verts.push(...p, ...n, ...color, gloss, ...more, bone, kind);
  const grid = (across: number, along: number, each: (u: number, v: number) => void) => {
    index.push(...gridIndex(across, along, verts.length / size));
    for (let j = 0; j <= along; j++) for (let i = 0; i <= across; i++) each(i / across, j / along);
  };

  interface Look {
    color: Vec3 | ((u: number) => Vec3);
    gloss: number;
    bone: number;
  }
  /** A bent tube with round ends, or a ring. */
  function tube(at: (u: number) => Vec3, radius: (u: number) => number, along: number, sides: number, { color, gloss, bone }: Look, closed = false) {
    let side: Vec3 = [1, 0, 0];
    const rings: { p: Vec3; r: number; a: Vec3; b: Vec3; t: Vec3; lean: number }[] = [];
    for (let i = 0; i <= along; i++) {
      const u = i / along;
      const e = 0.002;
      const [u0, u1] = closed ? [u - e, u + e] : [max(0, u - e), min(1, u + e)];
      const way = sub(at(u1), at(u0));
      const t = normalize(way);
      if (abs(dot(side, t)) > 0.95) side = abs(t[2]) < 0.9 ? [0, 0, 1] : [0, 1, 0];
      const a = normalize(add(side, t, -dot(side, t)));
      side = a;
      rings.push({ p: at(u), r: radius(u), a, b: cross(t, a), t, lean: (radius(u1) - radius(u0)) / (Math.hypot(...way) || 1) });
    }
    if (!closed) {
      const [first, last] = [rings[0]!, rings[along]!];
      for (const [ring, way] of [[first, -1], [last, 1]] as const) {
        const caps = [0.5, 0.87, 1].map((k) => ({ ...ring, p: add(ring.p, ring.t, way * ring.r * k), r: ring.r * sqrt(max(0, 1 - k * k)), lean: (-way * k) / sqrt(max(0.02, 1 - k * k)) }));
        if (way < 0) rings.unshift(...caps.reverse());
        else rings.push(...caps);
      }
    }
    const count = rings.length - 1;
    grid(sides, count, (s, k) => {
      const ring = rings[Math.round(k * count)]!;
      const out = add(scale(ring.a, cos(s * TAU)), ring.b, sin(s * TAU));
      point(add(ring.p, out, ring.r), normalize(add(out, ring.t, -ring.lean)), typeof color === "function" ? color(k) : color, gloss, [0, 0, 0], bone, KIND.plain);
    });
  }
  /** A ball, pressed and turned. */
  function ball(at: Vec3, turn: Quat, half: Vec3, detail: number, { color, gloss, bone }: Look, kind: number = KIND.plain, tip = 0) {
    grid(detail, Math.round(detail * 0.7), (u, v) => {
      const l: Vec3 = [sin(v * PI) * cos(u * TAU), sin(v * PI) * sin(u * TAU), cos(v * PI)];
      const p: Vec3 = [l[0] * half[0], l[1] * half[1], l[2] * half[2]];
      if (kind === KIND.feather) {
        p[0] *= 1 - 0.42 * l[2] * abs(l[2]) - 0.12 * l[2];
        p[1] += 1.3 * half[1] * l[2] * l[2];
      }
      const n = normalize([l[0] / half[0], l[1] / half[1], l[2] / half[2]]);
      point(add(rotate(turn, p), at), rotate(turn, n), typeof color === "function" ? color(v) : color, gloss, [l[0], l[2], tip], bone, kind);
    });
  }
  /** From his face: to the side, forward and up. */
  const ahead = (x: number, out: number, up: number): Vec3 => add(add([x, 0, 0], FACE, out), TOP, up);
  const [brown, dark]: Vec3[] = [[0.4, 0.186, 0.08], [0.15, 0.062, 0.028]];

  // dark rims round the eyes
  for (const eye of EYES) {
    const x = normalize(cross(eye, TOP));
    const y = cross(x, eye);
    tube((u) => add(add(scale(eye, 1.205), x, 0.366 * cos(u * TAU)), y, 0.366 * sin(u * TAU)), () => 0.03, 44, 8, { color: [0.06, 0.024, 0.011], gloss: 0.16, bone: BONE.rims }, true);
  }
  // the beak: a small hook with nostrils, and a lower half that drops when he hoots
  const beakAt = (u: number) => ahead(0, R - 0.01 + 0.255 * sin((min(u * 1.25, 1) * PI) / 2) - 0.1 * max(u - 0.55, 0), -0.105 - (0.3 * u + 0.02 * u * u));
  const beak0 = beakAt(0);
  tube((u) => sub(beakAt(u), beak0), (u) => 0.108 * max(1 - u, 0) ** 0.62 + 0.01, 26, 14, { color: (u) => mix3([0.98, 0.5, 0.1], [0.86, 0.34, 0.05], smooth(u, 0.55, 1)), gloss: 0.55, bone: BONE.beak });
  for (const e of [-1, 1]) ball(sub(ahead(e * 0.052, R + 0.165, -0.205), beak0), qmul(NODDED, qaxis(0, 1, 0, e * 0.35)), [0.0125, 0.014, 0.026], 8, { color: [0.3, 0.09, 0.012], gloss: 0.2, bone: BONE.beak });
  const jawAt = (u: number) => ahead(0, R + 0.03 + 0.12 * sin((min(u * 1.5, 1) * PI) / 2), -0.285 - 0.09 * u);
  tube((u) => sub(jawAt(u), jawAt(0)), (u) => 0.066 * max(1 - u, 0) ** 0.6 + 0.01, 14, 12, { color: [0.8, 0.33, 0.055], gloss: 0.4, bone: BONE.jaw });
  ball([0, 0, 0], NODDED, [0.092, 0.095, 0.135], 16, { color: [0.075, 0.01, 0.01], gloss: 0.15, bone: BONE.mouth });
  ball(sub(ahead(0, 0.047, -0.06), [0, 0, 0]), NODDED, [0.05, 0.06, 0.05], 12, { color: [0.86, 0.2, 0.2], gloss: 0.4, bone: BONE.mouth });
  // a small tuft on his crown
  for (const k of [-1, 0, 1]) {
    const long = k ? 0.15 : 0.215;
    tube((u) => [k * 0.05 + u * k * 0.105 + u * u * (k ? k * 0.05 : 0.045), 0, long * u - (k ? 0.03 : 0) * u * u], (u) => 0.047 * sqrt(max(1 - u ** 2.6, 0)) + 0.012, 12, 10, { color: (u) => mix3(brown!, dark!, smooth(u, 0.25, 0.6)), gloss: 0.3, bone: BONE.tuft });
  }
  // toes, holding on to the edge of the switch
  [-1, 1].forEach((e, foot) =>
    [-1, 0, 1].forEach((k, toe) => {
      const x = e * 0.4 + k * 0.155;
      const bone = BONE.toes + foot * 3 + toe;
      const bends: Vec3[] = [[x - k * 0.08, -0.6, -1.02], [x - k * 0.04, -0.72, -1.14], [x + k * 0.01, -0.8, -1.26], [x + k * 0.04, -0.76, -1.36], [x + k * 0.055, -0.66, -1.4]];
      const root = toeRoot(foot, toe);
      const along = (u: number): Vec3 => {
        const at = u * (bends.length - 1);
        const j = min(Math.floor(at), bends.length - 2);
        const d = at - j;
        const [a, b, c, h] = [bends[max(j - 1, 0)]!, bends[j]!, bends[j + 1]!, bends[min(j + 2, bends.length - 1)]!];
        const p = [0, 1, 2].map((m) => 0.5 * (2 * b[m]! + (c[m]! - a[m]!) * d + (2 * a[m]! - 5 * b[m]! + 4 * c[m]! - h[m]!) * d * d + (3 * b[m]! - a[m]! - 3 * c[m]! + h[m]!) * d ** 3)) as Vec3;
        return sub(p, [0, OUT, 0.055]);
      };
      tube((u) => sub(along(u), root), (u) => 0.082 + 0.024 * smooth(u, 0.35, 0.95) + 0.0065 * cos(u * 26), 20, 12, { color: [1, 0.5, 0.1], gloss: 0.38, bone });
      tube((u) => sub([x + k * (0.055 + 0.018 * u), -0.715 - 0.07 * u - OUT, -1.48 - 0.105 * u + 0.02 * u * u], root), (u) => 0.056 * sqrt(max(1 - u ** 1.7, 0)) + 0.01, 8, 10, { color: [0.115, 0.05, 0.026], gloss: 0.6, bone });
    }),
  );
  // wings: a shoulder, a row of short feathers and three long ones
  for (const i of [0, 1]) {
    const bone = BONE.wings + i;
    ball([0, 0, 0.09], NONE, [0.285, 0.15, 0.385], 22, { color: [0.235, 0.1, 0.042], gloss: 0.34, bone }, KIND.wing);
    for (const j of [-1, 0, 1]) {
      ball([j * 0.15, -0.058 + 0.03 * abs(j), j ? -0.055 : -0.09], qaxis(0, 1, 0, -j * 0.1), [0.092, 0.098, 0.155], 18, { color: [0.29, 0.128, 0.054], gloss: 0.34, bone }, KIND.wing, 0.85);
      ball([0, 0, 0], NONE, [0.105, 0.092, 0.255], 18, { color: [0.205, 0.086, 0.036], gloss: 0.34, bone: BONE.long + i * 3 + j + 1 }, KIND.wing, 1);
    }
  }
  for (let i = 0; i < LOST; i++) ball([0, 0, 0], NONE, [0.125, 0.03, 0.27], 20, { color: i === 1 ? [0.235, 0.1, 0.042] : brown!, gloss: 0.25, bone: BONE.lost + i }, KIND.feather);
  // eyelids: the shader closes them
  EYES.forEach((_, i) => {
    for (const lid of [1, -1]) grid(24, 12, (u, v) => point([sin(((u * 2 - 1) * PI) / 2), 0, 0], [0, -1, 0], brown!, 0.15, [lid, v * v, i ? 1 : -1], BONE.eyes + i, KIND.lid));
  });

  // the sleep mask: two pads, piping, stitches, and a strap
  const satin: Vec3 = [0.807, 0.191, 0.262];
  grid(80, 28, (s, t) => {
    const [u, v] = [s * 2 - 1, t * 2 - 1];
    const e = 0.001;
    const { p, l, up } = onMask(u, v);
    const n = cross(sub(onMask(min(u + e, 1), v).p, onMask(max(u - e, -1), v).p), sub(onMask(u, min(v + e, 1)).p, onMask(u, max(v - e, -1)).p));
    const out = Math.hypot(...n) < 1e-9 ? normalize(p) : normalize(n);
    point(p, dot(out, p) < 0 ? scale(out, -1) : out, satin, 0.4, [l, up, 0], BONE.mask, KIND.mask);
  });
  const rim = (u: number): Vec3 => {
    const back = (((u % 1) + 1) % 1) * 2;
    const l = (back < 1 ? 1 : -1) * 1.04 * sin((((back % 1) * 2 - 1) * PI) / 2) * 0.9999;
    return onHead(l, 0.035 + (back < 1 ? maskTop(l) : maskLow(l)), MASK_OUT + 0.012);
  };
  tube(rim, () => 0.0235, 132, 7, { color: [0.95, 0.9, 0.88], gloss: 0.25, bone: BONE.mask }, true);
  const seam: Vec3[] = [];
  const [su, sv] = [0.9, 0.7];
  for (let i = 0; i <= 300; i++) seam.push(onMask(mix(-su, su, i / 300), sv, 0.004).p);
  for (let i = 1; i < 60; i++) seam.push(onMask(su + 0.012 * sin((i / 60) * PI), mix(sv, -sv, i / 60), 0.004).p);
  for (let i = 0; i <= 300; i++) seam.push(onMask(mix(su, -su, i / 300), -sv, 0.004).p);
  for (let i = 1; i <= 60; i++) seam.push(onMask(-su - 0.012 * sin((i / 60) * PI), mix(-sv, sv, i / 60), 0.004).p);
  const gone = [0];
  for (let i = 1; i < seam.length; i++) gone.push(gone[i - 1]! + Math.hypot(...sub(seam[i]!, seam[i - 1]!)));
  const long = gone[gone.length - 1]!;
  const stitches = Math.round(long / 0.092);
  let from = 1;
  const sewn = (s: number) => {
    while (from < seam.length - 1 && gone[from]! < s) from++;
    return mix3(seam[from - 1]!, seam[from]!, clamp((s - gone[from - 1]!) / (gone[from]! - gone[from - 1]! || 1)));
  };
  for (let i = 0; i < stitches; i++) {
    const [a, b, c] = [0.02, 0.047, 0.074].map((s) => sewn((i * long) / stitches + s)) as [Vec3, Vec3, Vec3];
    tube((u) => (u < 0.5 ? mix3(a, b, u * 2) : mix3(b, c, u * 2 - 1)), () => 0.0088, 2, 5, { color: [1, 0.8, 0.8], gloss: 0.15, bone: BONE.mask });
  }
  grid(64, 6, (u, t) => {
    const v = t * 2 - 1;
    const l = 0.9 + (TAU - 1.8) * u;
    const r = MASK_OUT + 0.018 + 0.022 * sqrt(1 - v * v);
    point([r, 0, 0], [0, -1, 0], satin, 0.4, [l, 0.035 + 0.078 * v, 1], BONE.mask, KIND.strap);
  });
  return { verts, layout: [3, 3, 4, 3, 2], index };
}
/** Where a toe starts, from the middle of the ball. */
const toeRoot = (foot: number, toe: number): Vec3 => [(foot * 2 - 1) * 0.4 + (toe - 1) * 0.075, -0.6 - OUT, -1.075];

/* -------------------------------------------------------------------------- */
/*  The owl                                                                   */
/* -------------------------------------------------------------------------- */

/** The lights' maps: the sun's on the left, the sky's four on the right. */
const tileOf = (i: number, w: number, h: number): [number, number, number, number] => (i === 0 ? [0, 0, w / 2, h] : [w / 2 + (((i - 1) & 1) * w) / 4, (((i - 1) >> 1) * h) / 2, w / 4, h / 2]);

/**
 * Puts him on a button. Null when the browser can't, so you can show a plain
 * knob. He's made when he's about to be seen, and his shaders compile in the
 * background, so he never holds up the page he's on.
 */
export function createOwl(button: HTMLElement, options: OwlOptions): Owl | null {
  const canvas = document.createElement("canvas");
  canvas.setAttribute("aria-hidden", "true");
  const gl = canvas.getContext("webgl2", { alpha: true, antialias: true, premultipliedAlpha: true, powerPreference: "high-performance" });
  if (!gl) return null;
  canvas.addEventListener("webglcontextlost", options.onLost);

  let owl: Owl | null = null;
  let dark = options.dark;
  let later = 0;
  const near = new IntersectionObserver(
    (entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      near.disconnect();
      const background = gl.getExtension("KHR_parallel_shader_compile");
      const shaders = compile(gl);
      const start = () => {
        if (background && Object.values(shaders).some(({ p }) => !gl.getProgramParameter(p, background.COMPLETION_STATUS_KHR))) {
          later = window.setTimeout(start, 16);
          return;
        }
        if (Object.values(shaders).some(({ p }) => !gl.getProgramParameter(p, gl.LINK_STATUS))) return options.onLost();
        owl = build(button, canvas, gl, shaders, { ...options, dark });
      };
      start();
    },
    { rootMargin: "100%" },
  );
  near.observe(button);

  return {
    set(to) {
      dark = to;
      owl?.set(to);
    },
    press: (down) => owl?.press(down),
    destroy() {
      near.disconnect();
      clearTimeout(later);
      owl?.destroy();
      canvas.removeEventListener("webglcontextlost", options.onLost);
      canvas.remove();
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    },
  };
}

function build(button: HTMLElement, canvas: HTMLCanvasElement, gl: WebGL2RenderingContext, shaders: ReturnType<typeof compile>, options: OwlOptions): Owl {
  const { size, still, onLight } = options;
  const roam = options.roam ?? size * 1.75;
  canvas.style.cssText = `position:${roam === "page" ? "fixed" : "absolute"};left:0;top:0;pointer-events:none;max-width:none;z-index:2147483000;opacity:${still ? 1 : 0};transition:opacity .3s`;
  const acting = createActing({ dark: options.dark, still, onCue: options.onCue });

  /* ---- what he's made of ---- */
  const pill = upload(gl, pillShape());
  const body = upload(gl, ballShape(size < 60 ? 32 : size < 120 ? 48 : 72));
  const rough = upload(gl, ballShape(26)); // enough of him for a shadow
  const kit = upload(gl, kitShape());
  const eyeball = upload(gl, ballShape(14));
  const page = upload(gl, { verts: [0, 0, 1, 0, 0, 1, 1, 1], layout: [2], index: [0, 1, 2, 1, 3, 2] });

  const [mapW, mapH] = size < 80 ? [1024, 384] : size < 160 ? [2048, 768] : [2560, 960];
  const shadows = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, shadows);
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, mapW, mapH);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
  const shadowBuffer = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, shadowBuffer);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, shadows, 0);
  gl.drawBuffers([gl.NONE]);
  // a mat3 is three columns: right, up and towards the light
  const lights = LIGHTS.map((light) => new Float32Array(light.flat()));
  const allLights = new Float32Array(LIGHTS.flat(2));

  /* ---- where the canvas is ---- */
  const unit = size / TALL; // CSS pixels in one of his units
  let [halfW, halfH, offX, offY] = [1, 1, 0, 0];
  let ends: [number, number, number, number] = [0, 0, 0, 0]; // where his light fades out: left, bottom, right, top
  // a bit sharper than an ordinary screen needs, so his edges are clean there too
  let sharpness = clamp(window.devicePixelRatio || 1, 1.5, 2);

  function place() {
    const b = button.getBoundingClientRect();
    let [left, top, width, height] = [0, 0, document.documentElement.clientWidth, window.innerHeight];
    if (typeof roam === "number") {
      // never past the sides or the end of the page, or it would get longer
      const sheet = document.body.getBoundingClientRect();
      [left, top] = [max(b.left - roam, 0), max(b.top - roam, min(sheet.top, 0))];
      width = min(b.right + roam, width) - left;
      height = min(b.bottom + roam, max(sheet.bottom, height)) - top;
    } else if (roam !== "page") {
      const r = roam.getBoundingClientRect();
      [left, top, width, height] = [r.left, r.top, r.width, r.height];
    }
    if (roam !== "page") {
      canvas.style.left = `${left - b.left}px`;
      canvas.style.top = `${top - b.top}px`;
    }
    halfW = width / 2 / unit;
    halfH = height / 2 / unit;
    offX = (b.left + b.width / 2 - left - width / 2) / unit;
    offY = -(b.top + b.height / 2 - top - height / 2) / unit;
    const [x0, z0, x1, z1] = [-halfW - offX, -halfH - offY, halfW - offX, halfH - offY];
    // at the edge of the window it doesn't fade, it just goes off the screen
    if (typeof roam === "number") {
      const [x, z] = [(b.width / 2 + roam) / unit, (b.height / 2 + roam) / unit];
      ends = [-x, -z, x, z];
    } else ends = roam === "page" ? [x0 - 3, z0 - 3, x1 + 3, z1 + 3] : [x0, z0, x1, z1];
    // his light lands with room for the glow round it, or at least where you can see it
    const reach = (edge: number, seen: number, least: number) => min(seen - 0.6, max(edge - 2.2, least));
    acting.within({ left: -reach(-ends[0], -x0, 3.2), bottom: -reach(-ends[1], -z0, 1.9), right: reach(ends[2], x1, 3.2), top: reach(ends[3], z1, 1.9) });
    // sharp, but not more than a big screen can keep up with
    const sharp = min(sharpness, sqrt(5e6 / max(1, width * height)));
    const [w, h] = [max(1, Math.round(width * sharp)), max(1, Math.round(height * sharp))];
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
    }
  }

  /* ---- a pose, as bones ---- */
  const bones = new Float32Array(BONES * 8);
  const setBone = (i: number, turn: Quat, at: Vec3, s: number) => {
    bones.set(turn, i * 8);
    bones.set(at, i * 8 + 4);
    bones[i * 8 + 7] = s;
  };

  function skeleton(pose: Pose) {
    const big = pose.puff * BIG;
    const rolled = qaxis(0, 1, 0, pose.spin);
    const at: Vec3 = [pose.x, OUT - (pose.puff - 1) * 0.5, pose.z + 0.035 + (pose.puff - 1) * 0.75];
    const lean = Math.hypot(...pose.tilt);
    const leanAxis: Vec3 = lean ? normalize([-pose.tilt[1], 0, pose.tilt[0]]) : [0, 0, 1];
    const head = qmul(qmul(rolled, qaxis(...leanAxis, lean)), qaxis(...NECK, pose.roll));
    const facing = qmul(head, NODDED);
    const back: Quat = [-facing[0], -facing[1], -facing[2], facing[3]];
    const onto = (turn: Quat, v: Vec3) => add(at, rotate(turn, v), big);
    const { hoot } = pose;

    setBone(BONE.head, head, at, big);
    // everything round his eyes hides under the mask
    setBone(BONE.rims, head, at, big * mix(0.9, 1, smooth(pose.mask, 0.1, 0.5)));
    setBone(BONE.mask, qmul(facing, qaxis(1, 0, 0, -pose.mask * 0.88)), at, big);
    setBone(BONE.beak, qmul(head, qaxis(1, 0, 0, -0.42 * hoot)), onto(head, add(beakAt0, TOP, 0.035 * hoot)), big);
    setBone(BONE.jaw, qmul(head, qaxis(1, 0, 0, 0.22 * hoot)), onto(head, add(jawAt0, TOP, -0.155 * hoot)), big);
    setBone(BONE.mouth, head, onto(head, add(scale(FACE, R + 0.045), TOP, -0.325 - 0.035 * hoot)), big * max(hoot, 0.001));
    setBone(BONE.tuft, qmul(head, qaxis(0, 1, 0, 0.85 * pose.trail)), onto(head, [0, -0.05, R - 0.035]), big * (1 - 0.95 * clamp(pose.mask)));

    const deep = mix(0.8, 0.97, smooth(pose.mask, 0.15, 0.75));
    const eyes = EYES.map((eye, i) => {
      const e = i ? 1 : -1;
      const middle = onto(head, scale(eye, deep));
      setBone(BONE.eyes + i, facing, middle, EYE * 1.025 * big);
      const to = rotate(back, normalize(sub(pose.look, middle)));
      const off = Math.hypot(to[0], to[2]) || 1;
      const far = min(off, 0.24) / off;
      const [by, round] = [pose.dizzy[0], pose.dizzy[1] * e + (e > 0 ? 0 : 2.4)];
      const gaze = normalize([to[0] * far + 0.3 * e + by * cos(round), -sqrt(1 - min(off, 0.24) ** 2), to[2] * far + 0.03 + by * sin(round)]);
      return { middle, gaze, lamp: onto(head, scale(eye, 0.97 + EYE + 0.03)) };
    }) as [Eye, Eye];

    for (let foot = 0; foot < 2; foot++)
      for (let toe = 0; toe < 3; toe++) {
        const turn = qmul(qaxis(1, 0, 0, foot ? -0.55 * pose.tap : 0), qaxis(0, 1, 0, -(toe - 1) * 0.16 * pose.splay));
        setBone(BONE.toes + foot * 3 + toe, qmul(rolled, turn), add([pose.x, OUT, pose.z + 0.035], rotate(rolled, toeRoot(foot, toe))), 1);
      }
    pose.wings.forEach((g, i) => {
      const e = i ? 1 : -1;
      const [out, down] = [e * (1.27 + 0.1 * g), -0.4 + 0.12 * g];
      const turn = qmul(rolled, qmul(qaxis(0, 0, 1, out), qmul(qaxis(1, 0, 0, -down), qaxis(0, 1, 0, e * (0.2 + 0.55 * g)))));
      const root = onto(rolled, scale([sin(out) * cos(down), -cos(out) * cos(down), sin(down)], 1.13 + 0.06 * g));
      setBone(BONE.wings + i, turn, root, big);
      for (const j of [-1, 0, 1]) {
        const spot: Vec3 = [j * (0.135 + 0.05 * g), j ? 0.012 : 0, -0.3 - (j ? 0 : 0.045) - 0.02 * j * e];
        setBone(BONE.long + i * 3 + j + 1, qmul(turn, qaxis(0, 1, 0, -j * (0.1 + 0.16 * g))), add(root, rotate(turn, spot), big), big);
      }
    });
    for (let i = 0; i < LOST; i++) {
      const feather = pose.feathers.find((one) => one.which === i);
      if (feather) setBone(BONE.lost + i, qmul(qaxis(0, 1, 0, feather.turn[0]), qmul(qaxis(1, 0, 0, feather.turn[1]), qaxis(0, 0, 1, feather.turn[2]))), feather.at, feather.size);
      else setBone(BONE.lost + i, NONE, [0, 9, 0], 0);
    }
    return { big, rolled, at, lean, leanAxis, facing, eyes };
  }
  interface Eye {
    middle: Vec3;
    gaze: Vec3;
    lamp: Vec3;
  }

  /* ---- drawing ---- */
  let light = -1;
  /**
   * Draws the first few things, or all of them, and says whether that was everything. The graphics chip gets each
   * material ready the first time it's drawn, which takes a moment, so it starts with one and adds one a frame.
   */
  function draw(parts = Infinity) {
    const next = () => parts-- > 0;
    const pose = acting.pose();
    const owl = skeleton(pose);
    const night = 1 - smooth(pose.day, 0.04, 0.5);

    const use = (s: Shader, casting = false) => {
      gl.useProgram(s.p);
      gl.uniform1i(s.at("uCasting"), casting ? 1 : 0);
      gl.uniform2f(s.at("uHalf"), halfW, halfH);
      gl.uniform2f(s.at("uOffset"), offX, offY);
      gl.uniform2f(s.at("uSquash"), pose.x, pose.stretch);
      gl.uniform1f(s.at("uRoll"), pose.roll);
      gl.uniform1f(s.at("uLean"), owl.lean);
      gl.uniform3f(s.at("uLeanAxis"), ...owl.leanAxis);
      gl.uniform1f(s.at("uCheeks"), pose.cheek);
      gl.uniform2f(s.at("uEars"), ...pose.ears);
      gl.uniform4f(s.at("uTurn"), ...owl.rolled);
      gl.uniform4f(s.at("uPlace"), ...owl.at, owl.big);
      gl.uniform4fv(s.at("uBones"), bones);
      gl.uniform3f(s.at("uLids"), pose.lid, pose.low, pose.slant);
      gl.uniform1f(s.at("uLifted"), pose.mask * 0.88);
      if (casting) return;
      gl.uniform1i(s.at("uShadows"), 0);
      gl.uniformMatrix3fv(s.at("uLights"), false, allLights);
      gl.uniform1f(s.at("uNight"), night);
      gl.uniform1f(s.at("uFlash"), pose.flash);
      gl.uniform3f(s.at("uLampL"), ...owl.eyes[0].lamp);
      gl.uniform3f(s.at("uLampR"), ...owl.eyes[1].lamp);
      gl.uniform3f(s.at("uAim"), pose.aim[0], 0, pose.aim[1]);
      gl.uniform1f(s.at("uGlow"), pose.glow);
      gl.uniform1f(s.at("uBeam"), pose.beam * 1.15);
    };

    // 1. what each light can see
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, shadowBuffer);
    gl.viewport(0, 0, mapW, mapH);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.POLYGON_OFFSET_FILL);
    gl.polygonOffset(1.3, 2);
    for (const [shader, shape] of [[shaders.castPill, pill], [shaders.castBody, rough], [shaders.castKit, kit]] as const) {
      if (!next()) break;
      use(shader, true);
      lights.forEach((matrix, i) => {
        gl.viewport(...tileOf(i, mapW, mapH));
        gl.uniformMatrix3fv(shader.at("uLight"), false, matrix);
        shape();
      });
    }
    gl.disable(gl.POLYGON_OFFSET_FILL);

    // 2. his shadow and his light on the page, and then the switch with him in it
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.bindTexture(gl.TEXTURE_2D, shadows);
    if (next()) {
      gl.disable(gl.DEPTH_TEST);
      use(shaders.shade);
      gl.uniform4f(shaders.shade.at("uBox"), ...ends);
      page();
      gl.enable(gl.DEPTH_TEST);
    }
    if (next()) {
      use(shaders.body);
      body();
    }
    if (next()) {
      use(shaders.kit);
      kit();
    }
    if (next()) {
      const s = shaders.eye;
      use(s);
      gl.uniform4f(s.at("uTurn"), ...owl.facing);
      gl.uniform1f(s.at("uPupil"), pose.pupil);
      for (const { middle, gaze } of owl.eyes) {
        gl.uniform4f(s.at("uPlace"), ...middle, EYE * owl.big);
        gl.uniform3f(s.at("uGaze"), ...gaze);
        eyeball();
      }
    }
    if (next()) {
      use(shaders.pill);
      pill();
    }

    // 3. the light in the air, added on top
    if (next() && (pose.glow > 0.004 || warm)) {
      gl.disable(gl.DEPTH_TEST);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      use(shaders.glow);
      gl.uniform4f(shaders.glow.at("uBox"), ...ends);
      page();
      gl.disable(gl.BLEND);
    }
    gl.bindVertexArray(null);

    if (!warm && Math.abs(pose.day - light) > 0.0005) onLight?.((light = pose.day), pose.x * unit);
    return parts >= 0;
  }

  /* ---- the loop: runs while somebody can see it ---- */
  let request = 0;
  let before = 0;
  let onScreen = true;
  let gone = false;
  let awakeUntil = performance.now() + 60000;
  let warm = still ? 0 : 1; // how much of the picture it has got ready, then 0
  let drawing: WebGLSync | null = null; // tells when the last part is done
  let mouse: [number, number] | null = null;

  // a slow device gets a softer picture rather than a slow one
  const softest = min(sharpness, 0.85);
  const gaps: number[] = [];
  function keepPace(gap: number) {
    if (sharpness <= softest || gaps.push(gap) < 20) return;
    const usual = gaps.sort((a, b) => a - b)[10]!;
    gaps.length = 0;
    if (usual < 0.021) return;
    sharpness = max(softest, sharpness * 0.8);
    place();
  }

  function tick(now: number) {
    request = 0;
    if (gone) return;
    if (warm) {
      before = now;
      if (!drawing || gl.getSyncParameter(drawing, gl.SYNC_STATUS) === gl.SIGNALED) {
        if (draw(warm++)) {
          warm = 0;
          canvas.style.opacity = "1";
        }
        gl.deleteSync(drawing);
        drawing = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl.flush();
      }
      request = requestAnimationFrame(tick);
      return;
    }
    // asleep with nobody there, he holds his breath
    if (onScreen && (acting.busy() || now < awakeUntil)) request = requestAnimationFrame(tick);
    const passed = (now - before) / 1000;
    // sixty times a second is plenty, and thirty when he's only breathing
    const calm = !acting.busy();
    if (passed < (calm ? 0.03 : 0.0125)) return;
    before = now;
    if (!calm) keepPace(passed);
    if (roam === "page") place();
    if (mouse) {
      const b = button.getBoundingClientRect();
      acting.point([(mouse[0] - b.left - b.width / 2) / unit, -(mouse[1] - b.top - b.height / 2) / unit]);
    }
    acting.step(min(passed, 0.05));
    draw();
  }
  function wake() {
    if (gone) return;
    awakeUntil = performance.now() + 40000;
    if (still) draw();
    else if (!request && onScreen) {
      before = performance.now() - 16;
      request = requestAnimationFrame(tick);
    }
  }

  const onPointer = (e: PointerEvent) => {
    mouse = [e.clientX, e.clientY];
    wake();
  };
  const onLeave = () => {
    mouse = null;
    acting.point(null);
  };
  // a finger that's gone isn't there to look at
  const onUp = (e: PointerEvent) => {
    if (e.pointerType !== "mouse") onLeave();
  };
  const onResize = () => {
    place();
    if (!request) draw();
  };
  if (!still) {
    window.addEventListener("pointermove", onPointer, { passive: true });
    window.addEventListener("pointerup", onUp, { passive: true });
    window.addEventListener("pointercancel", onUp, { passive: true });
    document.documentElement.addEventListener("pointerleave", onLeave);
  }
  const resize = new ResizeObserver(onResize);
  resize.observe(button);
  if (roam instanceof HTMLElement) resize.observe(roam);
  window.addEventListener("resize", onResize);
  const watch = new IntersectionObserver(([entry]) => {
    onScreen = roam === "page" || (entry?.isIntersecting ?? true);
    if (onScreen && !still) wake();
  });
  watch.observe(button);

  button.appendChild(canvas);
  place();
  if (still) draw();
  else request = requestAnimationFrame(tick);

  return {
    set(dark) {
      acting.set(dark);
      wake();
    },
    press(down) {
      acting.press(down);
      wake();
    },
    destroy() {
      gone = true;
      cancelAnimationFrame(request);
      window.removeEventListener("pointermove", onPointer);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      document.documentElement.removeEventListener("pointerleave", onLeave);
      window.removeEventListener("resize", onResize);
      resize.disconnect();
      watch.disconnect();
    },
  };
}
const beakAt0: Vec3 = add(scale(FACE, R - 0.01), TOP, -0.105);
const jawAt0: Vec3 = add(scale(FACE, R + 0.03), TOP, -0.285);
