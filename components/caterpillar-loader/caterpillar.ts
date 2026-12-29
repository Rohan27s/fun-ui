/**
 * Caterpillar loader - the engine.
 *
 * A loading bar that is a leaf, and somebody is eating it. Each seventh of the
 * progress is a bite and another ball on his body. At 99% he's full, with one
 * bite left. At 100 he eats that too, and pops into a butterfly. Go back to a
 * lower number and the leaf grows again.
 *
 * No dependencies: one WebGL2 canvas, drawn over whatever page it sits on.
 * What he does is in acting.ts, this file draws it. React users want
 * CaterpillarLoader.tsx; everyone else can call
 * createCaterpillar(element, options) directly.
 *
 * MIT licensed. Made by Rohan Gotwal - https://x.com/rohangotwal
 */
import {
  AMBER, BLUE, CORAL, FLOOR, LEAF, LILAC, ORANGE, PEACH, PINK, SKY, TAU, VIOLET, YELLOW,
  clamp, createActing, mix, smooth, type Head, type Scene, type Vec3,
} from "./acting";

export interface CaterpillarOptions {
  /** Moonlight instead of sun, for dark pages. */
  dark?: boolean;
  /** Skip the acting, e.g. for prefers-reduced-motion. */
  still?: boolean;
  /** The number under the bar, if there is one. It hops when he bites. */
  number?: HTMLElement | null;
  /** Called when the last bite is down, a little over half a second after 100. */
  onFull?: () => void;
  /** Called once the butterfly is out. */
  onDone?: () => void;
}

export interface Caterpillar {
  /** Progress, 0 to 100. Lower than before and the leaf grows back. */
  set(value: number): void;
  /** Sun (false) or moonlight (true). */
  setDark(dark: boolean): void;
  /** Stop, and remove the canvas. */
  destroy(): void;
}

/* -------------------------------------------------------------------------- */
/*  Maths                                                                     */
/* -------------------------------------------------------------------------- */

type Quat = [number, number, number, number];

const qmul = (a: Quat, b: Quat): Quat => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];
const qaxis = (x: number, y: number, z: number, angle: number): Quat => {
  const s = Math.sin(angle / 2) / (Math.hypot(x, y, z) || 1);
  return [x * s, y * s, z * s, Math.cos(angle / 2)];
};
const rotate = ([x, y, z, w]: Quat, v: Vec3): Vec3 => {
  const tx = 2 * (y * v[2] - z * v[1]);
  const ty = 2 * (z * v[0] - x * v[2]);
  const tz = 2 * (x * v[1] - y * v[0]);
  return [
    v[0] + w * tx + y * tz - z * ty,
    v[1] + w * ty + z * tx - x * tz,
    v[2] + w * tz + x * ty - y * tx,
  ];
};
const normalize = (v: Vec3): Vec3 => {
  const l = Math.hypot(...v) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};
const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const UPRIGHT: Quat = [0, 0, 0, 1];

/* -------------------------------------------------------------------------- */
/*  The scene. x runs along the bar, y away from you, z up.                   */
/* -------------------------------------------------------------------------- */

/** What the element covers, in scene units, and how far the canvas reaches past it. */
const BOX = { left: -4.2, right: 4.2, top: 1.35, bottom: -1.3 };
const VIEW = { left: BOX.left, right: BOX.right, top: BOX.top + 1.75, bottom: BOX.bottom - 0.95 };
/** Shape of the element: width over height. */
export const ASPECT = (BOX.right - BOX.left) / (BOX.top - BOX.bottom);
/** Where the bar starts and ends, and where the text under it starts, as shares of the element. */
export const BAR_SIDE = 0.108;
export const BAR_TOP = (BOX.top - 0.3) / (BOX.top - BOX.bottom);
export const TEXT_TOP = (BOX.top + 0.85) / (BOX.top - BOX.bottom);

/** The camera looks down at the page from in front. */
const EYE = 30;
const TILT = (43 * Math.PI) / 180;
const [SIN, COS] = [Math.sin(TILT), Math.cos(TILT)];
/** Turns something that looks along x until it looks at you, with its left on the right. */
const AT_YOU = qmul(qaxis(1, 0, 0, -TILT), qaxis(0, 0, 1, -Math.PI / 2));
/** Up on the screen. */
const UP: Vec3 = [0, SIN, COS];

/** Lights: a soft sun from the upper left and an open sky, a few samples each. */
const SUN = normalize([-0.62, 0.18, 0.92]);
const basis = (d: Vec3): [Vec3, Vec3, Vec3] => {
  const r = normalize(cross([0.02, 1, 0.01], d));
  return [r, cross(d, r), d];
};
const SUNS = 4;
const SKIES = 5;
const LIGHTS: [Vec3, Vec3, Vec3][] = [];
for (let i = 0; i < SUNS; i++) {
  const [r, u] = basis(SUN);
  const a = i * 2.4;
  const k = 0.15 * Math.sqrt((i + 0.5) / SUNS);
  LIGHTS.push(basis(normalize([0, 1, 2].map((j) => SUN[j]! + (r[j]! * Math.cos(a) + u[j]! * Math.sin(a)) * k) as Vec3)));
}
for (let i = 0; i < SKIES; i++) {
  const r = Math.sqrt(((i + 0.5) / SKIES) * 0.88);
  const a = i * 2.4 + 0.8;
  LIGHTS.push(basis([r * Math.cos(a), r * Math.sin(a), Math.sqrt(1 - r * r)]));
}
/** Each light's shadow map is a tile of one texture, covering this much. */
const TILES = 3;
const REACH = { x: 5, y: 3.5, z: 8 };
const MIDDLE: Vec3 = [0, 0.1, 0.5];

/* -------------------------------------------------------------------------- */
/*  Shaders                                                                   */
/* -------------------------------------------------------------------------- */

const f = (x: number) => x.toFixed(5);
const v3 = (v: Vec3) => `vec3(${v.map(f).join(",")})`;

const SHARED = /* glsl */ `
precision highp float;
precision highp sampler2DShadow;
uniform bool uCasting;
const vec3 MIDDLE = ${v3(MIDDLE)};
`;

const CAMERA = /* glsl */ `
${SHARED}
uniform mat3 uLight;
vec4 camera(vec3 p) {
  if (uCasting) {
    p -= MIDDLE;
    return vec4(dot(p, uLight[0]) / ${f(REACH.x)}, dot(p, uLight[1]) / ${f(REACH.y)}, -dot(p, uLight[2]) / ${f(REACH.z)}, 1.);
  }
  vec3 q = vec3(p.x, p.y * ${f(SIN)} + p.z * ${f(COS)}, p.z * ${f(SIN)} - p.y * ${f(COS)});
  float w = ${f(EYE)} - q.z;
  vec2 c = (q.xy * ${f(EYE)} / w - vec2(${f((VIEW.left + VIEW.right) / 2)}, ${f((VIEW.top + VIEW.bottom) / 2)}))
    / vec2(${f((VIEW.right - VIEW.left) / 2)}, ${f((VIEW.top - VIEW.bottom) / 2)});
  return vec4(c * w, w * 2. - 46., w);
}
vec3 spin(vec4 q, vec3 v) { return v + 2. * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
`;

const SHADOWS = /* glsl */ `
uniform sampler2DShadow uShadows;
uniform mat3 uLights[${SUNS + SKIES}];  // samples of the sun, then of the sky
const vec2 REACH = vec2(${f(REACH.x)}, ${f(REACH.y)});

/** How much of light i reaches p, on a surface facing n. */
float visible(int i, vec3 p, vec3 n, float soften, int looks, float turn) {
  mat3 l = uLights[i];
  p -= MIDDLE;
  vec3 c = vec3(dot(p, l[0]) / REACH.x, dot(p, l[1]) / REACH.y, -dot(p, l[2]) / ${f(REACH.z)}) * .5 + .5;
  if (max(abs(c.x - .5), abs(c.y - .5)) > .49) return 1.;
  vec2 tile = vec2(i % ${TILES}, i / ${TILES});
  // looking to the side on a sloping surface, expect it nearer or further away
  vec2 slope = clamp(vec2(dot(n, l[0]), dot(n, l[1])) / max(dot(n, l[2]), .2), -3., 3.) * REACH / ${f(REACH.z)};
  // a few looks round the spot
  float s = 0.;
  turn = 6.2832 * fract(turn + float(i) * .618);
  for (int k = 0; k < looks; k++) {
    float a = turn + float(k) * 2.4;
    vec2 o = vec2(cos(a), sin(a)) * sqrt((float(k) + .5) / float(looks)) * soften * .5 / REACH;
    s += texture(uShadows, vec3((tile + clamp(c.xy + o, .003, .997)) / ${f(TILES)}, c.z + dot(o, slope) - .0016));
  }
  return s / float(looks);
}
float sun(vec3 p, vec3 n, float soften, int looks, float turn) {
  float s = 0.;
  for (int i = 0; i < ${SUNS}; i++) s += visible(i, p, n, soften, looks, turn);
  return s / ${SUNS}.;
}
/** The sky, weighed by how squarely it lands on n. \`wrap\` lets it reach round the side. */
float sky(vec3 p, vec3 n, float haze, int looks, float turn, float wrap, float least) {
  float s = 0.;
  for (int i = ${SUNS}; i < ${SUNS + SKIES}; i++)
    s += max((dot(n, uLights[i][2]) + wrap) / (1. + wrap), 0.) / uLights[i][2].z * mix(least, 1., visible(i, p, n, haze, looks, turn));
  return s / ${SKIES}.;
}
`;

const LIGHTING = /* glsl */ `
${SHARED}
${SHADOWS}
uniform vec2 uScreen;
uniform float uNight;
uniform highp sampler2D uDepths;  // the shadow maps again, as plain numbers
const vec3 SUN = ${v3(SUN)}, VIEW = vec3(0., ${f(-COS)}, ${f(SIN)});

vec3 sunColor() { return mix(vec3(1., .940, .850), vec3(.330, .335, .430), uNight); }
vec3 skyColor() { return mix(vec3(.970, .975, .985), vec3(.175, .180, .265), uNight); }
vec3 around() { return vec3(.120, .095, .070) * mix(1., .55, uNight); }
/** Turns the looks differently at every pixel, so no edge shows. */
float shuffle() { return fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))); }
float speck(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * .1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
/** What stands between p and the sun, in a circle round it: how many of the looks found something, and how far up. */
vec2 between(vec3 p, float wide, int looks, float turn) {
  p -= MIDDLE;
  vec3 c = vec3(dot(p, uLights[0][0]) / REACH.x, dot(p, uLights[0][1]) / REACH.y, -dot(p, uLights[0][2]) / ${f(REACH.z)}) * .5 + .5;
  float far = 0., found = 0.;
  for (int k = 0; k < looks; k++) {
    float a = 6.2832 * turn + float(k) * 2.4;
    vec2 o = vec2(cos(a), sin(a)) * sqrt((float(k) + .5) / float(looks)) * wide / REACH;
    float gap = c.z - texture(uDepths, clamp(c.xy + o, .003, .997) / ${f(TILES)}).r;
    if (gap > .003) { far += gap; found++; }
  }
  return vec2(found, found > 0. ? far / found * ${f(REACH.z * 2)} : 1.);
}
/** The sun, with a softer shadow the higher up the thing that casts it. */
float sunny(vec3 p, vec3 n, int looks) {
  return sun(p, n, .045 + .13 * min(between(p, .16, 6, speck(gl_FragCoord.xy)).y, 3.), looks, shuffle());
}
float shine(vec3 n, float rough) {
  vec3 h = normalize(SUN + VIEW);
  float a2 = pow(rough, 4.), nh = max(dot(n, h), 0.), nl = max(dot(n, SUN), 0.), nv = max(dot(n, VIEW), .05);
  float d = nh * nh * (a2 - 1.) + 1., k = (rough + 1.) * (rough + 1.) / 8.;
  float f = .04 + .96 * pow(clamp(1. - dot(h, VIEW), 0., 1.), 5.);
  return a2 / (3.14159 * d * d) * f / (4. * (nl * (1. - k) + k) * (nv * (1. - k) + k)) * nl;
}
/** Linear light to screen colour, rolling off the brightest parts. */
vec3 develop(vec3 c) {
  c *= 1.10;
  float p = max(c.r, max(c.g, c.b));
  if (p > .8) {
    float n = 1. - .04 / (p - .6);
    c = mix(c * n / p, vec3(n), 1. - 1. / (.1 * (p - n) + 1.));
  }
  return mix(c * 12.92, 1.055 * pow(max(c, 1e-5), vec3(1. / 2.4)) - .055, step(.0031308, c));
}
/** Everything fades out before the edge of the canvas, so nobody is cut in half. */
float edges() {
  vec2 e = gl_FragCoord.xy / uScreen;
  return smoothstep(0., .025, e.x) * smoothstep(1., .975, e.x) * smoothstep(0., .06, e.y) * smoothstep(1., .92, e.y);
}
`;

/* The page round the bar has no colour of its own, and neither has the hollow
   the leaf lies in: they only darken and lighten what's behind them, so the bar
   looks pressed into any background. Most of it is flat, with light that
   changes slowly. That part is worked out first, in a small picture, and the
   real one only adds the edges of shadows. */
const PAGE_VS = /* glsl */ `#version 300 es
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in float aOut;
out vec3 vPos, vNormal;
out float vOut;
${CAMERA}
void main() { vPos = aPos; vNormal = aNormal; vOut = aOut; gl_Position = camera(aPos); }`;
const PAGE_FS = /* glsl */ `#version 300 es
${LIGHTING}
in vec3 vPos, vNormal;
in float vOut;
uniform sampler2D uSmall;  // the small picture: sun, half the sky, and whether the edge of a shadow is near
uniform bool uAhead;       // while it's being made
out vec4 color;
void main() {
  if (uCasting) { color = vec4(1.); return; }
  vec3 n = normalize(vNormal), p = vPos + n * .012;
  if (uAhead) {
    if (vOut < .05) discard;
    float found = between(p, .46, 24, shuffle()).x;
    color = vec4(found < 24. ? 1. : 0., sky(p, n, .7, 16, shuffle(), 0., 0.) * .5, found > 0. && found < 24. ? 1. : 0., 1.);
    return;
  }
  vec2 l;
  if (vOut < .08) l = vec2(sunny(p, n, 6), sky(p, n, .6, 5, shuffle(), 0., 0.));
  else {
    vec3 small = texture(uSmall, gl_FragCoord.xy / uScreen).rgb;
    l = vec2(small.b > 0. ? sunny(p, n, 6) : small.r, small.g * 2.);
  }
  // how bright this spot is next to the flat, open page
  float lit = (.60 * l.x * max(dot(n, SUN), 0.) / SUN.z + .33 * l.y + .15) / 1.08;
  lit *= mix(1., .92, smoothstep(-.004, -.010, vOut));
  float shade = pow(clamp(lit, 0., 1.), .4545), dark = max(1. - shade - .008, 0.) * mix(1., .85, uNight);
  float glow = clamp(lit - 1., 0., 1.) * mix(.8, .1, uNight);
  // at night, a rim of moonlight keeps the edge visible on black
  glow += uNight * .5 * smoothstep(.10, .0, abs(vOut - .02)) * clamp(dot(n, vec3(.3, -.6, .25)), 0., 1.);
  // a little shade is warm, deep shade hardly
  vec3 warm = mix(vec3(.53, .31, 0.), vec3(.12, .07, .01), smoothstep(0., .35, dark)) * (1. - uNight);
  color = vec4(warm * dark + glow * mix(vec3(1.), vec3(.55, .68, 1.), uNight), clamp(dark + glow, 0., 1.)) * edges();
  color += (shuffle() - .5) / 255.; // so a slow fade has no steps in it
}`;

/* The leaf is one sheet. A bite is a few circles taken out of its end. */
const LEAF_VS = /* glsl */ `#version 300 es
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in float aAcross;
out vec3 vPos, vNormal;
out float vAcross, vSky;
${CAMERA}
${SHADOWS}
void main() {
  vPos = aPos; vNormal = aNormal; vAcross = aAcross;
  vSky = uCasting ? 1. : sky(aPos + aNormal * .02, aNormal, .2, 5, 0., 0., 0.);
  gl_Position = camera(aPos);
}`;
const LEAF_FS = /* glsl */ `#version 300 es
${LIGHTING}
in vec3 vPos, vNormal;
in float vAcross, vSky;
uniform vec2 uThere;  // where it starts and where it ends
out vec4 color;
void main() {
  if (vPos.x > uThere.y) discard;
  float left = vPos.x - uThere.x;
  for (int k = -2; k < 3; k++) left = min(left, length(vPos.xy - vec2(uThere.x - .045, .355 * float(k))) - .215);
  if (left < 0.) discard;
  if (uCasting) { color = vec4(1.); return; }
  vec3 n = normalize(vNormal);
  float y = abs(vPos.y), out_ = abs(vAcross);
  float middle = smoothstep(.030, .020, y + .010 * smoothstep(-1., 3.6, vPos.x));
  float side = (.5 - abs(fract((vPos.x - y * .50 - y * y * .50) / .66) - .5)) * .528;
  float vein = smoothstep(.0135, .006, side + .006 * out_) * smoothstep(.93, .80, out_);
  vec3 base = mix(vec3(.150, .385, .050), vec3(.205, .450, .065), smoothstep(.2, 1., out_) * .6), pale = vec3(.330, .580, .140);
  base = mix(base, pale, max(middle, vein * .70));
  base = mix(base, pale, smoothstep(.034, .026, left)); // the cut edge
  float s = sunny(vPos + n * .012, n, 4);
  vec3 c = base * (sunColor() * .84 * max(dot(n, SUN), 0.) * s + skyColor() * .50 * vSky + vec3(.06, .07, .03) * mix(1., .4, uNight));
  color = vec4(develop(c), 1.) * edges();
}`;

/* Everything round: his body, the petals, eyes, crumbs. A ball stretched three ways. */
const BALL_VS = /* glsl */ `#version 300 es
layout(location = 0) in vec3 aDir;
layout(location = 1) in vec4 iTurn;
layout(location = 2) in vec4 iPos;    // w: 0 is glossy, 1 an eye, 2 a toy, 3 a heart
layout(location = 3) in vec4 iSize;   // half size; w: how shut the eye is, or how far off the page
layout(location = 4) in vec4 iLook;   // a colour and how much it blushes, or where the eye looks and its pupil
out vec3 vPos, vNormal, vAt;
flat out vec4 vLook;
flat out vec2 vKind;
${CAMERA}
void main() {
  vec3 p = aDir * iSize.xyz, g = aDir / iSize.xyz;
  if (iPos.w > 2.5) {
    // pull a ball into a heart: the middle down, the bottom to a point
    float side = sqrt(aDir.y * aDir.y + .012);
    p.z = iSize.z * (aDir.z + .78 * side - .30);
    p.x *= 1. - .18 * max(-aDir.z, 0.);
    g = vec3(aDir.x / iSize.x, (aDir.y - aDir.z * .78 * aDir.y / side) / iSize.y, aDir.z / iSize.z);
  }
  vAt = aDir;
  vPos = spin(iTurn, p) + iPos.xyz;
  vNormal = spin(iTurn, normalize(g));
  vLook = iLook;
  vKind = vec2(iPos.w, iSize.w);
  gl_Position = camera(vPos);
}`;
const BALL_FS = /* glsl */ `#version 300 es
${LIGHTING}
in vec3 vPos, vNormal, vAt;
flat in vec4 vLook;
flat in vec2 vKind;
out vec4 color;

vec3 toy(vec3 n, vec3 p) {
  vec3 base = vLook.rgb, at = normalize(vAt);
  if (vLook.w > 0.) {
    // two pink cheeks on the head, or one on the side of a full one
    float blush = vLook.w < 1.9
      ? vLook.w * smoothstep(.885, .992, dot(vec3(at.x, abs(at.y), at.z), normalize(vec3(.70, .66, -.235))))
      : (vLook.w - 2.) * smoothstep(.35, 1., at.x + .12 * at.z);
    base = mix(base, vec3(.985, .235, .215), clamp(blush, 0., 1.) * .78);
  }
  // in the shade, warm colours go warmer and cool ones cooler
  vec3 deep = base * mix(vec3(.60, .66, .86), vec3(1.03, .74, .52), smoothstep(-.10, .30, base.r - base.b));
  float s = max((dot(n, SUN) + .42) / 1.42, 0.), shadow = sun(p, n, .05, 3, shuffle());
  s *= (s * .35 + .65) * mix(.46, 1., shadow);
  float o = sky(p, n, .12, 2, shuffle(), .35, .25);
  vec3 c = mix(deep, base, smoothstep(0., .75, s * .75 + o * .22));
  float rim = pow(clamp(1. - dot(n, VIEW), 0., 1.), 3.);
  vec3 lit = c * (sunColor() * .80 * s + skyColor() * .40 * o + around()) + sunColor() * shadow * shine(n, .52) * .38;
  lit += (c * mix(.22, .9, uNight) + uNight * .10) * skyColor() * rim * mix(.4, 1., min(o, 1.));
  // the tips of his feelers light up in the dark
  if (vLook.w < 0.) lit += uNight * base * mix(.80, .10, clamp(1. - dot(n, VIEW), 0., 1.));
  return lit;
}
vec3 eye(vec3 n, vec3 p) {
  vec3 at = normalize(vAt), to = normalize(vLook.xyz);
  float s = sun(p, n, .04, 2, shuffle()), o = sky(p, n, .09, 1, shuffle(), .1, .45);
  vec3 brown = mix(vec3(.012, .009, .009), vec3(.150, .062, .022), smoothstep(.10, -.75, at.z - to.z * .6));
  vec3 base = mix(vec3(.90, .87, .83), brown, smoothstep(vLook.w - .022, vLook.w + .022, dot(at, to)));
  vec3 c = base * (sunColor() * .62 * max((dot(n, SUN) + .2) / 1.2, 0.) * mix(.35, 1., s) + skyColor() * .55 * o + mix(.10, .24, uNight));
  float over = at.z - (1.20 - 1.62 * vKind.y), lid = max(smoothstep(-.04, .04, over), smoothstep(.86, .97, vKind.y));
  // a big light and a small one
  vec3 r = reflect(-VIEW, n);
  c += (1. - lid) * (smoothstep(.895, .925, dot(r, normalize(vec3(-.62, -.02, .80)))) * 2.4 + smoothstep(.972, .985, dot(r, normalize(vec3(.52, -.86, .02)))) * 1.1) * mix(1., .55, uNight);
  vec3 skin = ${v3(YELLOW)} * (sunColor() * .80 * max((dot(n, SUN) + .42) / 1.42, 0.) * mix(.46, 1., s) + skyColor() * .42 * o + around());
  c = mix(c, skin, lid);
  return mix(c, vec3(.020, .014, .012), (1. - smoothstep(.05, .10, abs(over))) * smoothstep(.10, .25, vKind.y));
}
void main() {
  if (uCasting) {
    // the higher up, the more holes in its shadow
    if (vKind.x < .5 && vLook.w < 0. || vKind.x > 1.5 && shuffle() < vKind.y) discard;
    color = vec4(1.);
    return;
  }
  vec3 n = normalize(vNormal), p = vPos + n * .012, c;
  if (vKind.x > 1.5) c = toy(n, p);
  else if (vKind.x > .5) c = eye(n, p);
  else {
    float s = sun(p, n, .04, 2, shuffle());
    c = vLook.rgb * (sunColor() * .85 * max((dot(n, SUN) + .2) / 1.2, 0.) * s + skyColor() * .62 * sky(p, n, .09, 1, shuffle(), 0., 0.) + .06);
    c += sunColor() * s * shine(n, .30) * .9 + .55 * mix(1., .4, uNight) * smoothstep(.93, .985, dot(reflect(-VIEW, n), normalize(vec3(-.45, -.10, .85))));
  }
  color = vec4(develop(c), 1.) * edges();
}`;

/* Lines: a capsule with two ends of different sizes. */
const LINE_VS = /* glsl */ `#version 300 es
layout(location = 0) in vec4 aPos;
layout(location = 1) in vec4 iFrom;   // where it starts, and how thick
layout(location = 2) in vec4 iTo;
layout(location = 3) in vec4 iColor;  // w: paler at night, for what's in front of the page
out vec3 vPos, vNormal;
out vec4 vColor;
${CAMERA}
void main() {
  vec3 z = normalize(iTo.xyz - iFrom.xyz), x = normalize(cross(abs(z.z) < .9 ? vec3(0., 0., 1.) : vec3(1., 0., 0.), z)), y = cross(z, x);
  vec3 d = x * aPos.x + y * aPos.y + z * aPos.z;
  vPos = mix(iFrom.xyz, iTo.xyz, aPos.w) + d * mix(iFrom.w, iTo.w, aPos.w);
  vNormal = d;
  vColor = iColor;
  gl_Position = camera(vPos);
}`;
const LINE_FS = /* glsl */ `#version 300 es
${LIGHTING}
in vec3 vPos, vNormal;
in vec4 vColor;
out vec4 color;
void main() {
  if (uCasting) { color = vec4(1.); return; }
  vec3 n = normalize(vNormal), p = vPos + n * .012;
  float s = sun(p, n, .035, 2, shuffle()), o = sky(p, n, .08, 1, shuffle(), 0., 0.), rim = pow(clamp(1. - dot(n, VIEW), 0., 1.), 2.2);
  vec3 c = (vColor.rgb + vColor.a * uNight * .16) * (sunColor() * .85 * max((dot(n, SUN) + .15) / 1.15, 0.) * s + skyColor() * .62 * o + .06);
  c += (sunColor() * s * max(dot(n, SUN) + .3, 0.) * .050 + skyColor() * o * mix(.030, .60 * vColor.a, uNight)) * rim + sunColor() * s * shine(n, .62) * .7;
  color = vec4(develop(c), 1.) * edges();
}`;

/* -------------------------------------------------------------------------- */
/*  WebGL helpers                                                             */
/* -------------------------------------------------------------------------- */

function program(gl: WebGL2RenderingContext, vs: string, fs: string) {
  const p = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(p, shader);
  }
  gl.linkProgram(p); // asking how it went would hold up the page until it's done
  const places = new Map<string, WebGLUniformLocation | null>();
  const at = (name: string) => {
    if (!places.has(name)) places.set(name, gl.getUniformLocation(p, name));
    return places.get(name)!;
  };
  return { p, at };
}

interface Shape {
  verts: number[];
  /** Numbers per attribute. */
  layout: number[];
  index: number[];
}

/** A shape on the GPU, drawn once or many times with a row of data per copy. */
function upload(gl: WebGL2RenderingContext, shape: Shape, perCopy: number[] = [], rows: WebGLBuffer | null = null) {
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  let place = 0;
  const attributes = (layout: number[], divisor: number) => {
    const stride = layout.reduce((a, b) => a + b, 0) * 4;
    let offset = 0;
    for (const n of layout) {
      gl.enableVertexAttribArray(place);
      gl.vertexAttribPointer(place, n, gl.FLOAT, false, stride, offset);
      gl.vertexAttribDivisor(place, divisor);
      offset += n * 4;
      place++;
    }
  };
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(shape.verts), gl.STATIC_DRAW);
  attributes(shape.layout, 0);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(shape.index), gl.STATIC_DRAW);
  if (rows) {
    gl.bindBuffer(gl.ARRAY_BUFFER, rows);
    attributes(perCopy, 1);
  }
  gl.bindVertexArray(null);
  return (copies = 1, count = shape.index.length) => {
    if (!copies) return;
    gl.bindVertexArray(vao);
    gl.drawElementsInstanced(gl.TRIANGLES, count, gl.UNSIGNED_SHORT, 0, copies);
  };
}

/** Rows of data, one per copy of a shape, filled again every frame. */
function rowsOf(gl: WebGL2RenderingContext, size: number, max: number) {
  const buffer = gl.createBuffer();
  const data = new Float32Array(size * max);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, data.byteLength, gl.DYNAMIC_DRAW);
  return {
    buffer,
    count: 0,
    add(row: number[]) {
      if (this.count < max) data.set(row, this.count++ * size);
    },
    send() {
      if (!this.count) return;
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, data.subarray(0, this.count * size));
    },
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

/* The outline of the leaf: broad past the stem, then a long taper to a point.
   Its ends are round, so the same outline can be moved in or out. */
const ROUND = 0.11;
const HALF = 0.74;
const WIDEST = -0.7;
const [STEM, TIP] = [LEAF.from + ROUND, LEAF.to - ROUND];
const belly = (x: number) => (x < WIDEST ? HALF * (1 - ((WIDEST - x) / (WIDEST - STEM)) ** 2.9) : HALF * (1 - ((x - WIDEST) / (TIP - WIDEST)) ** 2.25));
const slope = (x: number) =>
  x < WIDEST ? (HALF * 2.9 * ((WIDEST - x) / (WIDEST - STEM)) ** 1.9) / (WIDEST - STEM) : (-HALF * 2.25 * ((x - WIDEST) / (TIP - WIDEST)) ** 1.25) / (TIP - WIDEST);
/** Points round the leaf, each with the way out from there. */
const OUTLINE: [number, number, number, number][] = [];
{
  const long = 84;
  const turn = 14;
  const along = (i: number) => STEM + (TIP - STEM) * (0.5 - 0.5 * Math.cos((Math.PI * i) / long));
  const end = (x: number, from: number, to: number) => {
    for (let i = 0; i <= turn; i++) {
      const a = mix(from, to, i / turn);
      OUTLINE.push([x, 0, Math.cos(a), Math.sin(a)]);
    }
  };
  const side = (x: number, d: 1 | -1) => {
    const l = Math.hypot(slope(x), 1);
    OUTLINE.push([x, d * belly(x), -slope(x) / l, d / l]);
  };
  const right = Math.atan2(1, -slope(TIP));
  const left = Math.atan2(1, -slope(STEM));
  for (let i = 1; i < long; i++) side(along(i), -1);
  end(TIP, -right, right);
  for (let i = long - 1; i > 0; i--) side(along(i), 1);
  end(STEM, left, TAU - left);
  OUTLINE.push(OUTLINE[0]!);
}
/** Half the width of the leaf at x, with its outline moved out by `by`. */
function width(by: number) {
  const points = OUTLINE.map(([x, y, nx, ny]) => [x + nx * (ROUND + by), y + ny * (ROUND + by)] as const)
    .filter(([, y]) => y >= -1e-6)
    .sort((a, b) => a[0] - b[0]);
  const at = (x: number) => {
    const i = points.findIndex((p) => p[0] >= x);
    if (i <= 0) return 0;
    const [a, b] = [points[i - 1]!, points[i]!];
    return b[0] - a[0] < 1e-9 ? a[1] : mix(a[1], b[1], (x - a[0]) / (b[0] - a[0]));
  };
  return { at, from: points[0]![0], to: points[points.length - 1]![0] };
}
const BLADE = width(-0.035);

/** The hollow pressed into the page: its floor, then the outline again and again, further out each time. */
function pageShape(): Shape & { near: number } {
  const verts: number[] = [];
  const floor = width(0);
  const [w, h] = [6, 90];
  for (let j = 0; j <= h; j++) {
    const x = mix(floor.from, floor.to, 0.5 - 0.5 * Math.cos((Math.PI * j) / h));
    for (let i = 0; i <= w; i++) verts.push(x, (1 - (i / w) * 2) * floor.at(x), FLOOR, 0, 0, 1, -1);
  }
  const index = gridIndex(w, h);

  // [distance out from the wall, height, normal out, normal up]
  const lip = 0.045;
  const cut: [number, number, number, number][] = [[-0.001, FLOOR, -0.7, 0.7], [0, FLOOR + 0.02, -1, 0], [0.004, -lip, -1, 0]];
  for (let i = 1; i <= 8; i++) {
    const a = ((i / 8) * Math.PI) / 2;
    cut.push([0.004 + lip * (1 - Math.cos(a)), -lip + (lip + 0.022) * Math.sin(a), -Math.cos(a), Math.sin(a)]);
  }
  for (let i = 1; i <= 10; i++) {
    const u = i / 10;
    const down = ((-0.022 * 0.5 * Math.PI) / 0.2) * Math.sin(Math.PI * u);
    const l = Math.hypot(down, 1);
    cut.push([0.004 + lip + 0.2 * u, 0.011 * (1 + Math.cos(Math.PI * u)), -down / l, 1 / l]);
  }
  const near = cut.length - 1;
  for (const x of [0.6, 1.4, 3, 6]) cut.push([x, 0, 0, 1]);
  const first = verts.length / 7;
  const around = OUTLINE.length - 1;
  for (const [out, z, nOut, nUp] of cut)
    for (const [x, y, nx, ny] of OUTLINE) verts.push(x + nx * (ROUND + out), y + ny * (ROUND + out), z, nx * nOut, ny * nOut, nUp, out);
  index.push(...gridIndex(around, cut.length - 1, first));
  return { verts, layout: [3, 3, 1], index, near: (w * h + near * around) * 6 };
}

/** Puffy between its veins, small teeth along the edge, and the tip curling up. */
function leafShape(): Shape {
  const [w, h] = [22, 230];
  const points: Vec3[] = [];
  const across: number[] = [];
  const vein = (x: number, y: number) => (x - y * 0.5 - y * y * 0.5) / 0.66;
  for (let j = 0; j <= h; j++)
    for (let i = 0; i <= w; i++) {
      const x = mix(BLADE.from + 1e-4, BLADE.to - 1e-4, 0.5 - 0.5 * Math.cos((Math.PI * j) / h));
      let half = BLADE.at(x);
      const u = vein(x, half) - Math.floor(vein(x, half));
      half -= 0.062 * clamp((half - 0.1) / 0.3) * (u < 0.86 ? 1 - (u / 0.86) ** 1.5 : (u - 0.86) / 0.14);
      const v = Math.cos((i / w) * Math.PI);
      const y = v * half;
      const e = Math.abs(v);
      const puffy = smooth(Math.abs(y), 0.05, 0.18) * (1 - smooth(e, 0.72, 0.98));
      const z =
        -0.07 + 0.105 * (1 - e ** 3.2) ** 0.55 - 0.036 * Math.exp(-((y / 0.05) ** 2)) -
        0.017 * Math.cos(TAU * vein(x, Math.abs(y))) * puffy + 0.2 * smooth(x, 2.75, LEAF.to) ** 2;
      points.push([x, y, z]);
      across.push(v);
    }
  const at = (i: number, j: number) => points[clamp(j, 0, h) * (w + 1) + clamp(i, 0, w)]!;
  const minus = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const verts: number[] = [];
  for (let j = 0; j <= h; j++)
    for (let i = 0; i <= w; i++) {
      let n = normalize(cross(minus(at(i, j + 1), at(i, j - 1)), minus(at(i - 1, j), at(i + 1, j))));
      if (!(n[2] > 0.05)) n = [0, 0, 1];
      const k = j * (w + 1) + i;
      verts.push(...points[k]!, ...n, across[k]!);
    }
  return { verts, layout: [3, 3, 1], index: gridIndex(w, h) };
}

/** A ball made from the six sides of a cube. */
function ballShape(n: number): Shape {
  const verts: number[] = [];
  const index: number[] = [];
  const sides: ((u: number, v: number) => Vec3)[] = [
    (u, v) => [1, u, v],
    (u, v) => [-1, v, u],
    (u, v) => [v, 1, u],
    (u, v) => [u, -1, v],
    (u, v) => [u, v, 1],
    (u, v) => [v, u, -1],
  ];
  const even = (i: number) => Math.tan((((i / n) * 2 - 1) * Math.PI) / 4);
  sides.forEach((side, k) => {
    for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) verts.push(...normalize(side(even(i), even(j))));
    index.push(...gridIndex(n, n, k * (n + 1) ** 2));
  });
  return { verts, layout: [3], index };
}

function capsuleShape(around = 12, along = 8): Shape {
  const verts: number[] = [];
  for (let j = 0; j <= along; j++)
    for (let i = 0; i <= around; i++) {
      const t = (j / along) * Math.PI;
      const a = (i / around) * TAU;
      const end = j < along / 2 ? 1 : j > along / 2 ? 0 : 0.5;
      verts.push(Math.sin(t) * Math.cos(a), Math.sin(t) * Math.sin(a), Math.cos(t), end);
    }
  return { verts, layout: [4], index: gridIndex(around, along) };
}

/* -------------------------------------------------------------------------- */
/*  Faces and wings                                                           */
/* -------------------------------------------------------------------------- */

const INK: Vec3 = [0.022, 0.016, 0.014];
const MOUTH: Vec3 = [0.115, 0.012, 0.012];
const TONGUE: Vec3 = [0.86, 0.22, 0.17];
const CREAM: Vec3 = [0.95, 0.84, 0.55];
const GREEN: Vec3 = [0.17, 0.41, 0.055];
const TWIG: Vec3 = [0.235, 0.47, 0.085];
const CRUMB: Vec3 = [0.27, 0.58, 0.09];
const DROP: Vec3 = [0.36, 0.66, 0.88];
const HEART: Vec3 = [0.965, 0.115, 0.205];

/** The petals of one wing: how far round and out, how wide and long, two colours, and how late it follows. */
const PETALS: [number, number, number, number, Vec3, Vec3, number][] = [
  [0.8, 0.88, 0.4, 0.74, PINK, PEACH, 0],
  [1.42, 0.8, 0.29, 0.56, ORANGE, AMBER, 0.35],
  [2.08, 0.66, 0.29, 0.52, BLUE, SKY, 0.75],
  [2.66, 0.6, 0.2, 0.38, VIOLET, LILAC, 1],
];

const [GLOSSY, EYEBALL, TOY, HEARTY] = [0, 1, 2, 3];

interface Pen {
  /** A ball stretched to `size`. `extra` is how shut an eye is, or how far off the page; `look` ends with blush or pupil. */
  ball(turn: Quat, p: Vec3, kind: number, size: Vec3, extra: number, look: [number, number, number, number], big?: boolean): void;
  line(points: Vec3[], thick: number, color: Vec3, thin?: number, pale?: number): void;
}

/** A face looks along its own x, its right is y and its top is z. */
function drawHead(pen: Pen, h: Head, scale = 1, lift = 0) {
  const turn = qmul(AT_YOU, qmul(qaxis(0, 0, 1, h.turn), qmul(qaxis(0, 1, 0, h.nod), qaxis(1, 0, 0, h.tilt))));
  const r = h.size * scale;
  const on = (v: Vec3): Vec3 => {
    const o = rotate(turn, [v[0] * r * h.squash[0], v[1] * r * h.squash[1], v[2] * r * h.squash[2]]);
    return [h.p[0] + o[0], h.p[1] + o[1], h.p[2] + o[2]];
  };
  /** A point on the front of the ball, `y` to the right and `z` up. */
  const skin = (y: number, z: number): Vec3 => on([Math.sqrt(Math.max(0.05, 1.006 - y * y - z * z)), y, z]);
  pen.ball(turn, h.p, TOY, [r * h.squash[0], r * h.squash[1], r * h.squash[2]], lift, [...YELLOW, h.blush * h.mouth], true);

  const back: Quat = [-turn[0], -turn[1], -turn[2], turn[3]];
  const toYou = rotate(AT_YOU, [1, h.lookX, h.lookY]);
  const look = rotate(back, normalize(toYou));
  const closed = Math.max(Math.abs(h.happy), h.squeeze);
  const shut = smooth(closed, 0.15, 0.6);
  for (const d of [1, -1]) {
    if (h.eyes > 0.02 && shut < 0.98) {
      const e = r * (0.3 + 0.045 * h.wide) * h.eyes;
      pen.ball(turn, on([0.775 - 0.1 * shut, d * 0.375, 0.085]), EYEBALL, [e, e, e * (1 - 0.93 * shut)], h.blink, [...look, h.pupil], true);
    }
    if (closed > 0.45 && h.eyes > 0.02) {
      // shut from joy ^ ^, asleep, or screwed up > <
      const k = smooth(closed, 0.45, 0.8);
      const lid = Array.from({ length: 9 }, (_, i) => {
        const u = i / 4 - 1;
        if (h.squeeze > 0.4) return skin(d * (0.26 + 0.215 * Math.sqrt(u * u + 0.02) * k), 0.045 - u * 0.125 * k);
        return skin(d * 0.375 + u * 0.185 * k, 0.055 + (h.happy > 0 ? 0.15 * (1 - u * u) - 0.03 : 0.04 - 0.105 * (1 - u * u)) * k);
      });
      pen.line(lid, r * 0.036 * k, INK);
    }
    if (h.cheeks > 0.01) {
      const k = Math.min(1, h.cheeks);
      const m = 0.6 + 0.4 * Math.sqrt(k);
      const c = r * (0.3 + 0.08 * h.cheeks);
      pen.ball(turn, on([0.64 * m, d * (0.44 + 0.13 * h.cheeks) * m, -0.36 * m]), TOY, [c, c * 1.05, c], lift, [...YELLOW, 2 + h.blush * h.mouth * k], true);
    }
    if (h.feelers > 0.02) {
      const feeler = Array.from({ length: 11 }, (_, i) => {
        const u = (i / 10) * h.feelers;
        return on([0.05, d * (0.24 + (0.34 + 0.28 * h.droop) * u * u) + h.sway * u * u, 0.9 + 0.5 * u - 0.42 * Math.max(h.droop, -0.3) * u ** 3]);
      });
      pen.line(feeler, r * 0.042, INK, r * 0.042, 1);
      const tip = r * 0.125 * Math.min(1, h.feelers);
      pen.ball(UPRIGHT, feeler[10]!, TOY, [tip, tip, tip], lift, [...CORAL, -1]);
    }
  }

  if (h.open > 0.06) {
    const z = -0.265 - 0.07 * h.open;
    const x = Math.sqrt(1 - z * z);
    const jaw = qmul(turn, qaxis(0, 1, 0, 0.36));
    pen.ball(jaw, on([x * 0.955, 0, z]), GLOSSY, [r * 0.085, r * (0.105 + 0.135 * h.open), r * (0.045 + 0.205 * h.open)], 0, [...MOUTH, 0]);
    const k = (h.open - 0.45) / 0.55;
    if (k > 0) pen.ball(jaw, on([x * 0.985, 0, z - 0.11 * h.open]), GLOSSY, [r * 0.08, r * 0.13 * k, r * 0.085 * k], 0, [...TONGUE, 0]);
  } else if (h.mouth > 0.05) {
    pen.line(Array.from({ length: 11 }, (_, i) => {
      const u = i / 5 - 1;
      return skin(u * 0.135 * h.mouth + h.tremble, -0.205 + 0.095 * (u * u - 0.5) * h.smile + h.tremble * Math.cos(u * 4));
    }), r * 0.032, INK);
    if (h.lick > 0 && h.lick < 1) {
      const g = r * Math.sqrt(Math.sin(Math.PI * h.lick));
      const y = (h.lick * 2 - 1) * 0.16;
      const z = -0.215 + 1.95 * y * y * h.smile;
      pen.ball(turn, on([Math.sqrt(1 - y * y - z * z) * 0.985, y, z]), GLOSSY, [g * 0.085, g * 0.11, g * 0.095], 0, [...TONGUE, 0]);
    }
  }
}

function drawButterfly(pen: Pen, { head, size, flap, late, lift }: NonNullable<Scene["butterfly"]>) {
  if (size < 0.02) return;
  const turn = qmul(AT_YOU, qmul(qaxis(0, 0, 1, head.turn), qmul(qaxis(0, 1, 0, head.nod), qaxis(1, 0, 0, head.tilt))));
  const at = (q: Quat, v: Vec3): Vec3 => {
    const o = rotate(q, v);
    return [head.p[0] + o[0] * size, head.p[1] + o[1] * size, head.p[2] + o[2] * size];
  };
  for (const d of [1, -1])
    PETALS.forEach(([round, far, wide, long, color, inside, follows], k) => {
      const wing = qmul(turn, qaxis(0, 0, 1, d * mix(flap, late, follows)));
      const petal = qmul(wing, qaxis(1, 0, 0, -d * round));
      const put = (x: number, out: number, s: Vec3, c: Vec3) =>
        pen.ball(petal, at(wing, [x, d * Math.sin(round) * out, Math.cos(round) * out]), TOY, [s[0] * size, s[1] * size, s[2] * size], lift, [...c, 0], true);
      const x = -0.08 - 0.035 * k;
      put(x, far, [0.066, wide, long], color);
      put(x + 0.05, far + 0.02, [0.036, wide * 0.62, long * 0.66], inside);
      put(x + 0.08, far + long * 0.42, [0.022, wide * 0.2, wide * 0.2], CREAM);
    });
  for (const [z, r] of [[-0.4, 0.175], [-0.63, 0.13]] as const) pen.ball(turn, at(turn, [-0.03, 0, z]), TOY, [r * size, r * size, r * size], lift, [...YELLOW, 0], true);
  drawHead(pen, { ...head, p: at(turn, [0.1, 0, 0.02]) }, size, lift);
}

function drawScene(pen: Pen, scene: Scene) {
  for (const b of scene.balls) pen.ball(UPRIGHT, b.p, TOY, [b.r, b.r, b.r], b.lift, [...b.color, 0], b.r > 0.22);
  if (scene.head) {
    drawHead(pen, scene.head);
    if (scene.sweat) {
      // down his temple, on our side of him
      const { slide, size } = scene.sweat;
      const { p: at, size: r } = scene.head;
      const g = size * (r / 0.56);
      const o = rotate(AT_YOU, [0.4, -r * (0.8 + 0.16 * Math.sin(slide * 2)), r * (0.72 - slide)]);
      const p: Vec3 = [at[0] + o[0], at[1] + o[1], at[2] + o[2]];
      if (g > 0.02) pen.ball(qmul(AT_YOU, qaxis(1, 0, 0, -0.3 + 0.3 * slide)), p, GLOSSY, [0.055 * g, 0.055 * g, 0.088 * g], 0, [...DROP, -1]);
    }
  }
  if (scene.butterfly) drawButterfly(pen, scene.butterfly);
  if (scene.heart && scene.heart.size > 0.02) {
    const { p, size, tilt } = scene.heart;
    pen.ball(qmul(AT_YOU, qaxis(1, 0, 0, tilt)), p, HEARTY, [0.3 * size, 0.4 * size, 0.36 * size], 1, [...HEART, 0], true);
  }
  for (const c of scene.crumbs) pen.ball(qaxis(1, 0.6, 0.3, c.turn), c.p, GLOSSY, [c.r * 1.25, c.r, c.r * 0.45], 0, [...CRUMB, 0]);
  if (scene.roll) {
    const { x, r } = scene.roll;
    const half = BLADE.at(x) - r * 0.6;
    if (half > 0.02) pen.line([[x, -half, r - 0.012], [x, half, r - 0.012]], r, GREEN);
  }
  pen.line(Array.from({ length: 13 }, (_, i): Vec3 => [LEAF.from + 0.1 - 0.62 * (i / 12), -0.02 - 0.17 * (i / 12) ** 2, -0.005 + 0.035 * (i / 12)]), 0.062, TWIG, 0.05);
}

/* -------------------------------------------------------------------------- */
/*  The loader                                                                */
/* -------------------------------------------------------------------------- */

const compile = (gl: WebGL2RenderingContext) => ({
  pageShader: program(gl, PAGE_VS, PAGE_FS),
  leafShader: program(gl, LEAF_VS, LEAF_FS),
  lineShader: program(gl, LINE_VS, LINE_FS),
  ballShader: program(gl, BALL_VS, BALL_FS),
});

/**
 * Draws the loader inside `element`. Returns null where WebGL2 isn't available.
 * It's made when it's about to be seen, and its shaders compile in the
 * background, so it never holds up the page it's on.
 */
export function createCaterpillar(element: HTMLElement, options: CaterpillarOptions = {}): Caterpillar | null {
  const canvas = document.createElement("canvas");
  canvas.setAttribute("aria-hidden", "true");
  const gl = canvas.getContext("webgl2", { alpha: true, antialias: true, premultipliedAlpha: true, powerPreference: "high-performance" });
  if (!gl) return null;

  let caterpillar: Caterpillar | null = null;
  let value = 0;
  let dark = options.dark ?? false;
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
        caterpillar = build(element, canvas, gl, shaders, { ...options, dark });
        caterpillar.set(value);
      };
      start();
    },
    { rootMargin: "100%" },
  );
  near.observe(element);

  return {
    set(to) {
      value = to;
      caterpillar?.set(to);
    },
    setDark(to) {
      dark = to;
      caterpillar?.setDark(to);
    },
    destroy() {
      near.disconnect();
      clearTimeout(later);
      caterpillar?.destroy();
      canvas.remove();
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    },
  };
}

function build(element: HTMLElement, canvas: HTMLCanvasElement, gl: WebGL2RenderingContext, shaders: ReturnType<typeof compile>, options: CaterpillarOptions): Caterpillar {
  const { still = false, number } = options;
  const { pageShader, leafShader, lineShader, ballShader } = shaders;
  const percent = (x: number) => `${(x * 100).toFixed(3)}%`;
  const [boxW, boxH] = [BOX.right - BOX.left, BOX.top - BOX.bottom];
  canvas.style.cssText = `position:absolute;pointer-events:none;max-width:none;left:${percent((VIEW.left - BOX.left) / boxW)};top:${percent((BOX.top - VIEW.top) / boxH)};width:${percent((VIEW.right - VIEW.left) / boxW)};height:${percent((VIEW.top - VIEW.bottom) / boxH)};opacity:${still ? 1 : 0};transition:opacity .3s`;

  // ---- what it's made of
  const pageData = pageShape();
  const page = upload(gl, pageData);
  const leaf = upload(gl, leafShape());
  const BALL = [4, 4, 4, 4];
  const bigRows = rowsOf(gl, 16, 72);
  const smallRows = rowsOf(gl, 16, 128);
  const lineRows = rowsOf(gl, 12, 160);
  const coarse = ballShape(6);
  const bigBalls = upload(gl, ballShape(12), BALL, bigRows.buffer);
  const bigShadows = upload(gl, coarse, BALL, bigRows.buffer);
  const smallBalls = upload(gl, coarse, BALL, smallRows.buffer);
  const lines = upload(gl, capsuleShape(), [4, 4, 4], lineRows.buffer);

  const pen: Pen = {
    ball: (turn, p, kind, size, extra, look, big) => (big ? bigRows : smallRows).add([...turn, ...p, kind, ...size, extra, ...look]),
    line(points, thick, color, thin = thick, pale = 0) {
      for (let i = 1; i < points.length; i++) {
        const at = (k: number) => mix(thick, thin, k / (points.length - 1));
        lineRows.add([...points[i - 1]!, at(i - 1), ...points[i]!, at(i), ...color, pale]);
      }
    },
  };

  // every light's shadow map is a tile of one texture
  const [tileW, tileH] = element.clientWidth < 520 ? [512, 360] : [768, 538];
  const shadows = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, shadows);
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, tileW * TILES, tileH * TILES);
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

  // looked up a second way: how deep it is, not whether it's lit
  const plainly = gl.createSampler()!;
  gl.samplerParameteri(plainly, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.samplerParameteri(plainly, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.bindSampler(2, plainly);

  // the small picture of the page's light
  const small = gl.createTexture();
  const smallBuffer = gl.createFramebuffer();
  gl.bindTexture(gl.TEXTURE_2D, small);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.bindFramebuffer(gl.FRAMEBUFFER, smallBuffer);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, small, 0);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  const quarter = (x: number) => Math.ceil(x / 4);

  let sharpness = Math.min(window.devicePixelRatio || 1, 2);
  function place() {
    const width = Math.max(1, Math.round(((element.clientWidth * (VIEW.right - VIEW.left)) / boxW) * sharpness));
    const height = Math.max(1, Math.round((width * (VIEW.top - VIEW.bottom)) / (VIEW.right - VIEW.left)));
    if (canvas.width === width && canvas.height === height) return;
    canvas.width = width;
    canvas.height = height;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, small);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, quarter(width), quarter(height), 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  }

  const acting = createActing(options);
  const { scene } = acting;
  let night = options.dark ? 1 : 0;
  let wantNight = night;

  // ---- drawing
  function writeNumber() {
    if (!number) return;
    const { x, y, turn, size } = scene.number;
    const moved = Math.abs(x) + Math.abs(y) + Math.abs(turn) + Math.abs(size - 1) > 0.002;
    const next = moved ? `translate(${x.toFixed(3)}em,${y.toFixed(3)}em) rotate(${turn.toFixed(3)}rad) scale(${size.toFixed(3)})` : "";
    if (number.style.transform !== next) number.style.transform = next;
  }

  const lightMatrices = new Float32Array(LIGHTS.flat(2));
  const drawn = [ballShader, lineShader, leafShader, pageShader];
  /**
   * Draws the first few things, or all of them, and says whether that was everything. The graphics chip gets each
   * material ready the first time it's drawn, which takes a moment, so it starts with one and adds one a frame.
   */
  function draw(parts = Infinity) {
    const next = () => parts-- > 0;
    bigRows.count = smallRows.count = lineRows.count = 0;
    drawScene(pen, scene);
    for (const rows of [bigRows, smallRows, lineRows]) rows.send();
    writeNumber();
    const leafy = scene.front < 3.5;
    for (const s of drawn) {
      gl.useProgram(s.p);
      gl.uniform1i(s.at("uShadows"), 0);
      gl.uniformMatrix3fv(s.at("uLights"), false, lightMatrices);
      gl.uniform2f(s.at("uScreen"), canvas.width, canvas.height);
      gl.uniform1f(s.at("uNight"), smooth(night));
      gl.uniform1i(s.at("uDepths"), 2);
      if (s === pageShader) gl.uniform1i(s.at("uSmall"), 1);
      if (s === leafShader) gl.uniform2f(s.at("uThere"), scene.front, scene.reveal);
    }
    const show = (unit: number, texture: WebGLTexture | null) => {
      gl.activeTexture(unit);
      gl.bindTexture(gl.TEXTURE_2D, texture);
    };
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.disable(gl.BLEND);

    // 1. what each light can see
    for (const unit of [gl.TEXTURE0, gl.TEXTURE1, gl.TEXTURE2]) show(unit, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, shadowBuffer);
    gl.viewport(0, 0, tileW * TILES, tileH * TILES);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.POLYGON_OFFSET_FILL);
    gl.polygonOffset(1.2, 2);
    for (const s of drawn) {
      if (!next()) break;
      if (s === leafShader && !leafy) continue;
      gl.useProgram(s.p);
      gl.uniform1i(s.at("uCasting"), 1);
      for (let i = 0; i < LIGHTS.length; i++) {
        // thin lines don't matter to the sky
        if (s === lineShader && i >= SUNS) break;
        gl.viewport((i % TILES) * tileW, Math.floor(i / TILES) * tileH, tileW, tileH);
        gl.uniformMatrix3fv(s.at("uLight"), false, lightMatrices.subarray(i * 9, i * 9 + 9));
        if (s === pageShader) page(1, pageData.near);
        else if (s === leafShader) leaf();
        else if (s === lineShader) lines(lineRows.count);
        else {
          bigShadows(bigRows.count);
          smallBalls(smallRows.count);
        }
      }
      gl.uniform1i(s.at("uCasting"), 0);
    }
    gl.disable(gl.POLYGON_OFFSET_FILL);

    // 2. the small picture of the page's light
    show(gl.TEXTURE0, shadows);
    show(gl.TEXTURE2, shadows);
    gl.disable(gl.DEPTH_TEST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, smallBuffer);
    gl.viewport(0, 0, quarter(canvas.width), quarter(canvas.height));
    gl.clearColor(1, 0.5, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (next()) {
      gl.useProgram(pageShader.p);
      gl.uniform1i(pageShader.at("uAhead"), 1);
      page();
      gl.uniform1i(pageShader.at("uAhead"), 0);
    }
    gl.enable(gl.DEPTH_TEST);

    // 3. the picture, from the front to the back
    show(gl.TEXTURE1, small);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    if (next()) {
      gl.useProgram(ballShader.p);
      bigBalls(bigRows.count);
      smallBalls(smallRows.count);
    }
    if (next()) {
      gl.useProgram(lineShader.p);
      lines(lineRows.count);
    }
    if (next() && leafy) {
      gl.useProgram(leafShader.p);
      leaf();
    }
    if (next()) {
      gl.useProgram(pageShader.p);
      page();
    }
    gl.bindVertexArray(null);
    return parts >= 0;
  }

  // ---- the loop: runs while there's something to see, sleeps when there isn't
  let frame = 0;
  let before = 0;
  let onScreen = true;
  let gone = false;
  let warm = still ? 0 : 1; // how much of the picture it has got ready, then 0
  let drawing: WebGLSync | null = null; // tells when the last part is done

  // a slow device gets a softer picture rather than a slow one, unless softer turns out to be no quicker
  const sharpest = sharpness;
  const softest = Math.min(sharpest, 0.85);
  const gaps: number[] = [];
  let atFirst = 0;
  let tried = false;
  function keepPace(gap: number) {
    if (tried || gaps.push(gap) < 12) return;
    const usual = gaps.sort((a, b) => a - b)[6]!;
    gaps.length = 0;
    if (usual < 0.02) return;
    if (sharpness === sharpest) atFirst = usual;
    if (sharpness > softest) sharpness = Math.max(softest, sharpness * 0.75);
    else {
      tried = true;
      if (usual > atFirst * 0.8) sharpness = sharpest;
    }
    place();
  }

  const busy = () => onScreen && !gone && !still && (night !== wantNight || acting.busy());
  function tick(now: number) {
    frame = 0;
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
      if (warm || busy()) frame = requestAnimationFrame(tick);
      return;
    }
    const gap = Math.min((now - before) / 1000, 0.05);
    before = now;
    if (gap > 0) {
      keepPace(gap);
      night += clamp(wantNight - night, -gap * 1.6, gap * 1.6);
      acting.step(gap);
    }
    draw();
    if (busy()) frame = requestAnimationFrame(tick);
  }
  function wake() {
    if (frame || gone || !onScreen || still) return;
    before = performance.now();
    frame = requestAnimationFrame(tick);
  }
  /** Reduced motion: he's simply where your progress has got him. */
  function settle() {
    night = wantNight;
    acting.settle();
    draw();
  }

  const resize = new ResizeObserver(() => {
    place();
    if (!frame) draw();
  });
  resize.observe(element);
  const watch = new IntersectionObserver(([entry]) => {
    onScreen = entry?.isIntersecting ?? true;
    if (busy()) wake();
  });
  watch.observe(element);
  element.appendChild(canvas);
  place();
  if (still) settle();
  else frame = requestAnimationFrame(tick);

  return {
    set(to) {
      acting.set(clamp(to, 0, 100));
      if (still) settle();
      else wake();
    },
    setDark(dark) {
      wantNight = dark ? 1 : 0;
      if (still) settle();
      else wake();
    },
    destroy() {
      gone = true;
      if (number) number.style.transform = "";
      cancelAnimationFrame(frame);
      resize.disconnect();
      watch.disconnect();
    },
  };
}
