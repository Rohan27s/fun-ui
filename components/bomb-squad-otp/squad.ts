/**
 * Bomb squad OTP - the drawing.
 *
 * One WebGL2 canvas over a plain text field, no libraries and no pictures.
 * The squad, the boxes and the bomb are real shapes in real light, and every
 * strand of fluff is there: thousands of thin ribbons a chick, combed by the
 * graphics chip. The page under them has no colour of its own here, it only
 * gets darker and lighter, so it all sits on any background. What happens is
 * in story.ts. React users want BombSquadOtp.tsx.
 *
 * MIT licensed. Made by Rohan Gotwal - https://x.com/rohangotwal
 */
import {
  BOMB, BOX, CHICK, FUSE, TAU, boxX, clamp, createStory, fuseX, mix, mix3, normalize,
  type Chick, type Path, type Scene, type Story, type StoryOptions, type Vec3,
} from "./story";

export interface SquadOptions extends StoryOptions {
  /** Moonlight instead of sun, for dark pages. */
  dark: boolean;
  /** Leave the page's own light alone: whoever listens to onLight takes care of it. */
  shared: boolean;
  /** 1 as usual, 0 when only the spark is lit, up to 2 when it goes off. */
  onLight: (light: number) => void;
  /** How loud the fuse is, and where, from -1 to 1. */
  onFuse: (loud: number, where: number) => void;
  /** The graphics chip had something better to do. Show something plain. */
  onLost: () => void;
}

export interface Squad extends Pick<Story, "type" | "check" | "answer" | "focus"> {
  setDark(dark: boolean): void;
  /** Somebody's pointer, in pixels from the top left of the element. */
  notice(x: number, y: number): void;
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
  return [v[0] + w * tx + y * tz - z * ty, v[1] + w * ty + z * tx - x * tz, v[2] + w * tz + x * ty - y * tx];
};
const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const UPRIGHT: Quat = [0, 0, 0, 1];

/* -------------------------------------------------------------------------- */
/*  The view                                                                  */
/* -------------------------------------------------------------------------- */

/** What the element covers for this many boxes, and how far the canvas reaches past it. */
export function frameFor(count: number) {
  const left = fuseX(count) - 0.14;
  const right = BOMB.p[0] + BOMB.r + 0.14;
  const [top, bottom] = [2.62, -0.62];
  return { left, right, top, bottom, aspect: (right - left) / (top - bottom), row: [boxX(0, count) - BOX.width / 2, boxX(count - 1, count) + BOX.width / 2] as const };
}
const PAST = { x: 1.5, top: 2.3, bottom: 1.5 };

/** The camera looks down a little, from in front. */
const EYE = 30;
const DOWN = (20 * Math.PI) / 180;
const [SIN, COS] = [Math.sin(DOWN), Math.cos(DOWN)];
const LEVEL = 0.64;
/** Up on the screen, and towards you. */
const UP: Vec3 = [0, SIN, COS];
const TO_YOU: Vec3 = [0, -COS, SIN];

/** The sun is behind your left shoulder. */
const SUN = normalize([-0.52, -0.8, 0.95]);
const SUN_RIGHT = normalize(cross([0.02, 1, 0.01], SUN));
const SUN_UP = cross(SUN, SUN_RIGHT);

/* -------------------------------------------------------------------------- */
/*  Shaders                                                                   */
/* -------------------------------------------------------------------------- */

const f = (x: number) => x.toFixed(5);
const v3 = (v: readonly number[]) => `vec3(${v.map(f).join(",")})`;

const CAMERA = /* glsl */ `
precision highp float;
uniform bool uCasting;
uniform vec4 uView;    // the middle of the canvas and half its size
uniform vec3 uCamera;  // where it's pushed to, and how close
uniform vec3 uMiddle, uReach;
const vec3 SUN = ${v3(SUN)}, SUN_RIGHT = ${v3(SUN_RIGHT)}, SUN_UP = ${v3(SUN_UP)}, UP = ${v3(UP)}, YOU = ${v3(TO_YOU)};
vec4 camera(vec3 p) {
  if (uCasting) {
    p -= uMiddle;
    return vec4(vec3(dot(p, SUN_RIGHT), dot(p, SUN_UP), -dot(p, SUN)) / uReach, 1.);
  }
  p -= vec3(uView.x + uCamera.x, 0., ${f(LEVEL)} + uCamera.y);
  float w = ${f(EYE)} - dot(p, YOU);
  vec2 c = vec2(p.x, dot(p, UP)) * (${f(EYE)} / w) * uCamera.z;
  return vec4((c + vec2(0., ${f(LEVEL * COS)} - uView.y)) / uView.zw * w, w * 1.459 - 34.4, w);
}
vec3 spin(vec4 q, vec3 v) { return v + 2. * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
`;

const LIGHT = /* glsl */ `
precision highp sampler2DShadow;
uniform sampler2DShadow uShadows;
uniform float uDusk;
uniform vec4 uFire;  // the spark, or the bang: where, and how bright
uniform vec4 uBomb;  // where it is, and how big
uniform vec2 uRow;   // where the boxes start and end
const vec3 FIRE = vec3(1., .47, .145), PAGE = vec3(.485, .694, .855);
vec3 sunColor() { return mix(vec3(1., .945, .865), vec3(.030, .045, .085), uDusk); }
vec3 skyColor() { return mix(vec3(.965, .975, .990), vec3(.070, .120, .265), uDusk); }
vec3 around() { return mix(vec3(.120, .115, .105), vec3(.010, .017, .036), uDusk); }

/** How much of the sun reaches p: a few looks in a circle this wide. */
float sunny(vec3 p, float wide, int looks, float turn) {
  p -= uMiddle;
  vec3 c = vec3(dot(p, SUN_RIGHT), dot(p, SUN_UP), -dot(p, SUN)) / uReach * .5 + .5;
  if (max(abs(c.x - .5), abs(c.y - .5)) > .494) return 1.;
  float s = 0.;
  for (int k = 0; k < looks; k++) {
    float a = turn + float(k) * 2.4;
    s += textureLod(uShadows, vec3(c.xy + vec2(cos(a), sin(a)) * sqrt((float(k) + .5) / float(looks)) * wide * .5 / uReach.xy, c.z - .0012), 0.);
  }
  return s / float(looks);
}
/** The spark is in front of the boxes, so whatever is behind them only sees it over the top. */
float overTheBoxes(vec3 p) {
  const float FRONT = ${f(-BOX.depth / 2)};
  if (p.y < FRONT + .03 || uFire.y > FRONT) return 1.;
  float across = (FRONT - uFire.y) / (p.y - uFire.y), x = mix(uFire.x, p.x, across);
  float top = uFire.z + (${f(BOX.height)} - uFire.z) / across;
  return 1. - smoothstep(uRow.x - .12, uRow.x + .06, x) * smoothstep(uRow.y + .12, uRow.y - .06, x) * smoothstep(.16, -.10, p.z - top);
}
/** ...and the bomb gets in its way too. */
float pastTheBomb(vec3 p) {
  vec3 to = uFire.xyz - p, o = uBomb.xyz - p, d = normalize(to);
  float along = dot(o, d);
  return along < 0. || along > length(to) ? 1. : smoothstep(uBomb.w * .80, uBomb.w * 1.15, length(o - d * along));
}
float shine(vec3 n, vec3 l, float rough) {
  vec3 h = normalize(l + YOU);
  float a2 = pow(rough, 4.), nh = max(dot(n, h), 0.), nl = max(dot(n, l), 0.), nv = max(dot(n, YOU), .05);
  float d = nh * nh * (a2 - 1.) + 1., k = (rough + 1.) * (rough + 1.) / 8.;
  float f = .04 + .96 * pow(clamp(1. - dot(h, YOU), 0., 1.), 5.);
  return a2 / (3.14159 * d * d) * f / (4. * (nl * (1. - k) + k) * (nv * (1. - k) + k)) * nl;
}
/** All the light on a surface at p facing n. \`wrap\` lets it reach round the side, \`open\` is how much sky it sees. */
vec3 light(vec3 p, vec3 n, float wrap, float rough, float open, int looks, out vec3 gloss) {
  float s = sunny(p + n * .014, .05, looks, 0.);
  vec3 c = sunColor() * .84 * max((dot(n, SUN) + wrap) / (1. + wrap), 0.) * s
    + skyColor() * .38 * (.57 + .43 * n.z) * open
    + PAGE * skyColor() * .17 * (1. - n.z) * smoothstep(-.45, .75, p.z) * open
    + around() * (.5 + .5 * open);
  gloss = sunColor() * s * shine(n, SUN, rough) + skyColor() * .02 * open;
  if (uFire.w > 0.) {
    vec3 to = uFire.xyz - p;
    float far = dot(to, to), f = overTheBoxes(p) * uFire.w * 1.35 / (pow(far, .72) + .20);
    to /= sqrt(far);
    c += FIRE * f * max((dot(n, to) + wrap) / (1. + wrap), 0.);
    gloss += FIRE * f * shine(n, to, max(rough, .25)) * 1.2;
  }
  return c;
}
/** Linear light to screen colour, rolling off the brightest parts. */
vec3 develop(vec3 c) {
  c *= 1.08;
  float p = max(c.r, max(c.g, c.b));
  if (p > .8) {
    float n = 1. - .04 / (p - .6);
    c = mix(c * n / p, vec3(n), 1. - 1. / (.1 * (p - n) + 1.));
  }
  return mix(c * 12.92, 1.055 * pow(max(c, 1e-5), vec3(1. / 2.4)) - .055, step(.0031308, c));
}
`;

const PIXEL = /* glsl */ `
uniform sampler2D uNoise;
uniform vec2 uScreen;
/** Clouds, at any size. Two different ones, and plain bumps. */
float clouds(vec2 p) { return texture(uNoise, p / 8.).r; }
vec2 clouds2(vec2 p) { return texture(uNoise, p / 8.).rb; }
float bumps(vec2 p) { return texture(uNoise, p / 32.).g; }
float speck(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * .1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
/** Turns the looks differently at every pixel, so no edge shows. */
float shuffle() { return fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))); }
float rounded(vec2 p, vec2 size, float r) { vec2 d = abs(p) - size + r; return length(max(d, 0.)) + min(max(d.x, d.y), 0.) - r; }
float segment(vec2 p, vec2 a, vec2 b) { vec2 q = p - a, d = b - a; return length(q - d * clamp(dot(q, d) / dot(d, d), 0., 1.)); }
/** 1 inside, 0 outside, however big it is on the screen. */
float inside(float d, float soft) { float w = max(soft, fwidth(d) * .75); return smoothstep(w, -w, d); }
vec3 soot(vec2 p) { float n = clouds(p * 3.1); return vec3(.0165, .0155, .0155) * (.75 + 1.1 * n * n + .30 * bumps(p * 26.)); }
/** Everything fades out before the edge of the canvas, so nothing is cut in half. */
float edges() {
  vec2 e = gl_FragCoord.xy / uScreen;
  return smoothstep(0., .07, e.x) * smoothstep(1., .93, e.x) * smoothstep(0., .10, e.y) * smoothstep(1., .90, e.y);
}
`;

/* ---- the page: it only gets darker and lighter --------------------------- */

const FLOOR_VS = /* glsl */ `#version 300 es
${CAMERA}
layout(location = 0) in vec3 aPlace;
out vec3 vPlace;
void main() { vPlace = aPlace; gl_Position = camera(aPlace); }`;

const FLOOR_FS = /* glsl */ `#version 300 es
${CAMERA}${LIGHT}${PIXEL}
in vec3 vPlace;
out vec4 color;
uniform float uMark, uMarked, uScorch, uShade, uNight, uFuseX;
void main() {
  vec3 p = vPlace;
  vec3 sun = sunColor() * .84 * SUN.z, sky = skyColor() * .38, full = sun + sky + around();

  // the sun, softer the further away the thing that's in its way
  float s = sunny(p, .035 + .30 * clamp(p.y + .1, 0., 1.6), 20, 6.2832 * shuffle());
  s = mix(s, 1., smoothstep(2.4, 4.2, abs(p.y)));
  // and the sky, behind the boxes and under the bomb
  vec2 d = max(max(vec2(uRow.x, -.10) - p.xy, p.xy - vec2(uRow.y, .10)), 0.);
  float wall = length(d), open = 1. - .5 * (1. - wall / sqrt(wall * wall + 1.2)) - .22 * exp(-wall * 13.);
  vec3 b = uBomb.xyz - p;
  float far = dot(b, b);
  if (uBomb.w > 0.) open *= 1. - clamp(b.z / sqrt(far) * uBomb.w * uBomb.w / far, 0., 1.) * .92;
  vec3 k = (sun * s + sky * open + around() * (.4 + .6 * open)) / full;
  k = mix(vec3(dot(k, vec3(.3, .5, .2))), k, .4);

  // where the fuse burnt, and where the last bomb stood
  float along = p.x - uFuseX, y = p.y - ${f(FUSE.y)} - ${f(FUSE.wave)} * sin(p.x * ${f(FUSE.waves)} + ${f(FUSE.starts)});
  float mark = smoothstep(-.02, .08, along) * (1. - smoothstep(uMark - .10, uMark, min(along, 20.))) * smoothstep(2., 1.35, p.x);
  k *= 1. - .50 * uMarked * mark * smoothstep(.10, .01, abs(y) + .07 * (clouds(p.xy * 8.) - .5));
  if (uScorch > 0.) {
    vec2 q = p.xy - ${`vec2(${f(BOMB.p[0])}, ${f(BOMB.p[1])})`};
    float way = atan(q.y, q.x);
    float ray = 1.05 + .9 * pow(bumps(vec2(way * 7. + 9., 1.5)), 2.) + .35 * bumps(vec2(way * 19., 4.5));
    k *= mix(vec3(1), vec3(.060, .056, .056), uScorch * clamp(1.25 * smoothstep(ray, ray * .18, length(q) + .35 * (clouds(p.xy * 3.) - .5)), 0., 1.));
  }

  vec3 page = mix(PAGE, vec3(.008, .013, .036), uNight), now = page * full * k;
  float fire = 0.;
  if (uFire.w > 0.) {
    vec3 to = uFire.xyz - p;
    float r = dot(to, to);
    fire = overTheBoxes(p) * pastTheBomb(p) * uFire.w * 1.35 / (pow(r, .72) + .20) * max(to.z / sqrt(r), 0.) * smoothstep(9.5, .5, r);
    fire /= 1. + .6 * fire * (1. - uDusk);
  }
  vec3 plain = develop(page * full), glow = develop(now + mix(page, vec3(.10, .11, .15), uNight) * FIRE * fire) - develop(now);
  vec3 ratio = pow(k, vec3(1. / 2.2));
  float least = min(ratio.r, min(ratio.g, ratio.b)), e = edges();
  // the page's own dusk, when nobody else takes care of it
  vec2 middle = pow(abs(gl_FragCoord.xy / uScreen * 2. - 1.), vec2(3.5));
  float shade = uShade * smoothstep(1., .55, pow(middle.x + middle.y, 1. / 3.5));
  vec3 over = plain * (ratio - least);
  float dark = (1. - least) * e;
  color = vec4(plain * shade * (1. - dark) + (over + glow) * e, 1. - (1. - shade) * (1. - dark));
}`;

/* ---- everything solid ---------------------------------------------------- */

const SOLID_VS = /* glsl */ `#version 300 es
${CAMERA}
layout(location = 0) in vec3 aPlace;
layout(location = 1) in vec3 aFacing;
layout(location = 2) in vec4 iTurn;
layout(location = 3) in vec3 iPlace;
layout(location = 4) in vec4 iSize;
layout(location = 5) in vec4 iColor;
layout(location = 6) in vec4 iLook;
out vec3 vPlace, vFacing, vLocal, vFlat;
flat out vec4 vSize, vColor, vLook;
void main() {
  vSize = iSize; vColor = iColor; vLook = iLook;
  vLocal = aPlace; vFlat = aFacing;
  vPlace = spin(iTurn, aPlace * iSize.xyz) + iPlace;
  vFacing = spin(iTurn, normalize(aFacing / iSize.xyz));
  gl_Position = camera(vPlace);
}`;

const CAST_FS = /* glsl */ `#version 300 es
precision highp float;
out vec4 color;
void main() { color = vec4(1); }`;

const solid = (paint: string) => /* glsl */ `#version 300 es
${CAMERA}${LIGHT}${PIXEL}
in vec3 vPlace, vFacing, vLocal, vFlat;
flat in vec4 vSize, vColor, vLook;
out vec4 color;
${paint}`;

/** Lids, cheeks and feathers: lit like the fluff they're part of. */
const SKIN = /* glsl */ `
vec3 warmth(vec3 lit, float soot) {
  float even = dot(lit, vec3(.3, .5, .2));
  lit = mix(lit, even * mix(vec3(1.06, .98, .86), vec3(1.22, .96, .66), uDusk), mix(.62, .80, uDusk) * (1. - soot));
  return lit + vec3(.095, .070, .034) * (1. - .75 * uDusk) * (1. - soot);
}`;

const TOY_FS = solid(/* glsl */ `
${SKIN}
void main() {
  vec3 n = normalize(vFacing), gloss;
  // fluff underneath the fluff
  if (vLook.x > .5) {
    float s = vColor.a, open = mix(1., smoothstep(-.12, .34, vPlace.z - ${f(BOX.height)}) * .5 + .5, vLook.y);
    vec3 lit = warmth(light(vPlace + n * .115, n, .55, .7, open, 6, gloss), s);
    color = vec4(develop(mix(vColor.rgb, vec3(.010, .0095, .0095), s) * lit * mix(.86, .5, s)), 1);
    return;
  }
  vec3 lit = light(vPlace, n, .15, .45, 1., 6, gloss);
  float even = dot(lit, vec3(.3, .5, .2));
  lit = mix(lit, even * vec3(1.25, .95, .6), .75 * uDusk) + vec3(.06, .05, .04) * uDusk;
  color = vec4(develop(vColor.rgb * lit + gloss * vColor.a), 1);
}`);

const BOX_FS = solid(/* glsl */ `
uniform sampler2D uDigits;
float dots(vec2 p, float many) {
  vec2 i = floor(p), f = fract(p);
  float r = .07 + .21 * speck(i + 71.) * speck(i + 5.);
  return step(1. - many, speck(i + 3.1)) * smoothstep(r, r * .55, length(f - .3 - .4 * vec2(speck(i + 11.), speck(i + 47.))));
}
void main() {
  vec3 n = normalize(vFacing), gloss, c = mix(vec3(.985, .985, .98), vec3(.040, .470, .150), vLook.w);
  vec2 q = vLocal.xz - vec2(0., ${f(BOX.height / 2)});
  float front = smoothstep(.55, .9, -vFlat.y), edge = rounded(q, vec2(${f(BOX.width / 2)}, ${f(BOX.height / 2)}), .27), rough = .35;

  // the line round it: thin and grey, or dark when it's next
  float next = min(vLook.y, 1.);
  c = mix(c, mix(vec3(.50, .55, .62), vec3(.012, .013, .016), next), inside(abs(edge + .060) - .018, .0035) * front * mix(.22, 1., next) * (1. - vLook.w));
  if (vLook.y > 1.5) c = mix(c, vec3(.020, .130, .780), inside(rounded(q, vec2(.015, .245), .012), .003) * front);
  if (vLook.x > -.5) {
    vec2 u = q / (1.10 * max(vSize.w, .02)) + .5;
    if (u.x > 0. && u.x < 1. && u.y > 0. && u.y < 1.) {
      float d = texture(uDigits, vec2((mod(vLook.x, 5.) + u.x) / 5., (floor(vLook.x / 5.) + 1. - u.y) / 2.)).a;
      c = mix(c, mix(vec3(.0125, .0130, .0160), vec3(.99), vLook.w), d * front);
    }
  }
  // soot, more of it the closer to the bomb
  if (vLook.z > 0.) {
    float far = length(vec2(vPlace.x - ${f(BOMB.p[0])}, vPlace.z - .7)), w = clamp(1.10 - far * .17, 0., 1.);
    float m = smoothstep(.12, .95, 1.40 - far * .318 + .85 * (clouds(vPlace.xz * 2.6 + vColor.a * 5.) - .47) + .22 * (clouds(vPlace.xz * 9. + 3.) - .5) - .12 * front + .10 * smoothstep(-.16, .02, edge));
    vec2 s = vPlace.xz;
    m = max(m, max(max(dots(s * 8. + vColor.a * 9., .42 * w), dots(s * 15. + vColor.a * 3., .40 * w)), dots(s * 5. + 1.7, .22 * w)) * (.55 + .45 * w) * front);
    c = mix(c, soot(s * 1.4) * 1.15, clamp(m, 0., 1.) * vLook.z * .95);
    rough = mix(.35, .8, m);
  }
  float open = mix(.45, 1., smoothstep(-.05, .55, vPlace.z)) * mix(1., .55, smoothstep(.5, 1., abs(vFlat.x)));
  vec3 lit = light(vPlace, n, .10, rough, open, 6, gloss);
  color = vec4(develop(c * lit + gloss * .6 * smoothstep(.02, .5, c.r) + c * skyColor() * .08 * pow(clamp(1. - dot(n, YOU), 0., 1.), 3.)), 1);
}`);

const EYE_FS = solid(/* glsl */ `
${SKIN}
void main() {
  // vLook is where it looks, and how big the dark part is. vSize.w is how far the lid is down
  vec3 n = normalize(vFacing), l = normalize(vFlat), to = normalize(vLook.xyz), gloss;
  float k = dot(l, to), pupil = smoothstep(vLook.w - .022, vLook.w + .022, k), deep = (k - vLook.w) / (1. - vLook.w);
  vec3 off = l - to * k;
  float low = smoothstep(-.02, .66, -off.z), way = atan(off.z, off.x);
  vec3 iris = mix(vec3(.0125, .0070, .0050), vec3(.560, .235, .060), pow(low, 1.4)) * (.72 + .56 * bumps(vec2(way * 8. + 20., 3.5))) * mix(.16, 1., smoothstep(0., .17, deep));
  iris = mix(iris, vec3(.0050, .0045, .0050), smoothstep(.30, .42, deep + .05 * low));
  float open = mix(.50, 1., smoothstep(1.02, .34, l.z)) * mix(.62, 1., smoothstep(.28, .80, -l.y));
  vec3 white = vec3(.955, .945, .935) * mix(vec3(.93, .80, .74), vec3(1), open) * mix(.80, 1., open);
  vec3 lit = light(vPlace, n, .35, .16, 1., 6, gloss);
  vec3 c = mix(white, iris, pupil) * (lit * .95 + mix(.06, .10, uDusk)) + gloss * .35;

  // a window, a lamp, and the light from below
  c = mix(c, vec3(mix(1.12, .80, uDusk)), smoothstep(.9445, .9525, dot(l, normalize(vLook.xyz + vec3(-.33, 0., .44)))) * pupil);
  c = mix(c, vec3(mix(.95, .60, uDusk)), smoothstep(.9920, .9950, dot(l, normalize(vLook.xyz + vec3(.21, 0., .53)))) * pupil * .8);
  vec3 under = normalize(vLook.xyz + vec3(.36, 0., -.36));
  c += vec3(.62, .60, .58) * smoothstep(.972, .985, dot(l, under)) * (1. - smoothstep(.972, .988, dot(l, normalize(under + vec3(-.10, 0., .11))))) * pupil * (1. - .6 * uDusk);

  if (vSize.w > .005) {
    float shut = smoothstep(.84, .92, vSize.w), edge = l.z - max(1.02 - 1.70 * vSize.w, -.50) - .16 * l.x * l.x * shut;
    vec3 lid = mix(mix(vec3(1., .790, .300), vec3(1., .700, .270), smoothstep(.2, -.9, l.z)), soot(vPlace.xz * 1.3) * 1.7, vColor.a);
    lid *= mix(1., mix(.72, 1., smoothstep(0., .40, edge)), step(0., edge));
    lid = mix(lid, mix(vec3(.045, .020, .012), vec3(.62, .60, .57), vColor.a * shut), smoothstep(.075, .035, abs(edge - .02)) * smoothstep(1., .80, abs(l.x)));
    c = mix(c, lid * warmth(lit, vColor.a), max(smoothstep(-.02, .02, edge), shut));
  }
  color = vec4(develop(c), 1);
}`);

const BEAK_FS = solid(/* glsl */ `
void main() {
  // vLocal.y runs to the tip, vLook.x is 1 for the upper half
  vec3 n = normalize(vFacing), gloss, c = vColor.rgb;
  float u = clamp(vLocal.z, 0., 1.), s = vColor.a;
  c = mix(c, vec3(1., .560, .075), .70 * smoothstep(.42, 0., u) * smoothstep(.45, .95, abs(vFlat.x)));
  c = mix(c, vec3(.930, .220, .022), .55 * smoothstep(.55, 1., u)) * (1. + .10 * (bumps(vec2(vLocal.x * 5., u * 9.)) - .5));
  float nostril = length(vec2((abs(vLocal.x) - .40) / .115, (u - .34) / .075)) + step(vLocal.y, 0.) * 9. + step(vLook.x, .5) * 9.;
  c = mix(c, vec3(.150, .028, .008), smoothstep(1.12, .80, nostril));
  float dirty = clamp(s * (.50 + 1.5 * (clouds(vLocal.xz * 1.9 + vLook.y * 7.) - .18)), 0., .93);
  c = mix(c, soot(vLocal.xz) * 1.2, dirty);
  vec3 lit = light(vPlace, n, .32, .30, 1., 6, gloss);
  color = vec4(develop(c * lit + gloss * mix(.95, .25, dirty) + c * skyColor() * .14 * pow(clamp(1. - dot(n, YOU), 0., 1.), 2.5)), 1);
}`);

const BOMB_FS = solid(/* glsl */ `
uniform float uNight;
void main() {
  vec3 n = normalize(vFacing), gloss, lit = light(vPlace, n, 0., .42, mix(.35, 1., smoothstep(0., .9, vPlace.z)), 8, gloss), r = reflect(-YOU, n);
  float rim = .05 + .95 * pow(clamp(1. - dot(n, YOU), 0., 1.), 4.5);
  vec3 c = vec3(.014, .0145, .016) * lit + gloss * 1.35 + mix(PAGE * .50, vec3(.66, .72, .78), smoothstep(-.25, .75, r.z)) * mix(1., .07, uDusk) * rim * .75;
  // a window somewhere behind you
  const vec3 WINDOW = normalize(vec3(-.42, -.60, .68));
  vec3 side = normalize(cross(WINDOW, vec3(0, 0, 1)));
  vec2 at = vec2(dot(r, side), dot(r, cross(side, WINDOW))) / max(dot(r, WINDOW), .05);
  c += vec3(.62, .66, .70) * mix(1., .022, uDusk) * smoothstep(.05, -.05, rounded(at, vec2(.30, .38), .16)) * step(0., dot(r, WINDOW));
  c += vec3(.026, .028, .034) * uNight * (.6 + .4 * n.z) * (1. - .6 * uDusk);  // black on black needs a hand
  color = vec4(develop(c), 1);
}`);

const HAT_FS = solid(/* glsl */ `
/** Leans the surface by the slope of h. */
vec3 bumped(vec3 n, float h) {
  vec3 a = dFdx(vPlace), b = dFdy(vPlace), r1 = cross(b, n), r2 = cross(n, a);
  float d = dot(a, r1);
  return normalize(abs(d) * n - sign(d) * (dFdx(h) * r1 + dFdy(h) * r2));
}
void main() {
  // vLook.x is which of the four it belongs to
  vec3 n = normalize(vFacing), l = vLocal, gloss, c = vColor.rgb;
  vec2 p = l.xy * 1.6 + l.z * vec2(.5, .9) + vLook.x * 3.1;
  float way = atan(l.x, -l.y), rough = .44, dirty = smoothstep(.10, .55, vColor.a * 1.10 - clouds(p * 2.2) * .75);

  if (dot(n, YOU) < 0.) {
    // looking into it: leather straps
    n = -n;
    c *= .34;
    const vec3 TAN = vec3(.330, .205, .095);
    c = mix(c, TAN * .85, smoothstep(.052, .044, min(abs(l.x - l.y), abs(l.x + l.y)) * .7071) * step(.10, l.z));
    c = mix(c, TAN * (.8 + .2 * step(.5, fract(way * 9.))), smoothstep(.012, 0., abs(l.z - .085) - .050));
    c = mix(c, soot(p) * 1.2, dirty * .85);
    color = vec4(develop(c * (light(vPlace, n, .35, .8, .8, 4, gloss) * .8 + skyColor() * .10)), 1);
    return;
  }
  float h = .0011 * bumps(l.xz * 34. + l.y * 19.) + .0012 * bumps(l.xy * 17.);
  c *= .93 + .14 * clouds(p * 3.);
  // the groove above the rim, and the rim where the paint wore off
  float groove = smoothstep(.010, .003, abs(l.z - .022));
  h -= .004 * groove;
  c *= 1. - .42 * groove;
  c = mix(c, vec3(.330, .345, .240), smoothstep(0., -.030, l.z) * smoothstep(.625, .65, clouds(vec2(way * 7., l.z * 22.) + vLook.x * 3.1)) * .40);
  c *= 1. + .16 * smoothstep(-.005, -.040, l.z);
  // rivets
  float rivet = 9.;
  for (int k = 0; k < 6; k++) rivet = min(rivet, length(vec2((way - (float(k) - 2.5) * 1.0472 - (k < 3 ? -.10 : .10)) * .53, l.z - .150)));
  h += .011 * sqrt(max(1. - rivet * rivet / (.0255 * .0255), 0.));
  c *= 1. - .34 * smoothstep(.036, .026, rivet) * smoothstep(.022, .027, rivet);
  c = mix(c, c * 1.28 + .012, smoothstep(.024, .018, rivet));
  // the badge: a bomb on yellow
  vec2 b = vec2(l.x, dot(l - vec3(0., -.490, .285), vec3(0., .42, .907))) / .118 + 9. * step(0., l.y);
  float r = length(b), badge = inside(r - 1., .03);
  h += .0030 * smoothstep(1.05, .90, r);
  vec3 face = mix(vec3(.020, .020, .018), vec3(1., .600, .055), inside(r - .87, .03));
  float icon = min(length(b - vec2(-.10, -.16)) - .44, segment(b, vec2(.17, .16), vec2(.25, .25)) - .135);
  icon = min(icon, min(segment(b, vec2(.25, .25), vec2(.40, .46)), segment(b, vec2(.40, .46), vec2(.56, .38))) - .050);
  face = mix(face, vec3(.020, .018, .018), inside(icon, .03));
  face = mix(face, vec3(.95, .90, .80), smoothstep(.11, .05, length(b - vec2(-.26, .01))) * .9);
  face = mix(face, vec3(.93, .14, .02), smoothstep(.155, .10, length(b - vec2(.60, .36))));
  c = mix(c, face, badge);
  rough = mix(rough, .32, badge);
  // a plaster on the second one, and a tally on the last
  if (vLook.x > .5 && vLook.x < 1.5) {
    vec2 q = mat2(.86, -.51, .51, .86) * (vec2(dot(l, vec3(.697, .717, 0.)), dot(l - vec3(.350, -.340, .280), vec3(-.302, .293, .907))) + 9. * step(.25, l.y));
    float d = rounded(q, vec2(.112, .042), .042), m = inside(d, .004);
    h += .0045 * smoothstep(.006, -.008, d);
    vec3 patch_ = mix(vec3(.860, .500, .290), vec3(.930, .660, .450), smoothstep(.034, .029, abs(q.x)));
    patch_ *= 1. - .30 * smoothstep(.24, .14, length(fract(q * 52.) - .5)) * step(abs(q.x), .092) * step(abs(q.y), .031);
    c = mix(c, patch_, m);
    rough = mix(rough, .7, m);
  }
  if (vLook.x > 2.5) {
    vec2 q = mat2(.985, .174, -.174, .985) * (vec2(dot(l, vec3(.697, -.717, 0.)), dot(l - vec3(-.350, -.340, .275), vec3(.302, .293, .907))) + 9. * step(.25, l.y)) * .80;
    float d = segment(q, vec2(-.080, -.030), vec2(.078, .034));
    for (int k = 0; k < 4; k++) d = min(d, segment(q, vec2(float(k) * .034 - .051, -.044), vec2(float(k) * .034 - .047, .046)));
    c = mix(c, vec3(.90, .89, .84), smoothstep(.0095, .0050, d) * (.72 + .28 * bumps(q * 150.)));
  }
  c = mix(c, soot(p) * 1.3, dirty * .93);
  rough = mix(rough, .8, dirty);
  n = bumped(n, h * .70);
  vec3 lit = light(vPlace, n, .10, rough, 1., 6, gloss);
  float rim = clamp(1. - dot(n, YOU), 0., 1.);
  c = c * lit + gloss * mix(1.15, .45, dirty) + c * skyColor() * .12 * pow(rim, 3.) + vec3(.40, .46, .50) * mix(1., .05, uDusk) * (1. - dirty * .8) * .10 * pow(rim, 3.5);
  color = vec4(develop(c), 1);
}`);

/* ---- lines: brows, lashes and eyes that are shut ------------------------- */

const LINE_VS = /* glsl */ `#version 300 es
${CAMERA}
layout(location = 0) in vec3 aPlace;
layout(location = 1) in vec3 aFacing;
layout(location = 2) in vec4 iFrom;
layout(location = 3) in vec4 iTo;
layout(location = 4) in vec4 iColor;
out vec3 vPlace, vFacing, vLocal, vFlat;
flat out vec4 vSize, vColor, vLook;
void main() {
  // a ball pulled apart: the half that faces each end goes there
  vec4 at = dot(aPlace, iTo.xyz - iFrom.xyz) > 0. ? iTo : iFrom;
  vSize = vec4(1); vColor = iColor; vLook = vec4(0); vLocal = aPlace; vFlat = aPlace;
  vPlace = at.xyz + aPlace * at.w;
  vFacing = aPlace;
  gl_Position = camera(vPlace);
}`;

/* ---- the fuse ------------------------------------------------------------ */

const ROPE_VS = /* glsl */ `#version 300 es
${CAMERA}
layout(location = 0) in vec3 aPlace;
layout(location = 1) in vec3 aFacing;
layout(location = 2) in vec3 aAlong;  // how far along, how deep between the strands, and round it
uniform vec3 uLift;
out vec3 vPlace, vFacing, vAlong;
void main() { vPlace = aPlace + uLift; vFacing = aFacing; vAlong = aAlong; gl_Position = camera(vPlace); }`;

const ROPE_FS = /* glsl */ `#version 300 es
${CAMERA}${LIGHT}${PIXEL}
in vec3 vPlace, vFacing, vAlong;
out vec4 color;
uniform vec2 uBurnt;  // up to where, and whether it's burning
void main() {
  if (vAlong.x < uBurnt.x) discard;
  if (uCasting) { color = vec4(1); return; }
  vec3 gloss, c = vec3(.560, .330, .130) * mix(.36, 1.10, vAlong.y) * (.75 + .5 * bumps(vec2(vAlong.x * 8., vAlong.z * 7.3)));
  c = mix(c, vec3(.012), smoothstep(.20, .02, vAlong.x - uBurnt.x) * uBurnt.y * .94);
  vec3 lit = light(vPlace, normalize(vFacing), .12, .7, mix(.5, 1., smoothstep(0., .12, vPlace.z)), 4, gloss);
  color = vec4(develop(c * lit + gloss * .15 + vec3(2.4, .50, .04) * smoothstep(.055, 0., vAlong.x - uBurnt.x) * uBurnt.y), 1);
}`;

/* ---- fluff: a thin ribbon a strand, standing on a ball ------------------- */

const STEPS = 4;
const FLUFF_VS = /* glsl */ `#version 300 es
${CAMERA}${LIGHT}
layout(location = 0) in vec4 iRoot;    // which way it points, and a random number
layout(location = 1) in vec4 iChance;
uniform vec4 uTurn, uSize;             // uSize.w is how long the strands are
uniform vec3 uPlace, uTrail;
uniform float uFace, uSoot, uSpiky, uBare, uPuff, uMouth, uTwist, uEmber, uWide, uBox;
uniform vec2 uShut;
out vec3 vColor;
${SKIN}
void main() {
  float t = float(gl_VertexID / 2) / ${f(STEPS)}, side = float(gl_VertexID % 2) * 2. - 1.;
  vec3 n = iRoot.xyz, root = n * uSize.xyz;
  if (uFace > .5) root.xy *= 1. + .09 * smoothstep(.45, -.45, n.z);
  else { float e = n.y * uMouth; root.x *= mix(1.12, .66, smoothstep(-.3, 1., e)); root.z *= mix(1.05, .8, smoothstep(0., 1., e)); }
  vec3 N = normalize(n / uSize.xyz), a = normalize(cross(N, vec3(.31, .17, .93))), b = cross(N, a);
  vec3 way = a * cos(iChance.x) + b * sin(iChance.x);
  float wisp = step(.965, iChance.w), len = uSize.w * (.70 + .30 * iRoot.w + .18 * iChance.y + .42 * wisp), gone = 0., cheek = 0., near = 0., face = 0.;
  vec3 down = vec3(0., -.15, -1.), ahead = vec3(0., -.995, -.06);
  down = normalize(down - N * dot(down, N) + 1e-4);
  vec3 comb = normalize(N * dot(ahead, N) - ahead + 1e-4);  // away from the middle of the face

  if (uFace > .5) {
    // short round the eyes and the beak, and combed out of the way
    float e = 1.;
    for (int k = -1; k < 2; k += 2) {
      float d = dot(n, normalize(vec3(float(k) * .445, -.89, .11))), shut = k < 0 ? uShut.x : uShut.y;
      if (d > .940 && shut < .5) gone = 1.;
      e = min(e, mix(smoothstep(.940, .860, d), .22, shut * smoothstep(.86, .93, d)));
      cheek = max(cheek, smoothstep(.925, .992, dot(n, normalize(vec3(float(k) * .66, -.74, -.20)))));
    }
    if (n.y < 0.) {
      float d = length(vec2(n.x / (.140 + .004 * uMouth), (n.z + .092 + .052 * uMouth) / (.104 + .088 * uMouth)));
      if (d < 1.) gone = 1.;
      e = min(e, smoothstep(1., 1.75, d) * .9 + .1);
    }
    near = 1. - e;
    len *= mix(.24, 1., e);
    vec3 off = vec3(0., 0., n.z > -.02 ? 1. : -1.);
    comb = normalize(mix(comb, normalize(off - N * dot(off, N) + 1e-4), near * smoothstep(.42, .20, abs(n.x))));
    // short under the helmet, and a tuft where it isn't
    len *= mix(1., .62, smoothstep(.35, .95, -n.y)) * mix(1., .62, smoothstep(.40, .60, n.z) * (1. - uBare)) * mix(1., .25, smoothstep(.64, .76, n.z) * (1. - uBare));
    len *= 1. + uBare * .85 * smoothstep(.95, .997, n.z);
    face = 1.;
    float fringe = exp(-n.x * n.x * 130.) * smoothstep(.54, .60, n.z) * (1. - smoothstep(.70, .75, n.z)) * step(n.y, 0.) * (1. - uBare) * step(.45, iChance.y);
    len = mix(len, uSize.w * (.62 + .50 * iChance.w), fringe);
    comb = normalize(mix(comb, vec3(n.x * 2.4 + .18, -.50, -.70), fringe));
  }
  len *= uPuff * (1. + uSpiky * (.02 + .65 * iChance.w * iChance.w * iChance.w * iChance.w));
  vec3 lean = way * mix(.26, .34, uSpiky) + mix(down * .35, comb * .50 + down * .10, face) * mix(1., .35, uSpiky) + way * .55 * uSpiky * iChance.z;
  vec3 clump = sin(n.yzx * 13. + n.zxy * 7. + vec3(0., 2.1, 4.2));
  lean += (clump - N * dot(clump, N)) * .15;
  vec3 p = root + N * len * t + lean * len * t * t * .9 + b * sin(t * 7. + iChance.x * 3.) * len * mix(.03, .11, uSpiky) * t;
  p.xy += vec2(-p.y, p.x) * uTwist * t * t;
  vec3 place = spin(uTurn, p) + uPlace + uTrail * t * t * min(len / uSize.w, 2.);
  vec3 along = normalize(spin(uTurn, N + lean * 1.8 * t));
  place += normalize(cross(along, YOU) + 1e-5) * side * uWide * (1. - .80 * t * t) * (.75 + .5 * iRoot.w) * mix(1., .7, wisp) * (1. - gone);

  // its colour: deeper at the root, paler at the tip
  vec3 facing = spin(uTurn, N), c = mix(vec3(1., .600, .090), vec3(1., .765, .190), smoothstep(0., .6, t));
  float tip = mix(t, 1., .75 * near), e2 = smoothstep(.1, 1., n.y * uMouth);
  c = mix(c, vec3(1., .880, .400), smoothstep(.45, 1., tip) * (.35 + .45 * iChance.y));
  if (uFace > .5) {
    c = mix(c, vec3(1., .905, .530), .55 * smoothstep(.80, .985, dot(n, normalize(vec3(0., -.97, -.24)))));
    c *= mix(vec3(1), vec3(1., .885, .640), .60 * smoothstep(0., .85, n.z) + .35 * smoothstep(.55, .95, abs(n.x)));
  } else c = mix(c, vec3(1., .905, .530), .5 * e2) * mix(.80, 1., smoothstep(.95, .35, abs(n.x))) * mix(.90, 1., e2);
  c *= .93 + .13 * (.5 + .25 * (sin(n.x * 17. + n.z * 9. + 1.) + sin(n.z * 21. - n.y * 8.)));
  c = mix(c, vec3(1., .300, .270), cheek * .62);
  c = mix(c, mix(vec3(.0125, .0115, .0115), mix(vec3(.030, .028, .028), vec3(.088, .082, .078), step(.88, iChance.z)), smoothstep(.25, 1., t)), uSoot);

  // lit once a point, which is plenty for something this thin
  float open = mix(1., .42 + .58 * smoothstep(uBox - .10, uBox + .34, place.z), uFace) * (1. - .45 * face * (1. - uBare) * smoothstep(.42, .66, n.z));
  vec3 gloss, lean2 = normalize(mix(facing, normalize(cross(along, cross(facing, along)) + facing * .6), .12));
  vec3 lit = warmth(light(place + facing * .065, lean2, .55, .6, open, 2, gloss), uSoot);
  if (uFire.w > 0.) {
    vec3 to = uFire.xyz - place;
    lit += FIRE * vec3(1., 1.12, 1.3) * uFire.w * .42 / (1. + dot(to, to)) * (.55 + .45 * max(dot(facing, normalize(to)), 0.));
  }
  float rim = pow(clamp(1. - dot(facing, YOU), 0., 1.), 2.4);
  c = c * lit * mix(mix(.84, .50, uSoot), 1., smoothstep(0., .7, t)) + c * (sunColor() * .30 + skyColor() * .20) * rim * t * mix(1., .8, uSoot) + gloss * .05 * t;
  c += vec3(2.6, .62, .06) * smoothstep(.55, 1., t) * smoothstep(1. - .10 * uEmber, 1., iChance.z) * uEmber * uSoot;
  vColor = develop(c);
  gl_Position = camera(place);
}`;

const FLUFF_FS = /* glsl */ `#version 300 es
precision mediump float;
in vec3 vColor;
out vec4 color;
void main() { color = vec4(vColor, 1); }`;

/* ---- smoke --------------------------------------------------------------- */

const SMOKE_VS = /* glsl */ `#version 300 es
${CAMERA}
layout(location = 0) in vec4 iPlace;  // and how big
layout(location = 1) in vec4 iLook;   // shade, thickness, heat, and which one
out vec2 vCorner;
out float vHigh;
flat out vec4 vLook;
void main() {
  vCorner = vec2(gl_VertexID % 2, gl_VertexID / 2) * 2. - 1.;
  vLook = iLook;
  vec3 p = iPlace.xyz + (vec3(1, 0, 0) * vCorner.x + UP * vCorner.y) * iPlace.w;
  vHigh = p.z;
  gl_Position = camera(p);
}`;

const SMOKE_FS = /* glsl */ `#version 300 es
${CAMERA}${LIGHT}${PIXEL}
in vec2 vCorner;
in float vHigh;
flat in vec4 vLook;
out vec4 color;
void main() {
  float r2 = dot(vCorner, vCorner);
  if (r2 > 1.) discard;
  vec2 p = vCorner * 1.3 + vec2(vLook.w * 3.7 + 1., vLook.w * 5.3 + 2.);
  float thick = pow(1. - r2, 1.15) * vLook.y * smoothstep(-.02, .75, vHigh) * smoothstep(.16, .62, clouds(p * 1.9 + clouds2(p * 3. + 4.) * .9) * (1.25 - .35 * r2)) * 1.9;
  // torn off before the edge of the canvas, not cut
  vec2 at = gl_FragCoord.xy / uScreen, e = .5 - abs(at - .5) + (clouds2(at * vec2(2.6, 1.7) + vLook.w * .13) - .5) * .30;
  thick = min(thick, 1.) * smoothstep(.02, .13, min(e.x, e.y)) * edges();
  if (thick < .004) discard;
  vec2 lumps = clouds2(p * 3.) - .5;
  vec3 n = normalize(vec3(vCorner.x + .9 * lumps.x, -sqrt(1. - r2), vCorner.y + .9 * lumps.y));
  vec3 c = vLook.x * (sunColor() * .63 * max((dot(n, SUN) + .9) / 1.9, 0.) + skyColor() * (.29 * (.5 + .5 * n.z) + .22) + around());
  // still on fire inside
  float heat = vLook.z * (.35 + 1.1 * clouds(p * 2.2 + 5.)) * (1. - .5 * r2);
  vec3 flame = mix(vec3(.62, .060, .006), vec3(1.30, .300, .018), smoothstep(.12, .75, heat));
  flame = mix(mix(flame, vec3(1.75, .95, .16), smoothstep(.65, 1.50, heat)), vec3(2.3, 1.95, 1.05), smoothstep(1.35, 2.5, heat));
  color = vec4(develop(mix(c, flame, smoothstep(.04, .55, heat))) * thick, thick);
}`;

/* ---- sparks, glows and the flash ----------------------------------------- */

const SPARK_VS = /* glsl */ `#version 300 es
${CAMERA}
layout(location = 0) in vec3 iPlace;
layout(location = 1) in vec4 iEnds;
layout(location = 2) in vec4 iColor;
layout(location = 3) in vec4 iLook;   // how thick, how much it covers, 1 for a glow
out vec2 vAt;
flat out vec4 vEnds, vColor, vLook;
void main() {
  vec2 corner = vec2(gl_VertexID % 2, gl_VertexID / 2) * 2. - 1., d = iEnds.zw - iEnds.xy;
  float l = length(d);
  d = l > 1e-5 ? d / l : vec2(1, 0);
  vAt = mix(iEnds.xy, iEnds.zw, corner.x * .5 + .5) + (d * corner.x + vec2(-d.y, d.x) * corner.y) * iLook.x * 1.5;
  vEnds = iEnds; vColor = iColor; vLook = iLook;
  gl_Position = camera(iPlace + YOU * .45 + vec3(1, 0, 0) * vAt.x + UP * vAt.y);
}`;

const SPARK_FS = /* glsl */ `#version 300 es
${CAMERA}${LIGHT}${PIXEL}
in vec2 vAt;
flat in vec4 vEnds, vColor, vLook;
out vec4 color;
void main() {
  vec2 d = vEnds.zw - vEnds.xy, q = vAt - vEnds.xy;
  float far = length(q - d * clamp(dot(q, d) / max(dot(d, d), 1e-8), 0., 1.)) / vLook.x;
  float a = (vLook.z > .5 ? pow(max(1. - far / 1.5, 0.), 2.6) : smoothstep(1.2, .6, far)) * vColor.a * edges();
  color = vec4(develop(mix(vColor.rgb, vec3(1.6, 1.35, .85), vLook.z * smoothstep(.45, .05, far / 1.5) * vLook.w)) * a, a * vLook.y);
}`;

/* -------------------------------------------------------------------------- */
/*  Small WebGL helpers                                                       */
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

interface Shape {
  verts: number[];
  /** Numbers per attribute. */
  layout: number[];
  index: number[];
}
type Rows = ReturnType<typeof rowsOf>;

/** Rows of data, one per copy of a shape, filled again every frame. */
function rowsOf(gl: WebGL2RenderingContext, layout: number[], max: number) {
  const size = layout.reduce((a, b) => a + b, 0);
  const buffer = gl.createBuffer();
  const data = new Float32Array(size * max);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, data.byteLength, gl.DYNAMIC_DRAW);
  return {
    buffer,
    layout,
    count: 0,
    add(...row: number[]) {
      if (this.count < max) data.set(row, this.count++ * size);
    },
    send() {
      if (!this.count) return;
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, data.subarray(0, this.count * size));
    },
  };
}

function attributes(gl: WebGL2RenderingContext, layout: number[], from: number, each: number) {
  const stride = layout.reduce((a, b) => a + b, 0) * 4;
  let offset = 0;
  layout.forEach((size, i) => {
    gl.enableVertexAttribArray(from + i);
    gl.vertexAttribPointer(from + i, size, gl.FLOAT, false, stride, offset);
    gl.vertexAttribDivisor(from + i, each);
    offset += size * 4;
  });
}

/** Puts a shape on the graphics chip and gives back a way to draw it, once or once a row. */
function upload(gl: WebGL2RenderingContext, shape: Shape, rows?: Rows) {
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(shape.verts), gl.STATIC_DRAW);
  attributes(gl, shape.layout, 0, 0);
  if (rows) {
    gl.bindBuffer(gl.ARRAY_BUFFER, rows.buffer);
    attributes(gl, rows.layout, shape.layout.length, 1);
  }
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(shape.index), gl.STATIC_DRAW);
  gl.bindVertexArray(null);
  return () => {
    if (rows && !rows.count) return;
    gl.bindVertexArray(vao);
    if (rows) gl.drawElementsInstanced(gl.TRIANGLES, shape.index.length, gl.UNSIGNED_SHORT, 0, rows.count);
    else gl.drawElements(gl.TRIANGLES, shape.index.length, gl.UNSIGNED_SHORT, 0);
  };
}

/** The same for things that are only strips: smoke, sparks and strands of fluff. */
function strips(gl: WebGL2RenderingContext, layout: number[], buffer: WebGLBuffer | null, corners: number) {
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  attributes(gl, layout, 0, 1);
  gl.bindVertexArray(null);
  return (count: number) => {
    gl.bindVertexArray(vao);
    if (count) gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, corners, count);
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

/** A ball made from the six sides of a cube. */
function ballShape(n: number): Shape {
  const verts: number[] = [];
  const index: number[] = [];
  const sides: ((u: number, v: number) => Vec3)[] = [
    (u, v) => [1, u, v], (u, v) => [-1, v, u], (u, v) => [v, 1, u], (u, v) => [u, -1, v], (u, v) => [u, v, 1], (u, v) => [v, u, -1],
  ];
  const even = (i: number) => Math.tan((((i / n) * 2 - 1) * Math.PI) / 4);
  sides.forEach((side, k) => {
    for (let j = 0; j <= n; j++)
      for (let i = 0; i <= n; i++) {
        const v = normalize(side(even(i), even(j)));
        verts.push(...v, ...v);
      }
    index.push(...gridIndex(n, n, k * (n + 1) ** 2));
  });
  return { verts, layout: [3, 3], index };
}

/** A cut, spun round: how far out, how high, and which way it faces. */
function spunShape(cut: number[][], around: number): Shape {
  const verts: number[] = [];
  for (const [r, z, out, up] of cut as [number, number, number, number][])
    for (let i = 0; i <= around; i++) {
      const a = (i / around) * TAU;
      verts.push(r * Math.cos(a), r * Math.sin(a), z, ...normalize([out * Math.cos(a), out * Math.sin(a), up]));
    }
  return { verts, layout: [3, 3], index: gridIndex(around, cut.length - 1) };
}

/** A round dome with a rolled rim. The rim is at 0. */
function hatShape(): Shape {
  const line: [number, number][] = [];
  for (let i = 0; i <= 10; i++) {
    const a = -Math.PI * 0.62 + (Math.PI * 1.12 * i) / 10;
    line.push([0.566 + 0.034 * Math.cos(a), -0.03 + 0.034 * Math.sin(a)]);
  }
  for (let i = 1; i <= 8; i++) {
    const u = i / 8;
    line.push([0.57 - 0.036 * (1 - (1 - u) ** 1.8), 0.004 + 0.118 * u ** 1.1]);
  }
  for (let i = 1; i <= 24; i++) {
    const a = ((i / 24) * Math.PI) / 2;
    line.push([0.534 * Math.cos(a) ** 0.9, 0.122 + 0.375 * Math.sin(a)]);
  }
  const cut = line.map(([x, z], i) => {
    const [a, b] = [line[Math.max(0, i - 1)]!, line[Math.min(line.length - 1, i + 1)]!];
    return i === line.length - 1 ? [0, z, 0, 1] : [x, z, b[1] - a[1], a[0] - b[0]];
  });
  return spunShape(cut, 64);
}

/** A ball with a short neck. */
function bombShape(): Shape {
  const cut: number[][] = [];
  const neck = 0.285;
  const from = Math.asin(neck);
  for (let i = 0; i <= 44; i++) {
    const a = Math.PI - ((Math.PI - from - 0.055) * i) / 44;
    cut.push([Math.sin(a), Math.cos(a), Math.sin(a), Math.cos(a)]);
  }
  const [low, top] = [Math.cos(from), 1.155];
  for (const [r, z, side] of [[neck + 0.05, low, -1], [neck - 0.05, top - 0.05, 1]] as const)
    for (let i = 0; i <= 6; i++) {
      const a = ((i / 6) * Math.PI) / 2;
      if (side < 0) cut.push([r - 0.05 * Math.sin(a), z + 0.05 * (1 - Math.cos(a)), Math.sin(a), Math.cos(a)]);
      else cut.push([r + 0.05 * Math.cos(a), z + 0.05 * Math.sin(a), Math.cos(a), Math.sin(a)]);
    }
  cut.push([0.12, top, 0, 1], [0.1, top - 0.04, 1, 0], [0, top - 0.04, 0, 1]);
  return spunShape(cut, 72);
}

/** A slab with round corners and round edges, standing on the ground. */
function boxShape(): Shape {
  const [r, edge, w, h, d] = [0.27, 0.055, BOX.width / 2, BOX.height / 2, BOX.depth / 2];
  const corners: number[][] = [];
  for (const [x, z, from] of [[1, 1, 0], [-1, 1, 90], [-1, -1, 180], [1, -1, 270]] as const)
    for (let i = 0; i <= 12; i++) {
      const a = ((from + (90 * i) / 12) * Math.PI) / 180;
      corners.push([x * (w - r), z * (h - r), Math.cos(a), Math.sin(a)]);
    }
  corners.push(corners[0]!);
  // front to back: how far back, how far in, and which way it faces
  const rings: number[][] = [[-d, 0, 0, -1]];
  for (const back of [-1, 1])
    for (let i = 0; i <= 6; i++) {
      const a = (((back < 0 ? 6 - i : i) / 6) * Math.PI) / 2;
      rings.push([back * (d - edge + edge * Math.sin(a)), r - edge + edge * Math.cos(a), Math.cos(a), back * Math.sin(a)]);
    }
  rings.push([d, 0, 0, 1]);
  const verts: number[] = [];
  rings.forEach(([y, out, side, forward], k) => {
    const flat = k === 0 || k === rings.length - 1;
    for (const [x, z, nx, nz] of corners as [number, number, number, number][])
      verts.push(flat ? 0 : x + nx * out!, y!, (flat ? 0 : z + nz * out!) + h, nx * side!, forward!, nz * side!);
  });
  return { verts, layout: [3, 3], index: gridIndex(corners.length - 1, rings.length - 1) };
}

/** One half of a beak: round at the back, a point at the front, bent down a little. */
function beakShape(): Shape {
  const [w, h] = [28, 18];
  const at = (u: number, a: number): Vec3 => {
    const wide = (1 - u) ** 0.66 * (1 + 0.1 * u);
    const high = (1 - u) ** 0.58 * (1 - 0.22 * u);
    const [c, s] = [Math.cos(a), Math.sin(a)];
    return [wide * Math.sign(c) * Math.abs(c) ** 0.86, (s > 0 ? high * s ** (1 + 0.28 * (1 - u)) : 0.16 * high * s) - 0.42 * u * u, u];
  };
  const minus = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const verts: number[] = [];
  for (let j = 0; j <= h; j++)
    for (let i = 0; i <= w; i++) {
      const u = Math.min((j / h) ** 0.8, 0.9995);
      const a = (i / w) * TAU;
      const n = cross(minus(at(u, a + 1e-3), at(u, a - 1e-3)), minus(at(Math.min(u + 1e-3, 0.9999), a), at(Math.max(u - 1e-3, 0), a)));
      verts.push(...at(u, a), ...(n.some(Number.isNaN) ? [0, 0, 1] : normalize(n)));
    }
  return { verts, layout: [3, 3], index: gridIndex(w, h) };
}

/** Three strands twisted together, all the way along the fuse. */
function ropeShape(path: Path): Shape {
  const [w, h] = [18, Math.round(path.length * 62)];
  const thick = 0.06;
  const rings: { p: Vec3; deep: number; round: number; s: number }[][] = [];
  let up: Vec3 = [0, 0, 1];
  for (let j = 0; j <= h; j++) {
    const s = (path.length * j) / h;
    const [p, a, b] = [path.at(s), path.at(s + 0.02), path.at(s - 0.02)];
    const side = normalize(cross(normalize([a[0] - b[0], a[1] - b[1], a[2] - b[2]]), up));
    up = cross(side, normalize([a[0] - b[0], a[1] - b[1], a[2] - b[2]]));
    rings.push(
      Array.from({ length: w + 1 }, (_, i) => {
        const turn = (i / w) * TAU;
        const deep = Math.abs(Math.cos(1.5 * (turn - s * 16)));
        const r = thick * (0.78 + 0.26 * deep ** 0.75);
        return { p: p.map((v, k) => v + (side[k]! * Math.cos(turn) + up[k]! * Math.sin(turn)) * r) as Vec3, deep, round: turn - s * 16, s };
      }),
    );
  }
  const verts: number[] = [];
  const minus = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  rings.forEach((ring, j) =>
    ring.forEach(({ p, deep, round, s }, i) => {
      const n = normalize(cross(minus(rings[Math.min(j + 1, h)]![i]!.p, rings[Math.max(j - 1, 0)]![i]!.p), minus(ring[(i + 1) % w]!.p, ring[(i + w - 1) % w]!.p)));
      verts.push(...p, ...n, s, deep, round);
    }),
  );
  return { verts, layout: [3, 3, 3], index: gridIndex(w, h) };
}

/** Clouds to look things up in, that go on for ever: two kinds, and plain bumps. */
function noisePixels(size: number) {
  const out = new Uint8Array(size * size * 4).fill(255);
  const layer = (cells: number) => {
    const grid = Float32Array.from({ length: cells * cells }, Math.random);
    const step = cells / size;
    const line = Array.from({ length: size }, (_, i) => {
      const x = i * step;
      const f = x - Math.floor(x);
      return [Math.floor(x), (Math.floor(x) + 1) % cells, f * f * (3 - 2 * f)] as const;
    });
    return (x: number, y: number) => {
      const [x0, x1, fx] = line[x]!;
      const [y0, y1, fy] = line[y]!;
      const top = grid[y0 * cells + x0]! * (1 - fx) + grid[y0 * cells + x1]! * fx;
      return top * (1 - fy) + (grid[y1 * cells + x0]! * (1 - fx) + grid[y1 * cells + x1]! * fx) * fy;
    };
  };
  const clouds = () => {
    const [a, b, c, d] = [layer(8), layer(16), layer(32), layer(64)];
    return (x: number, y: number) => a(x, y) * 0.5 + b(x, y) * 0.27 + c(x, y) * 0.15 + d(x, y) * 0.08;
  };
  [clouds(), layer(32), clouds()].forEach((value, k) => {
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) out[(y * size + x) * 4 + k] = value(x, y) * 255;
  });
  return out;
}

/** Where each strand grows. On a face only where you can see it. */
function strands(count: number, seen: boolean) {
  const out = new Float32Array(count * 8);
  for (let i = 0; i < count; ) {
    const z = Math.random() * 2 - 1;
    const a = Math.random() * TAU;
    const r = Math.sqrt(1 - z * z);
    if (seen && (r * Math.sin(a) > 0.42 || z < -0.72)) continue;
    out.set([r * Math.cos(a), r * Math.sin(a), z, Math.random(), Math.random() * TAU, Math.random(), Math.random(), Math.random()], i++ * 8);
  }
  return out;
}

/* -------------------------------------------------------------------------- */
/*  The squad, put together                                                   */
/* -------------------------------------------------------------------------- */

type Color = Vec3;
const OLIVE: Color = [0.133, 0.175, 0.042];
const ORANGE: Color = [0.98, 0.33, 0.025];
const YELLOW: Color = [1, 0.7, 0.15];

interface Pen {
  rows: Record<"toy" | "eye" | "hat" | "box" | "bomb" | "beak", Rows>;
  lines: Rows;
  fluff: Fluff[];
}
interface Fluff {
  face: boolean;
  turn: Quat;
  p: Vec3;
  size: [number, number, number, number];
  chick: Chick;
  box: number;
  bare: number;
  mouth: number;
  spiky: number;
}

/** A line drawn with a soft pen: thick in the middle, thin at the ends. */
function stroke(pen: Pen, points: Vec3[], thick: number, color: Color, gloss: number, thin = 0.28) {
  const n = points.length - 1;
  const at = (k: number) => thick * (thin + (1 - thin) * Math.sin((Math.PI * k) / n) ** 0.7);
  for (let i = 0; i < n; i++) pen.lines.add(...points[i]!, at(i), ...points[i + 1]!, at(i + 1), ...color, gloss);
}
const bend = (a: Vec3, b: Vec3, c: Vec3, n: number) => Array.from({ length: n + 1 }, (_, i) => mix3(mix3(a, b, i / n), mix3(b, c, i / n), i / n));

const R = CHICK.r;
const EYE_AT: Vec3 = [0.205, -0.41, 0.05];
const EYE_SIZE = 0.158;
/** Where the right eye comes out of the face, once round. */
const LASHES = Array.from({ length: 33 }, (_, i): Vec3 => {
  const a = (i / 32) * TAU;
  let p: Vec3 = [0, 0, 0];
  for (let u = 0.1; u < 1.35; u += 0.03) {
    p = [EYE_AT[0] + EYE_SIZE * Math.cos(u) * Math.cos(a), EYE_AT[1] - 0.112 * Math.sin(u), EYE_AT[2] + EYE_SIZE * 1.1 * Math.cos(u) * Math.sin(a)];
    if ((p[0] / (R * 1.02)) ** 2 + (p[1] / (R * 0.955)) ** 2 + (p[2] / (R * 0.95)) ** 2 > 1.035) break;
  }
  return p;
});

function drawChick(pen: Pen, chick: Chick, box: Scene["boxes"][number], t: number, i: number) {
  const { toy, eye, hat, beak } = pen.rows;
  const { soot, mouth } = chick;
  const turn = qmul(qaxis(0, 1, 0, chick.tilt), qmul(qaxis(0, 0, 1, chick.turn), qaxis(1, 0, 0, chick.nod)));
  const back: Quat = [-turn[0], -turn[1], -turn[2], turn[3]];
  const o: Vec3 = [chick.x, CHICK.y, chick.z];
  const at = (v: Vec3) => add(rotate(turn, v), o);
  const dirty = (clean: Color, black: Color) => mix3(clean, black, soot);
  const boxTop = box.z + BOX.height * box.size;

  toy.add(...turn, ...o, R * 1.02, R * 0.955, R * 0.95, 0, ...YELLOW, soot, 1, 1, 0, 0);
  pen.fluff.push({ face: true, turn, p: o, size: [R, R * 0.96, R * 0.96, 0.135], chick, box: boxTop, bare: chick.hat.off, mouth, spiky: soot });

  /* ---- eyes ---- */
  const ink = dirty([0.03, 0.016, 0.01], [0.9, 0.88, 0.84]);
  const lash = dirty([0.055, 0.024, 0.012], [0.012, 0.011, 0.011]);
  const lower = dirty([0.93, 0.5, 0.085], [0.03, 0.028, 0.028]);
  ([-1, 1] as const).forEach((d, k) => {
    if (chick.joy) {
      stroke(pen, Array.from({ length: 19 }, (_, j) => {
        const a = Math.PI * (1.04 - (1.08 * j) / 18);
        const c = Math.cos(a);
        const s = Math.sin(a);
        return at([d * 0.21 + 0.112 * c, -0.546 + (d * c > 0 ? 0.068 : -0.004) * c * c, -0.018 + 0.112 * Math.sign(s) * Math.abs(s) ** 0.9]);
      }), 0.0225, ink, 0.25, 0.35);
    } else if (chick.shut[k]) {
      const m: Vec3 = [d * 0.105, -0.545, 0.052];
      stroke(pen, bend([d * 0.33, -0.474, 0.128], [d * 0.235, -0.52, 0.112], m, 9).map(at), 0.0215, ink, 0.1, 0.3);
      stroke(pen, bend(m, [d * 0.225, -0.528, 0.004], [d * 0.322, -0.48, -0.028], 9).map(at), 0.0205, ink, 0.1, 0.3);
      stroke(pen, [m, [m[0] + d * 0.012, m[1], m[2] + 0.002] as Vec3].map(at), 0.0165, ink, 0.1, 1);
    } else {
      const c = at([d * EYE_AT[0], EYE_AT[1], EYE_AT[2]]);
      const to = rotate(back, [chick.look[0] - c[0], chick.look[1] - c[1], chick.look[2] - c[2]]);
      const flat = Math.hypot(to[0], to[2]) || 1;
      const off = Math.min(0.38, (flat / Math.hypot(...to)) * 0.66);
      const size = EYE_SIZE * (1 + 0.07 * chick.wide);
      eye.add(...turn, ...c, size, 0.112, size * 1.1, chick.lid, 1, 0.7, 0.16, soot, (to[0] / flat) * off, -Math.sqrt(1 - off * off), (to[2] / flat) * off, 0.47 + 0.13 * chick.wide);
      // lashes above, a soft edge below
      const grown = 1 + 0.07 * chick.wide;
      const ring = LASHES.map(([x, y, z]) => at([d * (EYE_AT[0] + (x - EYE_AT[0]) * grown), y, EYE_AT[2] + (z - EYE_AT[2]) * grown]));
      const thick = (j: number) => {
        const a = (j / 32) * TAU;
        return mix(0.006, 0.007 + 0.0075 * clamp(Math.sin(a)) * (0.75 + 0.35 * Math.cos(a)), clamp((Math.sin(a) + 0.1) / 0.45));
      };
      for (let j = 0; j < 32; j++) pen.lines.add(...ring[j]!, thick(j), ...ring[j + 1]!, thick(j + 1), ...mix3(lower, lash, clamp((Math.sin(((j + 0.5) / 32) * TAU) + 0.1) / 0.45)), 0.12);
    }
    if (soot < 0.5 && !chick.joy) {
      const w = chick.fear;
      stroke(pen, bend([d * 0.15, -0.482, 0.296 + 0.022 * w], [d * 0.205, -0.486, 0.306 + 0.006 * w], [d * 0.262, -0.452, 0.262 - 0.004 * w], 9).map(at), 0.0145, [0.46, 0.185, 0.03], 0.08, 0.32);
    }
  });

  /* ---- a beak in two halves, and what's in it ---- */
  const upper = qmul(turn, qaxis(1, 0, 0, Math.PI / 2 + 0.12 - 0.1 * mouth));
  const under = qmul(turn, qaxis(1, 0, 0, Math.PI / 2 + 0.2 + 0.74 * mouth));
  beak.add(...upper, ...at([0, -0.452, -0.07 + 0.03 * mouth]), 0.08 + 0.006 * mouth, 0.062, 0.142 + 0.006 * mouth, 0, ...ORANGE, soot, 1, i, 0, 0);
  beak.add(...under, ...at([0, -0.45, -0.078 - 0.04 * mouth]), 0.068 + 0.006 * mouth, -0.036 - 0.006 * mouth, 0.112, 0, ORANGE[0] * 0.9, ORANGE[1] * 0.72, ORANGE[2] * 0.7, soot, 0, i + 3, 0, 0);
  if (mouth > 0.04) {
    toy.add(...turn, ...at([0, -0.462, -0.078 - 0.022 * mouth]), 0.066, 0.03, 0.012 + 0.05 * mouth, 0, ...dirty([0.15, 0.012, 0.014], [0.075, 0.008, 0.008]), 0.05, 0, 0, 0, 0);
    toy.add(...qmul(turn, qaxis(1, 0, 0, 0.2 + 0.74 * mouth)), ...at([0, -0.492, -0.088 - 0.06 * mouth]), 0.034, 0.044, 0.014, 0, ...dirty([0.93, 0.23, 0.235], [0.42, 0.07, 0.07]), 0.35, 0, 0, 0, 0);
  }

  /* ---- wings: three feathers each, holding on to the box ---- */
  if (chick.wings > -0.98) {
    const high = Math.max(chick.wings, 0);
    const low = Math.max(-chick.wings, 0);
    const x = box.x + Math.sin(box.tilt) * BOX.height;
    for (const d of [-1, 1])
      for (const k of [-1, 0, 1]) {
        const mid = Math.abs(k);
        const flap = 0.34 * Math.sin(t * 29 + i * 1.7) * high;
        const p = mix3(
          [x + d * 0.415 + k * 0.08, -0.06 + 0.014 * mid + 0.42 * low, boxTop + 0.014 - 0.01 * mid - 0.45 * low],
          [chick.x + d * (0.52 + 0.03 * (1 - mid)), CHICK.y - 0.52 - 0.012 * (1 - mid), chick.z + 0.035 + 0.074 * k + 0.1 * flap],
          high,
        );
        const q = qmul(qaxis(0, 1, 0, d * high * (0.92 - 0.36 * k - flap)), qmul(qaxis(0, 0, 1, -k * 0.24 * (1 - high)), qaxis(1, 0, 0, mix(0.55 - 0.05 * mid, Math.PI / 2, high))));
        const long = (1 + 0.66 * high) * (k ? 0.93 : 1.1);
        const wide = 1 + 0.34 * high;
        toy.add(...q, ...p, 0.032 * wide, 0.08 * long, 0.03, 0, ...YELLOW, soot, 1, 0, 0, 0);
        pen.fluff.push({ face: false, turn: q, p, size: [0.04 * wide, 0.094 * long, 0.033, 0.036], chick, box: 0, bare: 0, mouth: mix(-1, 1, high), spiky: soot * 0.4 });
      }
  }

  /* ---- the helmet, and the daisy in one of them ---- */
  if (chick.hat.z > 6) return;
  const size = 0.7;
  const on = qmul(turn, qmul(qaxis(0, 1, 0, chick.hat.tilt), qaxis(1, 0, 0, chick.hat.nod - 0.13)));
  const top = at([chick.hat.x, 0.06, 0.4 + chick.hat.z]);
  hat.add(...on, ...top, size, size, size, 0, ...OLIVE, soot, chick.who, 0, 0, 0);
  if (chick.who === 2) {
    const n = normalize([0.62, -0.7, 0.42]);
    const lean = qaxis(...normalize(cross([0, 0, 1], n)), Math.acos(n[2]));
    const flower = qmul(on, lean);
    const spot = (v: Vec3, out: number): Vec3 => add(rotate(on, [(0.385 + v[0] + n[0] * out) * size, (-0.425 + v[1] + n[1] * out) * size, (0.15 + v[2] + n[2] * out) * size]), top);
    for (let k = 0; k < 9; k++) {
      const a = (k / 9) * TAU + 0.2;
      const d = rotate(lean, [Math.cos(a), Math.sin(a), 0]);
      toy.add(...qmul(flower, qmul(qaxis(0, 0, 1, a), qaxis(0, 1, 0, -0.22))), ...spot([d[0] * 0.08, d[1] * 0.08, d[2] * 0.08], 0.016), 0.046, 0.0205, 0.0085, 0, ...mix3([0.97, 0.96, 0.93], [0.045, 0.042, 0.04], soot * 0.93), 0.15, 0, 0, 0, 0);
    }
    toy.add(...flower, ...spot([0, 0, 0], 0.018), 0.03, 0.03, 0.018, 0, ...mix3([1, 0.52, 0.035], [0.05, 0.035, 0.02], soot * 0.9), 0.2, 0, 0, 0, 0);
  }
}

/* -------------------------------------------------------------------------- */
/*  The field                                                                 */
/* -------------------------------------------------------------------------- */

const compile = (gl: WebGL2RenderingContext) => ({
  cast: program(gl, SOLID_VS, CAST_FS),
  box: program(gl, SOLID_VS, BOX_FS),
  toy: program(gl, SOLID_VS, TOY_FS),
  eye: program(gl, SOLID_VS, EYE_FS),
  hat: program(gl, SOLID_VS, HAT_FS),
  bomb: program(gl, SOLID_VS, BOMB_FS),
  beak: program(gl, SOLID_VS, BEAK_FS),
  line: program(gl, LINE_VS, TOY_FS),
  rope: program(gl, ROPE_VS, ROPE_FS),
  fluff: program(gl, FLUFF_VS, FLUFF_FS),
  floor: program(gl, FLOOR_VS, FLOOR_FS),
  smoke: program(gl, SMOKE_VS, SMOKE_FS),
  spark: program(gl, SPARK_VS, SPARK_FS),
});

/**
 * Puts the squad behind a field. Null when the browser can't, so you can show
 * something plain. It's made when it's about to be seen, and its shaders
 * compile in the background, so it never holds up the page it's on.
 */
export function createSquad(element: HTMLElement, options: SquadOptions): Squad | null {
  const canvas = document.createElement("canvas");
  canvas.setAttribute("aria-hidden", "true");
  const gl = canvas.getContext("webgl2", { alpha: true, antialias: true, premultipliedAlpha: true, powerPreference: "high-performance" });
  if (!gl) return null;
  canvas.addEventListener("webglcontextlost", options.onLost);

  const story = createStory(options);
  let field: ReturnType<typeof build> | null = null;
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
        field = build(element, canvas, gl, shaders, story, { ...options, dark });
      };
      start();
    },
    { rootMargin: "100%" },
  );
  near.observe(element);

  return {
    type(code) {
      story.type(code);
      field?.wake();
    },
    check() {
      story.check();
      field?.wake();
    },
    answer(right) {
      story.answer(right);
      field?.wake();
    },
    focus(on) {
      story.focus(on);
      field?.wake();
    },
    setDark(to) {
      dark = to;
      field?.setDark(to);
    },
    notice: (x, y) => field?.notice(x, y),
    destroy() {
      near.disconnect();
      clearTimeout(later);
      field?.destroy();
      canvas.removeEventListener("webglcontextlost", options.onLost);
      canvas.remove();
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    },
  };
}

function build(
  element: HTMLElement,
  canvas: HTMLCanvasElement,
  gl: WebGL2RenderingContext,
  shaders: ReturnType<typeof compile>,
  story: Story,
  { length: count, still, dark, shared, seconds, onLight, onFuse }: SquadOptions,
) {
  const frame = frameFor(count);
  const view = { left: frame.left - PAST.x, right: frame.right + PAST.x, top: frame.top + PAST.top, bottom: frame.bottom - PAST.bottom };
  const [boxW, boxH] = [frame.right - frame.left, frame.top - frame.bottom];
  const [viewW, viewH] = [view.right - view.left, view.top - view.bottom];
  const percent = (x: number) => `${(x * 100).toFixed(3)}%`;
  canvas.style.cssText = `position:absolute;pointer-events:none;max-width:none;left:${percent(-PAST.x / boxW)};top:${percent(-PAST.top / boxH)};width:${percent(viewW / boxW)};height:${percent(viewH / boxH)};opacity:${still ? 1 : 0};transition:opacity .3s`;

  /* ---- what it's made of ---- */
  const SOLID = [4, 3, 4, 4, 4];
  const pen: Pen = {
    rows: {
      toy: rowsOf(gl, SOLID, count * 9 + 40),
      eye: rowsOf(gl, SOLID, count * 2),
      hat: rowsOf(gl, SOLID, count),
      box: rowsOf(gl, SOLID, count),
      bomb: rowsOf(gl, SOLID, 1),
      beak: rowsOf(gl, SOLID, count * 2),
    },
    lines: rowsOf(gl, [4, 4, 4], count * 90),
    fluff: [],
  };
  const ball = ballShape(9);
  const shapes = {
    toy: upload(gl, ball, pen.rows.toy),
    eye: upload(gl, ball, pen.rows.eye),
    hat: upload(gl, hatShape(), pen.rows.hat),
    box: upload(gl, boxShape(), pen.rows.box),
    bomb: upload(gl, bombShape(), pen.rows.bomb),
    beak: upload(gl, beakShape(), pen.rows.beak),
  };
  const lines = upload(gl, ballShape(2), pen.lines);
  const rope = upload(gl, ropeShape(story.path));
  const [close, far, wide] = [6, 42, 40];
  const floor = upload(gl, { verts: [-wide, -close, 0, wide, -close, 0, -wide, far, 0, wide, far, 0], layout: [3], index: [0, 1, 2, 1, 3, 2] });
  const puffs = rowsOf(gl, [4, 4], 400);
  const smoke = strips(gl, puffs.layout, puffs.buffer, 4);
  const streaks = rowsOf(gl, [3, 4, 4, 4], 200);
  const sparks = strips(gl, streaks.layout, streaks.buffer, 4);

  const MOST = 16000;
  const FEATHER = 420;
  const grow = (n: number, seen: boolean) => {
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, strands(n, seen), gl.STATIC_DRAW);
    return strips(gl, [4, 4], buffer, (STEPS + 1) * 2);
  };
  const face = grow(MOST, true);
  const feather = grow(FEATHER, false);

  /* ---- pictures it looks things up in ---- */
  const texture = (unit: number) => {
    const t = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, t);
    return t;
  };
  const [SHADOWS, NOISE, DIGITS] = [0, 1, 2];
  const mapSize = element.clientWidth < 520 ? [1024, 640] : [1536, 960];
  const shadows = texture(SHADOWS);
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, mapSize[0]!, mapSize[1]!);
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
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);

  texture(NOISE);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 256, 256, 0, gl.RGBA, gl.UNSIGNED_BYTE, noisePixels(256));
  gl.generateMipmap(gl.TEXTURE_2D);

  // the digits, in the font of the page
  const digits = texture(DIGITS);
  function writeDigits() {
    const [cell, high] = [256, 200];
    const sheet = Object.assign(document.createElement("canvas"), { width: cell * 5, height: cell * 2 });
    const pencil = sheet.getContext("2d")!;
    const style = getComputedStyle(element);
    pencil.font = `${Math.max(600, Number(style.fontWeight) || 600)} ${high}px ${style.fontFamily}`;
    pencil.textAlign = "center";
    const zero = pencil.measureText("0");
    const middle = (zero.actualBoundingBoxAscent - zero.actualBoundingBoxDescent) / 2;
    for (let i = 0; i < 10; i++) pencil.fillText(String(i), cell * ((i % 5) + 0.5), cell * (Math.floor(i / 5) + 0.5) + middle);
    gl.activeTexture(gl.TEXTURE0 + DIGITS);
    gl.bindTexture(gl.TEXTURE_2D, digits);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, sheet);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  }
  writeDigits();

  /* ---- size ---- */
  const roomy = (sharp: number) => Math.min(sharp, Math.sqrt(5.2e6 / Math.max(1, ((element.clientWidth * viewW) / boxW) ** 2 * (viewH / viewW))));
  let sharpness = Math.min(window.devicePixelRatio || 1, 2);
  let fluffy = 1;
  function place() {
    const width = Math.max(1, Math.round(((element.clientWidth * viewW) / boxW) * roomy(sharpness)));
    const height = Math.max(1, Math.round((width * viewH) / viewW));
    if (canvas.width === width && canvas.height === height) return;
    canvas.width = width;
    canvas.height = height;
  }

  /* ---- drawing ---- */
  let night = dark ? 1 : 0;
  let wantNight = night;
  let light = 1;
  const middle: Vec3 = [(frame.left + frame.right) / 2, 0.2, 1];
  const reach = [(boxW / 2) * 0.92 + 1.3, 3.2, 9] as const;

  /**
   * Draws the first few things, or all of them, and says whether that was everything. The graphics chip gets each
   * material ready the first time it's drawn, which takes a moment, so it starts with one and adds one a frame.
   */
  function draw(gap: number, parts = Infinity) {
    const next = () => parts-- > 0;
    const scene = story.scene(gap);
    const { rows } = pen;
    for (const row of Object.values(rows)) row.count = 0;
    pen.lines.count = puffs.count = streaks.count = 0;
    pen.fluff.length = 0;

    scene.boxes.forEach((b, i) => {
      const w = 1 + (1 - b.size) * 0.45;
      rows.box.add(...qaxis(0, 1, 0, b.tilt), b.x, 0, b.z, w, w, b.size, b.digitSize, 1, 1, 1, count - 1 - i, b.digit, b.ring + b.caret, b.soot, b.green);
    });
    scene.chicks.forEach((chick, i) => drawChick(pen, chick, scene.boxes[i]!, scene.t, i));
    if (scene.bomb.shown) {
      const n = BOMB.leans;
      const s = scene.bomb.size;
      rows.bomb.add(...qaxis(...normalize(cross([0, 0, 1], n)), Math.acos(n[2])), ...scene.bomb.p, s[0] * BOMB.r, s[1] * BOMB.r, s[2] * BOMB.r, 0, 0, 0, 0, 0, 0, 0, 0, 0);
    }
    const spark = story.path.at(scene.fuse.tip);
    if (!scene.fuse.lit && scene.fuse.tip < story.path.length) rows.toy.add(...UPRIGHT, ...add(spark, [0, 0, scene.fuse.lift]), 0.056, 0.056, 0.056, 0, 0.6, 0.37, 0.16, 0.1, 0, 0, 0, 0);
    for (const b of scene.bits) rows.toy.add(...UPRIGHT, ...b.p, b.r, b.r * 0.8, b.r * 0.9, 0, 0.02, 0.018, 0.018, 0.3, 0, 0, 0, 0);

    const dim = Math.max(scene.dusk, 0.45 * night);
    if (scene.fuse.lit) {
      const g = scene.spark;
      const glow = (size: number, a: number, covers: number, hot: number) => streaks.add(...spark, 0, 0, 0, 0, 1.5, 0.7, 0.16, a, size, covers, 1, hot);
      if (dim > 0.05) glow(1.15 * g, 0.34 * dim, 0, 0);
      glow(0.25 * g, 0.95, mix(0.9, 0.2, dim), 1);
      streaks.add(...spark, 0, 0, 0, 0, 5, 4.6, 3.5, 1, 0.034 * g, 1, 0, 0);
    }
    const thinnest = (0.55 * viewH) / canvas.height;
    for (const s of scene.streaks) {
      const k = s.heat;
      const thick = Math.max(thinnest, (0.0036 + 0.0046 * s.thick) * (0.4 + 0.6 * k));
      const b = 1.2 + 3.4 * k;
      streaks.add(...s.p, ...s.from, ...s.to, b, mix(0.26, 0.66, k * s.thick) * b, (0.03 + 0.15 * k * s.thick) * b, Math.min(1, k * 1.6), thick, mix(1, 0.25, dim), 0, 0);
    }
    // the bang lights up everything, brightest where the bomb was
    if (scene.flash > 0.004) streaks.add(BOMB.p[0], -1.2, 1, 0, 0, 0, 0, 3, 2.7, 2.1, Math.min(1, scene.flash * 1.15), viewW * 0.9, 1, 1, 0);
    for (const p of scene.puffs.sort((a, b) => b.p[1] - a.p[1])) puffs.add(...p.p, p.r, p.shade, p.thick, p.heat, p.seed);
    for (const row of [...Object.values(rows), pen.lines, puffs, streaks]) row.send();

    /* ---- who lights what ---- */
    const big = scene.blast > 0.02;
    const flicker = 0.93 + 0.07 * Math.sin(scene.t * 61) + 0.05 * Math.sin(scene.t * 97);
    const fire = big ? [BOMB.p[0] - 0.2, -1.1, 1.3, 7 * scene.blast] : [spark[0], spark[1] - 0.13, spark[2] + 0.13, scene.fuse.lit ? scene.spark * mix(0.1, 1.75, dim) * flicker : 0];
    for (const s of Object.values(shaders)) {
      gl.useProgram(s.p);
      gl.uniform1i(s.at("uShadows"), SHADOWS);
      gl.uniform1i(s.at("uNoise"), NOISE);
      gl.uniform1i(s.at("uDigits"), DIGITS);
      gl.uniform4f(s.at("uView"), (view.left + view.right) / 2, (view.top + view.bottom) / 2, viewW / 2, viewH / 2);
      gl.uniform3f(s.at("uCamera"), scene.camera.x, scene.camera.z, scene.camera.zoom);
      gl.uniform3f(s.at("uMiddle"), ...middle);
      gl.uniform3f(s.at("uReach"), ...reach);
      gl.uniform2f(s.at("uScreen"), canvas.width, canvas.height);
      gl.uniform1f(s.at("uDusk"), dim);
      gl.uniform1f(s.at("uNight"), night);
      gl.uniform4f(s.at("uFire"), fire[0]!, fire[1]!, fire[2]!, fire[3]!);
      gl.uniform4f(s.at("uBomb"), ...scene.bomb.p, scene.bomb.shown ? BOMB.r : 0);
      gl.uniform2f(s.at("uRow"), ...frame.row);
    }
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.disable(gl.BLEND);

    const drawRope = () => {
      if (scene.fuse.tip >= story.path.length) return;
      gl.useProgram(shaders.rope.p);
      gl.uniform3f(shaders.rope.at("uLift"), 0, 0, scene.fuse.lift);
      gl.uniform2f(shaders.rope.at("uBurnt"), scene.fuse.tip, scene.fuse.lit ? 1 : 0);
      rope();
    };

    // 1. what the sun can see
    gl.activeTexture(gl.TEXTURE0 + SHADOWS);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, shadowBuffer);
    gl.viewport(0, 0, mapSize[0]!, mapSize[1]!);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.POLYGON_OFFSET_FILL);
    gl.polygonOffset(1.4, 2);
    if (next()) {
      gl.useProgram(shaders.cast.p);
      gl.uniform1i(shaders.cast.at("uCasting"), 1);
      for (const k of ["toy", "hat", "box", "bomb"] as const) shapes[k]();
      gl.useProgram(shaders.rope.p);
      gl.uniform1i(shaders.rope.at("uCasting"), 1);
      drawRope();
      gl.uniform1i(shaders.rope.at("uCasting"), 0);
    }
    gl.disable(gl.POLYGON_OFFSET_FILL);
    gl.bindTexture(gl.TEXTURE_2D, shadows);

    // 2. everything solid, from the front to the back
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    for (const k of ["box", "bomb", "hat", "eye", "beak", "toy"] as const) {
      if (!next()) break;
      gl.useProgram(shaders[k].p);
      shapes[k]();
    }
    if (next()) {
      gl.useProgram(shaders.line.p);
      lines();
    }
    if (next()) drawRope();
    if (next()) {
      const s = shaders.fluff;
      // as many strands as it takes to cover them, no more
      const unit = canvas.height / viewH;
      const thin = clamp(1.0 / unit, 0.0036, 0.014);
      const many = Math.round(Math.min(MOST, 64 / thin) * fluffy);
      gl.useProgram(s.p);
      gl.uniform1f(s.at("uWide"), thin / Math.sqrt(fluffy));
      for (const { face: isFace, turn, p, size, chick, box, bare, mouth, spiky } of pen.fluff) {
        gl.uniform4f(s.at("uTurn"), ...turn);
        gl.uniform4f(s.at("uSize"), ...size);
        gl.uniform3f(s.at("uPlace"), ...p);
        gl.uniform1f(s.at("uFace"), isFace ? 1 : 0);
        gl.uniform1f(s.at("uSoot"), chick.soot);
        gl.uniform1f(s.at("uSpiky"), spiky);
        gl.uniform1f(s.at("uBare"), bare);
        gl.uniform1f(s.at("uPuff"), isFace ? chick.puff : 1);
        gl.uniform1f(s.at("uMouth"), mouth);
        gl.uniform1f(s.at("uEmber"), chick.ember);
        gl.uniform1f(s.at("uBox"), box);
        gl.uniform1f(s.at("uTwist"), isFace ? chick.twist : 0);
        gl.uniform2f(s.at("uShut"), ...(chick.joy ? [1, 1] : chick.shut) as [number, number]);
        if (isFace) gl.uniform3f(s.at("uTrail"), ...chick.trail);
        else gl.uniform3f(s.at("uTrail"), 0, 0, 0);
        if (isFace) face(many);
        else feather(Math.round(FEATHER * clamp(many / 9000, 0.35, 1)));
      }
    }

    // 3. the page, and what floats in front of it all
    if (next()) {
      const s = shaders.floor;
      gl.useProgram(s.p);
      gl.uniform1f(s.at("uMark"), scene.fuse.mark);
      gl.uniform1f(s.at("uMarked"), scene.fuse.marked);
      gl.uniform1f(s.at("uFuseX"), fuseX(count));
      gl.uniform1f(s.at("uScorch"), scene.scorch);
      gl.uniform1f(s.at("uShade"), shared ? 0 : scene.dusk * 0.96);
      floor();
    }
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    if (next()) {
      gl.useProgram(shaders.smoke.p);
      smoke(puffs.count);
    }
    if (next()) {
      gl.disable(gl.DEPTH_TEST); // a glow has nothing to be behind
      gl.useProgram(shaders.spark.p);
      sparks(streaks.count);
    }
    gl.depthMask(true);
    gl.bindVertexArray(null);

    const now = 1 - scene.dusk + scene.flash;
    if (Math.abs(now - light) > 0.001) onLight((light = now));
    onFuse(scene.fuse.lit ? 0.56 + 0.5 * scene.dusk : 0, (spark[0] - middle[0]) / (boxW / 2));
    return parts >= 0;
  }

  /* ---- the loop: runs while somebody can see it ---- */
  let request = 0;
  let before = 0;
  let onScreen = true;
  let gone = false;
  let busyUntil = 0;
  let warm = still ? 0 : 1; // how much of the picture it has got ready, then 0
  let drawing: WebGLSync | null = null; // tells when the last part is done
  let slowly = 0;

  // a slow device gets less fluff, then a softer picture, rather than a slow one
  const softest = Math.min(sharpness, 0.85);
  const gaps: number[] = [];
  function keepPace(gap: number) {
    if (gaps.push(gap) < 20) return;
    const usual = gaps.sort((a, b) => a - b)[10]!;
    gaps.length = 0;
    if (usual < 0.021) return;
    if (fluffy > 0.5) fluffy -= 0.25;
    else if (sharpness > softest) sharpness = Math.max(softest, sharpness * 0.8);
    place();
  }

  function tick(now: number) {
    request = 0;
    if (gone) return;
    if (warm) {
      before = now;
      if (!drawing || gl.getSyncParameter(drawing, gl.SYNC_STATUS) === gl.SIGNALED) {
        if (draw(0, warm++)) {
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
    if (onScreen) request = requestAnimationFrame(tick);
    const passed = (now - before) / 1000;
    // sixty times a second is plenty, and thirty when all that moves is the spark
    const calm = now > busyUntil && !story.busy();
    if (passed < (calm ? 0.03 : 0.0125)) return;
    before = now;
    if (!calm) keepPace(passed);
    const gap = Math.min(passed, 0.05);
    night += clamp(wantNight - night, -gap * 3, gap * 3);
    story.step(gap);
    draw(gap);
  }
  function wake() {
    if (gone) return;
    busyUntil = performance.now() + 2500;
    if (still) settle();
    else if (!request && onScreen) {
      before = performance.now() - 16;
      request = requestAnimationFrame(tick);
    }
  }
  /** Reduced motion: only how things end up. */
  function settle() {
    night = wantNight;
    draw(0);
  }

  const resize = new ResizeObserver(() => {
    place();
    if (still || !request) draw(0);
  });
  resize.observe(element);
  const watch = new IntersectionObserver(([entry]) => {
    onScreen = entry?.isIntersecting ?? true;
    if (!onScreen) onFuse(0, 0);
    if (onScreen && !still) wake();
  });
  watch.observe(canvas);
  element.prepend(canvas);
  place();
  if (still) {
    story.step(1);
    settle();
    // without the acting only the time that's left needs a clock
    if (seconds > 0)
      slowly = window.setInterval(() => {
        story.step(0.25);
        draw(0);
      }, 250);
  } else request = requestAnimationFrame(tick);
  void document.fonts?.ready.then(() => {
    if (gone) return;
    writeDigits();
    if (still) draw(0);
  });

  return {
    wake,
    setDark(to: boolean) {
      wantNight = to ? 1 : 0;
      wake();
    },
    notice(x: number, y: number) {
      const across = mix(frame.left, frame.right, x / element.clientWidth);
      const high = mix(frame.top, frame.bottom, y / element.clientHeight);
      story.notice([across, -3, (high + 3 * SIN) / COS]);
    },
    destroy() {
      gone = true;
      cancelAnimationFrame(request);
      clearInterval(slowly);
      resize.disconnect();
      watch.disconnect();
      // the page gets its light back, whatever was going on
      if (light !== 1) onLight(1);
      onFuse(0, 0);
    },
  };
}
