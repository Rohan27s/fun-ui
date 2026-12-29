"use client";

/**
 * Train loader - the engine.
 *
 * A loading bar where two kids lay the track in front of a train that isn't
 * going to stop. Every 9% is a piece: he throws it, she slams it down. If your
 * progress stalls she waits with her hand out, and if it drops they un-build
 * it. At 99% there's a piece missing, so at 100 he lies down in the gap.
 *
 * No dependencies: one WebGL2 canvas, drawn over whatever page it sits on.
 * The acting is in acting.ts; this file turns it into wood and wool. React
 * users want TrainLoader.tsx; everyone else can call
 * createTrain(element, options) directly.
 *
 * MIT licensed. Made by Rohan Gotwal - https://x.com/rohangotwal
 */
import {
  AXLES, CLACK, CLEARED, FLOOR, GONE, HALF, HEAD, HER, HIM, HOP, LANDS, LAST, MISSING, PI, PIECE, PIECES, READY, REST, ROUND, SEEN, STRAIGHT, TAU, TOP,
  WAGONS, WAIT, WAITED,
  add, between, blend, clamp, cross, crown, dot, down, driving, herEnding, hisEnding, hisSpot, hisWork, inHerHands, inTheAir, inside, length,
  looseHat, loosePiece, mix, normalize, pick, pieceX, pulled, qmul, ride, rotate, scale, smooth, sub, tower, trackEnds, trainAt, trainThen,
  turnX, turnY, turnZ, working,
  type Driver, type Placed, type Pose, type Quat, type Vec3,
} from "./acting";

export interface TrainOptions {
  /** Moonlight and a headlight instead of sun, for dark pages. */
  dark?: boolean;
  /** Skip the running about, e.g. for prefers-reduced-motion. */
  still?: boolean;
  /** Called when he's in the gap and the track is complete, half a second after 100. */
  onFull?: () => void;
  /** Called once the missing piece has turned up, about two and a half seconds after 100. */
  onDone?: () => void;
}

export interface Train {
  /** Progress, 0 to 100. Go lower and they take the track up again. */
  set(value: number): void;
  /** Sun (false) or moonlight (true). */
  setDark(dark: boolean): void;
  /** Stop, and remove the canvas. */
  destroy(): void;
}

/* -------------------------------------------------------------------------- */
/*  The view                                                                  */
/* -------------------------------------------------------------------------- */

/** What the element covers, in scene units, and how far the canvas reaches past it. */
const BOX = { left: -2.85, right: 2.85, top: 2.2, bottom: -1.05 };
const VIEW = { left: -3.6, right: BOX.right, top: 2.95, bottom: BOX.bottom };
/** Shape of the element: width over height. */
export const ASPECT = (BOX.right - BOX.left) / (BOX.top - BOX.bottom);
/** The bar's sides and the top of the text under it, as shares of the element. */
export const BAR_SIDE = (BOX.right - HALF - 0.12) / (BOX.right - BOX.left);
export const BAR_TOP = (BOX.top - 0.3) / (BOX.top - BOX.bottom);
export const TEXT_TOP = (BOX.top + 0.76) / (BOX.top - BOX.bottom);

/** The camera looks down at the page from in front. */
const EYE = 20;
const TILT = (36 * PI) / 180;
const [SIN, COS] = [Math.sin(TILT), Math.cos(TILT)];

/** Lights: a soft sun over your left shoulder and an open sky, a few samples each. */
const SUN = normalize([-0.62, -0.36, 0.86]);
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
  const k = 0.12 * Math.sqrt((i + 0.5) / SUNS);
  LIGHTS.push(basis(normalize(add(SUN, add(scale(r, Math.cos(a) * k), scale(u, Math.sin(a) * k))))));
}
for (let i = 0; i < SKIES; i++) {
  const r = Math.sqrt(((i + 0.5) / SKIES) * 0.88);
  const a = i * 2.4 + 0.8;
  LIGHTS.push(basis([r * Math.cos(a), r * Math.sin(a), Math.sqrt(1 - r * r)]));
}
/** Each light's shadow map is a tile of one texture, covering this much. */
const TILES = 3;
const REACH = { x: 4, y: 2.4, z: 7 };
const MIDDLE: Vec3 = [0, 0.15, 0.7];

/* -------------------------------------------------------------------------- */
/*  Shaders                                                                   */
/* -------------------------------------------------------------------------- */

const f = (x: number) => x.toFixed(5);
const v3 = (v: Vec3) => `vec3(${v.map(f).join(",")})`;

/** What a solid thing is made of. */
const PAINT = 0, WOOD = 1, FACE = 2, BRASS = 3, TRACK = 4, JUMPER = 5, OVERALLS = 6, EYEBALL = 7, LAMP = 8, WHEEL = 9, SKIN = 10, SEEDS = 11, PETAL = 12, STRIPES = 13, ARCH = 14;

const SHARED = /* glsl */ `
precision highp float;
precision highp int;
precision highp sampler2DShadow;
precision highp sampler3D;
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
  return vec4(c * w, w * 2. - 30., w);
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
    s += texture(uShadows, vec3((tile + clamp(c.xy + o, .003, .997)) / ${f(TILES)}, c.z + dot(o, slope) - .0014));
  }
  return s / float(looks);
}
/** Sun in x, sky in y, the sky weighed by how squarely it lands on n. */
vec2 light(vec3 p, vec3 n, float soften, float haze, int looks, int around, float turn) {
  float a = 0., b = 0.;
  for (int i = 0; i < ${SUNS}; i++) a += visible(i, p, n, soften, looks, turn);
  for (int i = ${SUNS}; i < ${SUNS + SKIES}; i++) b += visible(i, p, n, haze, around, turn) * max(dot(n, uLights[i][2]), 0.) / uLights[i][2].z;
  return vec2(a / ${SUNS}., b / ${SKIES}.);
}
`;

const LIGHTING = /* glsl */ `
${SHARED}
${SHADOWS}
uniform vec2 uScreen;
uniform float uNight;
uniform vec4 uLamp;  // where the headlight is, and how bright
const vec3 SUN = ${v3(SUN)}, VIEW = vec3(0., ${f(-COS)}, ${f(SIN)});

vec3 sunColor() { return mix(vec3(1., .930, .830), vec3(.170, .225, .370), uNight); }
vec3 skyColor() { return mix(vec3(.960, .975, 1.), vec3(.110, .140, .235), uNight); }

/** Whatever goes into a tunnel is gone. */
bool gone(vec3 p) { return abs(p.x) > ${f(HALF - 0.05)} && abs(p.y) < .62 && p.z < 1.165 && p.z > -.19; }
/** Turns the looks differently at every pixel, so no edge shows. */
float shuffle() { return fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))); }
/** The headlight, on a surface facing n. */
vec3 beam(vec3 p, vec3 n) {
  if (uLamp.w <= 0.) return vec3(0.);
  vec3 d = p - uLamp.xyz;
  float far = length(d);
  d /= far;
  return vec3(1., .70, .34) * uLamp.w * smoothstep(.66, .97, dot(d, vec3(.9578, -.0862, -.2740))) * max(dot(n, -d) * .8 + .2, 0.) / (.32 + far * far);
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
float edges(float right) {
  vec2 e = gl_FragCoord.xy / uScreen;
  return smoothstep(0., .05, e.x) * smoothstep(1., 1. - right, e.x) * smoothstep(0., .06, e.y) * smoothstep(1., .93, e.y);
}
float speck(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * .1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float grain(vec2 p) {
  vec2 i = floor(p), k = fract(p);
  k = k * k * (3. - 2. * k);
  return mix(mix(speck(i), speck(i + vec2(1, 0)), k.x), mix(speck(i + vec2(0, 1)), speck(i + 1.), k.x), k.y);
}
`;

/* The page round the bar has no colour of its own: it only darkens and
   lightens what's behind it, so the bar looks cut into any background.
   Most of it is flat, with light that changes slowly. That part is worked out
   first, in a small picture, and the real one only adds the edges of shadows. */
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
uniform highp sampler2D uDepths;  // the shadow maps again, as plain numbers
uniform sampler2D uSmall;  // the small picture: sun, half the sky, and whether a shadow is near
uniform bool uAhead;       // while it's being made
out vec4 color;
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
  return vec2(found, found > 0. ? far / found * ${f(REACH.z * 2)} : 1.5);
}
/** The sun, with a softer shadow the higher up the thing that casts it. */
float sunny(vec3 p, vec3 n) {
  float s = 0., soften = .035 + .085 * min(between(p, .13, 6, speck(gl_FragCoord.xy)).y, 4.);
  for (int i = 0; i < ${SUNS}; i++) s += visible(i, p, n, soften, 6, shuffle());
  return s / ${SUNS}.;
}
void main() {
  if (uCasting) { color = vec4(1.); return; }
  vec3 n = normalize(vNormal), p = vPos + n * .012;
  if (uAhead) {
    if (vOut < .05) discard;
    float found = between(p, .34, 24, shuffle()).x;
    color = vec4(found < 24. ? 1. : 0., light(p, n, .3, .6, 0, 16, shuffle()).y * .5, found > 0. && found < 24. ? 1. : 0., 1.);
    return;
  }
  vec2 l;
  if (vOut > .08) {
    vec3 small = texture(uSmall, gl_FragCoord.xy / uScreen).rgb;
    l = vec2(small.b > 0. ? sunny(p, n) : small.r, small.g * 2.);
  } else {
    l = light(p, n, .3, .6, 0, 5, shuffle());
    l.x = sunny(p, n);
  }
  vec3 lamp = beam(p, n);
  if (vOut < -.0045) {
    // green felt
    vec3 felt = vec3(.060, .122, .070) * (.70 + .30 * grain(vPos.xy * 90.) + .30 * grain(vPos.xy * 210.));
    color = vec4(develop(felt * (sunColor() * .8 * l.x + skyColor() * .4 * l.y + lamp)), 1.) * edges(.13);
    return;
  }
  // how bright this spot is next to the flat, open page
  float lit = (.726 * l.x * max(dot(n, SUN), 0.) / SUN.z + .37 * l.y) / 1.096;
  float shade = pow(clamp(lit, 0., 1.), .4545), dark = (1. - shade) * mix(1., .8, uNight);
  float glow = clamp(lit - 1., 0., 1.) * mix(.8, .1, uNight);
  // at night, a rim of moonlight keeps the edge visible on black
  glow += uNight * .5 * smoothstep(.10, .0, abs(vOut - .02)) * clamp(dot(n, vec3(.3, -.6, .25)), 0., 1.);
  vec3 cool = mix(vec3(.13, .100, .09), vec3(0.), uNight);
  float warm = sqrt(lamp.r) * .55;
  color = vec4(cool * dark + glow * mix(vec3(1.), vec3(.55, .68, 1.), uNight) + warm * vec3(1., .78, .46), clamp(dark + glow + warm * .5, 0., 1.)) * edges(.13);
  color.a += (shuffle() - .5) / 255.; // so a slow fade has no steps in it
}`;

/* Everything turned, sawn or painted shares one shader. */
const SOLID_VS = /* glsl */ `#version 300 es
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aSide;   // its normal, or the corner of the box it belongs to
layout(location = 2) in float aMark;
layout(location = 3) in vec4 iTurn;
layout(location = 4) in vec4 iPos;    // xyz, how round
layout(location = 5) in vec4 iSize;   // half size, a random number
layout(location = 6) in vec4 iColor;  // rgb, what it's made of
layout(location = 7) in vec4 iMore;
uniform int uKind;
out vec3 vPos, vNormal, vAt, vUnit;
out float vMark;
flat out vec4 vColor, vMore, vSize;
${CAMERA}
void main() {
  vec3 l, n;
  if (uKind == 0) {
    // a box with round edges, whose top can sag to the sides
    l = aSide * (iSize.xyz - iPos.w) + aPos * iPos.w;
    l.z -= iMore.w * l.y * l.y;
    n = normalize(vec3(aPos.x, aPos.y + 2. * iMore.w * l.y * aPos.z, aPos.z));
  } else if (uKind == 1) {
    l = aPos * iSize.xyz;
    n = normalize(aSide / iSize.xyz);
  } else {
    // a limb: long, with a different thickness at each end
    l = aPos * mix(iPos.w, iSize.y, aMark) + vec3(0., 0., iSize.x * aMark);
    n = normalize(aPos + vec3(0., 0., (iPos.w - iSize.y) / max(iSize.x, 1e-3)) * (1. - abs(aPos.z)));
  }
  vAt = l; vUnit = aPos; vMark = aMark; vColor = iColor; vMore = iMore; vSize = iSize;
  vPos = spin(iTurn, l) + iPos.xyz;
  vNormal = spin(iTurn, n);
  gl_Position = camera(vPos);
}`;
const SOLID_FS = /* glsl */ `#version 300 es
${LIGHTING}
in vec3 vPos, vNormal, vAt, vUnit;
in float vMark;
flat in vec4 vColor, vMore, vSize;
uniform sampler3D uLumps, uCurls;
out vec4 color;
const float LONG = ${f(PIECE.long / 2)}, WIDE = ${f(PIECE.wide)};

/** Hard edge at 0, one pixel soft: 1 where d is below it. */
float under(float d) { float w = fwidth(d) * .75 + 1e-4; return smoothstep(w, -w, d); }
/** The outline of a piece of track: a knob at one end, its socket at the other. Below 0 is wood. */
float knob(vec2 p, float x, float more) { return min(length(p - vec2(x, 0.)) - .040 - more, max(abs(p.y) - .018 - more, abs(p.x - x + .03) - .03)); }
float outline(vec2 p) {
  vec2 q = abs(p) - vec2(LONG - .012, WIDE - .02);
  float box = length(max(q, 0.)) + min(max(q.x, q.y), 0.) - .016;
  return max(min(box, knob(p, LONG + .036, 0.)), -knob(p, -LONG + .036, .005));
}
float woodgrain(vec3 p, float seed) {
  float a = texture(uLumps, vec3(p.x * .42, p.y * 3.1, p.z * 3.1) + seed * 7.3).a, b = texture(uCurls, vec3(p.x * .16, p.y * 2.6, p.z * 2.6) + seed * 3.1).r;
  return clamp(smoothstep(.15, .85, b) * .6 + a * .5, 0., 1.);
}
/** The room as fresh paint sees it: a window to the left, a pale ceiling, the page below. */
vec3 room(vec3 r, float rough) {
  float w = mix(.05, .30, rough);
  vec3 c = mix(vec3(.50, .44, .37), mix(vec3(.50, .50, .52), vec3(.78, .82, .88), clamp(r.z, 0., 1.)), smoothstep(-.12 - w, .12 + w, r.z));
  vec3 k = normalize(vec3(-.60, -.30, .74)), x = normalize(cross(vec3(0, 0, 1), k)), y = cross(k, x);
  float z = dot(r, k);
  vec2 q = vec2(dot(r, x), dot(r, y)) / max(z, .05);
  float pane = smoothstep(.34 + w, .34 - w, abs(q.x)) * smoothstep(.42 + w, .42 - w, abs(q.y)) * step(0., z);
  return (c + vec3(3.6, 3.4, 3.1) * pane * mix(1., .55, rough)) * mix(vec3(1.), vec3(.13, .17, .28), uNight);
}

/** A painted face. more: eyes (1 shut, 2 laughing), where they look, brows, mouth. */
void face(inout vec3 c, inout float rough, vec4 more, vec3 hair, float seed) {
  float a = atan(vUnit.y, vUnit.x), b = asin(clamp(vUnit.z, -1., 1.)), side = abs(a);
  c = mix(vec3(.63, .385, .225), vec3(.80, .535, .345), .35 + .65 * woodgrain(vAt.zxy * .8, seed));
  rough = .42;
  // cheeks
  c = mix(c, vec3(.80, .190, .120), smoothstep(.21, .06, length(vec2(side - .60, b + .27))) * .55);
  float fringe = mix(.30 + .030 * cos(a * 13. + 1.), -.50, smoothstep(.86, 1.12, side)), isHair = under((fringe - b) * .2);
  c = mix(c, hair * (.80 + .30 * woodgrain(vAt.zxy * .8, seed)), isHair);
  // eyes, with a glint
  vec2 e = vec2(side - .315, b + .035);
  float shut = min(more.x, 1.);
  float eye = more.x > 1.5
    ? under(max(abs(b + .010 + 9.5 * e.x * e.x) - .019, abs(e.x) - .088))
    : under((length(e / vec2(.080, mix(.128, .016, shut))) - 1.) * .08);
  float glint = under(length(vec2(a - sign(a) * .315, e.y) - vec2(more.y * .03 - .022, .050)) - .026) * (1. - shut);
  float brow = under(max(abs(b - .215 - more.z * (side - .32) + .9 * (side - .32) * (side - .32)) - .020, abs(side - .32) - .125));
  c = mix(c, hair * .55, brow * (1. - isHair));
  c = mix(mix(c, vec3(.012, .009, .008), eye), vec3(.95), glint * eye);
  rough = mix(mix(rough, .30, isHair), .16, eye);
  // mouth
  vec3 inner = vec3(.150, .018, .014), tongue = vec3(.62, .12, .10), teeth = vec3(1.02, .99, .92);
  float m = more.w;
  if (m > 2.) {
    float w = m - 2., o = under((length(vec2(a, b + .455) / vec2(.050 + .045 * w, .030 + .095 * w)) - 1.) * .07);
    c = mix(mix(c, inner, o), tongue, o * under(length(vec2(a, (b + .455 + .07 * w) * 1.3)) - .050 * w));
  } else if (m > 1.05) {
    float k = 1. - a * a / .09, high = .088 * sqrt(max(k, 0.)), y = abs(b + .435 - .050 * (1. - k));
    c = mix(c, inner, under(max(y - high, side - .300)));
    c = mix(c, teeth * (1. - .62 * under(y - .0060)) * (1. - .30 * under(abs(fract(a * 11. + .5) - .5) * .09 - .0028)), under(max(y - high + .014, side - .284)));
  } else if (m > .3) {
    float w = .34 * m, y = b + .330, k = 1. - a * a / (w * w), smile = under(max(max(y + .030 * k, -.270 * k - y), side - w));
    c = mix(c, inner, smile);
    c = mix(c, teeth * .88, smile * under(max(-.030 * k - .060 - y, side - w * .66)));
    c = mix(c, tongue, smile * under(length(vec2(a, (y + .32 * m) * 1.5)) - .095));
  } else {
    c = mix(c, vec3(.16, .030, .022), under(max(abs(b + .43 + m * a * a * 3.) - .015, side - .115)));
  }
}

void main() {
  int is = int(vColor.w + .5);
  if (is != ${TRACK} && is != ${ARCH} && gone(vPos)) discard;
  vec3 n = normalize(vNormal), c = vColor.rgb, p = vAt;
  float rough = .30, coat = 1., lamp = 0.;
  if (is == ${TRACK} && vMark < .5) {
    // the top is a plain rectangle until here: cut it out, and round its edge
    float d = outline(p.xy);
    if (d > 0.) discard;
    if (!uCasting && d > -.008) {
      vec2 e = vec2(.001, 0.), g = vec2(outline(p.xy + e.xy) - outline(p.xy - e.xy), outline(p.xy + e.yx) - outline(p.xy - e.yx));
      if (length(g) > 1e-5) n = normalize(n + vec3(normalize(g), 0.) * smoothstep(-.008, 0., d) * 1.1);
    }
  }
  if (uCasting) { color = vec4(1.); return; }

  if (is == ${PAINT}) {
    c *= .95 + .10 * woodgrain(p * 1.3, vSize.w);
    n = normalize(n + (texture(uLumps, p * 2.3 + vSize.w).rgb - .5) * .035);
  } else if (is == ${WOOD} || is == ${TRACK} || is == ${ARCH}) {
    float g = woodgrain(p, vSize.w);
    c = mix(c * .74, c * 1.10, g);
    rough = .48; coat = .55;
    if (is == ${TRACK}) {
      // two sleepers and two grooves
      float top = step(vMark, .5);
      c = mix(c, vec3(.115, .050, .022) * (.7 + .6 * g), under(max(abs(abs(p.x) - LONG * .5) - .026, abs(p.y) - .262)) * top * .86);
      c *= mix(1., .62, smoothstep(.040, .030, abs(abs(p.y) - .17)) * top) * mix(1., .80, vMark);
    }
  } else if (is == ${FACE}) {
    coat = .8;
    face(c, rough, vMore, vColor.rgb, vSize.w);
  } else if (is == ${JUMPER}) {
    float z = p.z / vSize.z;
    c = mix(c, vec3(.80, .70, .54), under((abs(fract(z * 8.7 + .2) - .5) - .25) * .12));
    c = mix(mix(c, vMore.rgb, under(z - .075)), vColor.rgb, under(.338 - z));
  } else if (is == ${OVERALLS}) {
    // a bib with two straps, two buttons and a pocket
    float z = p.z / vSize.z, y = p.y / vSize.y;
    float d = p.x < 0. ? z - .205 : min(z - .185, max(z - .292, abs(y) - .080));
    d = min(d, max(abs(abs(y) - .066 + .10 * (z - .29) * sign(p.x)) - .017, .18 - z));
    c = mix(c, vMore.rgb, under(d));
    if (p.x > 0.) {
      c = mix(c, vec3(.90, .58, .16), under(length(vec2(abs(y) - .062, z - .270)) - .015));
      c *= 1. - .30 * under(abs(max(abs(y) - .042, abs(z - .215) - .026)) - .0035);
    }
  } else if (is == ${EYEBALL}) {
    float lid = smoothstep(-.05, .05, vUnit.z - vSize.w);
    c = mix(vec3(.86, .83, .78), vec3(.010, .008, .008), smoothstep(vMore.w - .03, vMore.w + .03, dot(normalize(vUnit), normalize(vMore.xyz))));
    c = mix(c, vec3(.060, .052, .050), lid);
    rough = mix(.08, .5, lid); coat = mix(1., .3, lid);
  } else if (is == ${LAMP}) {
    c = vec3(.93, .84, .60); rough = .10; lamp = mix(.10, 1.6, uNight);
  } else if (is == ${WHEEL}) {
    // a tyre, five spokes and a brass hub
    float r = length(vUnit.xy), tyre = under(.775 - r), out_ = step(0., vUnit.z);
    float spokes = under(max((abs(fract(atan(vUnit.y, vUnit.x) * 5. / 6.28319) - .5) - .13) * r * 1.2, max(r - .70, .24 - r))) * out_;
    c = mix(mix(c, vMore.rgb, tyre), mix(vColor.rgb * 2.6 + .030, vMore.rgb, .30), spokes);
    c = mix(c, vec3(.80, .52, .16), under(r - .13) * out_);
    rough = mix(.30, .40, tyre);
  } else if (is == ${SEEDS}) {
    // seeds in a spiral, the way they grow
    vec2 q = p.xy / .092;
    float r = length(q), i = floor(r * r * 150.), near = 9.;
    for (int k = -22; k <= 22; k++) {
      float j = i + float(k);
      if (j < 0. || j > 150.) continue;
      near = min(near, length(q - sqrt(j / 150.) * vec2(cos(j * 2.399963), sin(j * 2.399963))));
    }
    c = mix(vec3(.020, .009, .004), mix(vec3(.150, .062, .018), vec3(.42, .20, .035), smoothstep(.45, .95, r)), smoothstep(.085, .02, near));
    rough = .55; coat = .5;
  } else if (is == ${PETAL}) {
    c = mix(c * vec3(.92, .62, .5), c * 1.08, smoothstep(0., .55, vUnit.x * .5 + .5)) * (.93 + .07 * cos(vUnit.y * 13.));
    rough = .42; coat = .6;
  } else if (is == ${STRIPES}) {
    c = mix(c, vMore.rgb, under((abs(fract(atan(vUnit.y, vUnit.x) * 18. / 6.2832) - .5) - .17) * length(vUnit.xy) * .35));
    rough = .60; coat = .35;
  } else if (is == ${SKIN}) {
    rough = .62; coat = .4;
  }

  vec2 l = light(vPos + n * .016, n, .030, .10, 3, 2, shuffle());
  float open = mix(.45, 1., l.y), away = 1. - clamp(dot(n, VIEW), 0., 1.);
  vec3 seen = room(reflect(-VIEW, n), rough) * open;
  if (is == ${BRASS}) {
    c = (c + (1. - c) * pow(away, 5.)) * (seen * .78 + sunColor() * l.x * shine(n, .28) * 8. + beam(vPos, n));
    color = vec4(develop(c), 1.) * edges(.035);
    return;
  }
  // light bounced up off the page fills in from below
  vec3 bounce = vec3(.30, .245, .185) * mix(1., .18, uNight) * (.5 - .5 * n.z) * open * smoothstep(-.3, .5, vPos.z + .3);
  c *= sunColor() * .84 * max(dot(n, SUN), 0.) * l.x + skyColor() * .47 * l.y + bounce + mix(.035, .012, uNight) + beam(vPos, n) + lamp * 4.;
  c += coat * ((.04 + .60 * pow(away, 5.)) * seen * .62 * (1. - rough * .6) + sunColor() * l.x * shine(n, rough) * .55);
  color = vec4(develop(c), 1.) * edges(.035);
}`;

/* The hats: wool pulled tight over whatever is underneath. */
const KNIT_VS = /* glsl */ `#version 300 es
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec4 aWool;   // round it, up it, how far round, 1 on the brim
uniform vec4 uTurn, uPlace;
out vec3 vPos, vNormal, vAround;
out vec4 vWool;
${CAMERA}
void main() {
  vPos = spin(uTurn, aPos * uPlace.w) + uPlace.xyz;
  vNormal = spin(uTurn, aNormal);
  vAround = spin(uTurn, normalize(vec3(-aPos.y, aPos.x, 1e-4)));
  vWool = aWool;
  gl_Position = camera(vPos);
}`;
const KNIT_FS = /* glsl */ `#version 300 es
${LIGHTING}
in vec3 vPos, vNormal, vAround;
in vec4 vWool;
uniform vec3 uColor;
uniform vec3 uStitch;  // stitches round it, rows up it, how thick they are
out vec4 color;
float leg(float x, float y) { return sqrt(max(0., 1. - x * x)) * sqrt(max(0., 1. - y * y * .80)); }
/** How high the wool stands: ribs on the brim, rows of little Vs above it. */
float wool(vec2 w) {
  float u = w.x * uStitch.x, v = w.y * uStitch.y, x = abs(fract(u) - .5);
  if (vWool.w > .5) {
    float y = fract(v * 1.15 - x * .9) - .5;
    return sqrt(max(0., 1. - pow(x * 2.12, 2.))) * (.62 + .38 * sqrt(max(0., 1. - y * y * 3.2)));
  }
  return leg((x - .25) / .265, (fract(v + x * 1.15) - .5) / .52);
}
void main() {
  if (gone(vPos)) discard;
  if (uCasting) { color = vec4(1.); return; }
  vec3 flat_ = normalize(vNormal), t = normalize(vAround - flat_ * dot(vAround, flat_)), b = cross(flat_, t);
  // fewer stitches near the crown, and none at all when they're smaller than the pixels
  vec2 w = vWool.xy, e = vec2(.0035 / max(vWool.z, .2), .0035);
  float fine = 1. - smoothstep(.22, .55, max(fwidth(w.x) * uStitch.x, fwidth(w.y) * uStitch.y));
  float high = mix(.66, wool(w), fine);
  float du = wool(w + vec2(e.x, 0.)) - wool(w - vec2(e.x, 0.)), dv = wool(w + vec2(0., e.y)) - wool(w - vec2(0., e.y));
  vec3 n = normalize(flat_ - (t * du - b * dv) * fine * uStitch.z * 1.25 / .007);
  float fluff = mix(.5, grain(vec2(w.x * uStitch.x * 9. + w.y * uStitch.y * 4., w.y * uStitch.y * 3. - w.x * uStitch.x * 5.)), fine);
  vec2 l = light(vPos + flat_ * .022, flat_, .040, .12, 3, 2, shuffle());
  vec3 c = uColor * (.86 + .28 * fluff);
  float deep = mix(.30, 1., smoothstep(.05, .75, high));
  c = mix(c * c * 1.1, c, deep);
  float away = clamp(1. - dot(flat_, VIEW), 0., 1.);
  vec3 lit = sunColor() * .86 * max((dot(n, SUN) + .22) / 1.22, 0.) * mix(.05, 1., l.x) + skyColor() * .48 * l.y * mix(.7, 1., clamp(n.z, 0., 1.));
  lit += vec3(.20, .165, .125) * (.5 - .5 * n.z) * mix(1., .2, uNight) + mix(.045, .015, uNight) + beam(vPos, n);
  c = c * deep * lit + (c * .75 + .05) * pow(away, 2.6) * (sunColor() * .42 * l.x * max(dot(flat_, SUN) + .35, 0.) + skyColor() * .20 * l.y);
  color = vec4(develop(c), 1.) * edges(.035);
}`;

/* Loose wool, drawn in shells: every copy is a bit bigger with more holes in
   it, until only the tips are left. The sheep, a bobble, and the smoke.
   Shadows on it are soft, so they're looked up per point, not per pixel. */
const WOOL_VS = /* glsl */ `#version 300 es
layout(location = 0) in vec3 aDir;
layout(location = 1) in vec4 iTurn;
layout(location = 2) in vec4 iPos;    // xyz, how boxy
layout(location = 3) in vec4 iSize;   // half size, a random number
layout(location = 4) in vec4 iRest;   // half size as far as the wool knows, length of the wool
layout(location = 5) in vec4 iColor;  // rgb, how lumpy
out vec3 vPos, vNormal, vAt;
out vec2 vLight;
flat out vec4 vColor;
flat out vec4 vTurn;
${CAMERA}
${SHADOWS}
uniform sampler3D uLumps;
uniform float uShell;
void main() {
  float e = iPos.w;
  vec3 l = aDir * pow(pow(abs(aDir.x), e) + pow(abs(aDir.y), e) + pow(abs(aDir.z), e), -1. / e);
  vNormal = normalize(sign(aDir) * pow(abs(l) + 1e-5, vec3(e - 1.)) / iSize.xyz);
  vAt = l * iRest.xyz * 1.28 + iSize.w * vec3(3.7, 5.1, 2.3);
  float lump = textureLod(uLumps, vAt, 0.).a;
  vColor = iColor;
  vTurn = iTurn;
  vPos = spin(iTurn, l * iSize.xyz + vNormal * ((lump - .45) * iColor.w + uShell * iRest.w)) + iPos.xyz;
  if (!uCasting) {
    vec3 n = spin(iTurn, vNormal);
    vLight = light(vPos + n * .035, n, .05, .13, 6, 4, 0.);
  }
  gl_Position = camera(vPos);
}`;
const WOOL_FS = /* glsl */ `#version 300 es
${LIGHTING}
in vec3 vPos, vNormal, vAt;
in vec2 vLight;
flat in vec4 vColor;
flat in vec4 vTurn;
uniform sampler3D uLumps, uCurls;
uniform float uShell;
out vec4 color;
vec3 spin(vec4 q, vec3 v) { return v + 2. * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
void main() {
  if (gone(vPos)) discard;
  if (uCasting) { color = vec4(1.); return; }
  float curl = texture(uCurls, vAt * 2.05).r, high = .10 + .62 * curl + .34 * texture(uCurls, vAt * 6.3).r;
  float there = uShell < .01 ? 1. : smoothstep(uShell - .07, uShell + .05, high);
  if (there < .25) discard;
  vec4 lump = texture(uLumps, vAt);
  vec3 g = lump.rgb * 2. - 1., n = normalize(vNormal), flat_ = spin(vTurn, n);
  n = normalize(n - (g - n * dot(g, n)) * .85);
  vec2 e = vec2(.012, 0.);
  vec3 cg = vec3(texture(uCurls, vAt * 2.05 + e.xyy).r, texture(uCurls, vAt * 2.05 + e.yxy).r, texture(uCurls, vAt * 2.05 + e.yyx).r) - curl;
  n = spin(vTurn, normalize(n - (cg - n * dot(cg, n)) * 1.5));
  vec2 l = vLight;
  float deep = mix(.40, 1., smoothstep(0., .85, uShell / max(high, .2) * .55 + curl * .5)) * mix(.52, 1., smoothstep(.05, .75, lump.a));
  vec3 base = mix(vColor.rgb * vec3(.93, .82, .66), vColor.rgb, deep);
  vec3 c = base * deep * (sunColor() * .80 * max((dot(n, SUN) + .30) / 1.30, 0.) * mix(.16, 1., l.x) + skyColor() * .55 * mix(.35, 1., l.y) * max((n.z + .25) / 1.25, 0.));
  c += base * deep * (vec3(.085, .074, .060) * mix(1., .25, uNight) + beam(vPos, n));
  c += base * sunColor() * pow(clamp(1. - dot(flat_, VIEW), 0., 1.), 2.5) * l.x * .20 * max(dot(flat_, SUN) + .4, 0.);
  color = vec4(develop(c), 1.) * there * edges(.035);
}`;

/* The two noise textures the wool is made of, worked out on the GPU once. */
const NOISE_VS = /* glsl */ `#version 300 es
void main() { gl_Position = vec4(vec2(gl_VertexID << 1 & 2, gl_VertexID & 2) * 2. - 1., 0., 1.); }`;
const NOISE_FS = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
uniform vec3 uSlice;   // which layer, the texture's size, cells across it
uniform bool uCurly;
out vec4 color;
uvec3 scramble(uvec3 v) {
  v = v * 1664525u + 1013904223u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  v ^= v >> 16u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  return v;
}
void main() {
  int cells = int(uSlice.z);
  vec3 at = vec3(gl_FragCoord.xy - .5, uSlice.x) / uSlice.y * uSlice.z, near = vec3(0.);
  ivec3 cell = ivec3(at), which = ivec3(0);
  float best = 9.;
  for (int k = 0; k < 27; k++) {
    ivec3 o = cell + ivec3(k % 3, k / 3 % 3, k / 9) - 1, c = (o + cells) % cells;
    vec3 d = vec3(o) + .1 + .8 * vec3(scramble(uvec3(c) + 11u)) / 4294967295. - at;
    if (dot(d, d) < best) { best = dot(d, d); near = d; which = c; }
  }
  if (!uCurly) {
    // round lumps: which way they slope, and how high
    float high = 1. - best * 1.55;
    color = high > 0. ? vec4(.5 + .72 * near, high) : vec4(.5, .5, .5, 0.);
    return;
  }
  // a spiral in every cell, each turned its own way
  vec3 r = vec3(scramble(uvec3(which) + 77u)) / 4294967295.;
  float a = r.x * 6.2832, z = 2. * r.y - 1., s = sqrt(1. - z * z);
  vec3 axis = vec3(s * cos(a), s * sin(a), z), u = normalize(abs(z) < .9 ? vec3(-axis.y, axis.x, 0.) : vec3(0., -axis.z, axis.y)), v = cross(axis, u);
  vec2 q = vec2(dot(near, u), dot(near, v));
  color = vec4((.18 + .82 * pow(.5 + .5 * cos(atan(q.y, q.x) - length(q) * 15.), .8)) * (1. - best * .75));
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
function upload(gl: WebGL2RenderingContext, shape: Shape, perCopy: number[] = [], max = 0) {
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
    return stride;
  };
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(shape.verts), gl.STATIC_DRAW);
  attributes(shape.layout, 0);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(shape.index), gl.STATIC_DRAW);
  const rows = gl.createBuffer();
  if (max) {
    gl.bindBuffer(gl.ARRAY_BUFFER, rows);
    const stride = attributes(perCopy, 1);
    gl.bufferData(gl.ARRAY_BUFFER, max * stride, gl.DYNAMIC_DRAW);
  }
  gl.bindVertexArray(null);
  return {
    fill(data: Float32Array) {
      gl.bindBuffer(gl.ARRAY_BUFFER, rows);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, data);
    },
    draw(copies = 1, count = shape.index.length) {
      gl.bindVertexArray(vao);
      gl.drawElementsInstanced(gl.TRIANGLES, count, gl.UNSIGNED_SHORT, 0, copies);
    },
  };
}

/** A cube of noise that repeats, one layer at a time. */
function noise(gl: WebGL2RenderingContext, shader: ReturnType<typeof program>, size: number, cells: number, curly: boolean) {
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_3D, texture);
  gl.texStorage3D(gl.TEXTURE_3D, Math.floor(Math.log2(size)) + 1, curly ? gl.R8 : gl.RGBA8, size, size, size);
  const buffer = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, buffer);
  gl.viewport(0, 0, size, size);
  gl.useProgram(shader.p);
  gl.uniform1i(shader.at("uCurly"), curly ? 1 : 0);
  for (let z = 0; z < size; z++) {
    gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, texture, 0, z);
    gl.uniform3f(shader.at("uSlice"), z, size, cells);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.deleteFramebuffer(buffer);
  gl.generateMipmap(gl.TEXTURE_3D);
  gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  return texture;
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

/** The bar cut into the page: one cross-section swept round its outline. */
function pageShape(): Shape & { near: number } {
  // [distance out from the wall, height, normal out, normal up]
  const cut: [number, number, number, number][] = [];
  const lip = 0.04;
  for (let i = 0; i <= 3; i++) cut.push([-ROUND + ((ROUND - 0.03) * i) / 3, FLOOR, 0, 1]);
  cut.push([-0.007, FLOOR, -0.7, 0.7], [-0.005, FLOOR + 0.02, -1, 0], [0.004, -lip, -1, 0]);
  for (let i = 1; i <= 8; i++) {
    const a = ((i / 8) * PI) / 2;
    cut.push([0.004 + lip * (1 - Math.cos(a)), -lip + (lip + 0.018) * Math.sin(a), -Math.cos(a), Math.sin(a)]);
  }
  for (let i = 1; i <= 10; i++) {
    const u = i / 10;
    const slope = ((-0.018 * 0.5 * PI) / 0.18) * Math.sin(PI * u);
    const l = Math.hypot(slope, 1);
    cut.push([0.004 + lip + 0.18 * u, 0.009 * (1 + Math.cos(PI * u)), -slope / l, 1 / l]);
  }
  const near = cut.length - 1;
  for (const x of [0.6, 1.4, 3, 6]) cut.push([x, 0, 0, 1]);

  const around = 180;
  const half = HALF - ROUND;
  const verts: number[] = [];
  for (const [out, z, nOut, nUp] of cut)
    for (let i = 0; i <= around; i++) {
      let s = (i / around) * (TAU + 4 * half);
      let cx = half;
      let nx = 0;
      let ny = 1;
      if (s < PI) [nx, ny] = [Math.sin(s), -Math.cos(s)];
      else if ((s -= PI) < 2 * half) cx = half - s;
      else if ((s -= 2 * half) < PI) [cx, nx, ny] = [-half, -Math.sin(s), Math.cos(s)];
      else [cx, ny] = [-half + s - PI, -1];
      verts.push(cx + nx * (ROUND + out), ny * (ROUND + out), z, nx * nOut, ny * nOut, nUp, out);
    }
  return { verts, layout: [3, 3, 1], index: gridIndex(around, cut.length - 1), near: near * around * 6 };
}

/** The six sides of a cube as grids: `make` turns each point into a vertex. */
function cubeShape(n: number, layout: number[], make: (i: number, j: number, side: (u: number, v: number) => Vec3) => number[]): Shape {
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
  sides.forEach((side, k) => {
    for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) verts.push(...make(i, j, side));
    index.push(...gridIndex(n, n, k * (n + 1) ** 2));
  });
  return { verts, layout, index };
}
const even = (u: number) => Math.tan((u * PI) / 4);
const woolShape = (n: number) => cubeShape(n, [3], (i, j, side) => normalize(side(even((i / n) * 2 - 1), even((j / n) * 2 - 1))));

/* Every solid shape has the same numbers per point: its place, its normal (for
   a box, the corner it belongs to) and a mark. */
const SOLID = [3, 3, 1];

/** A box with round edges, `steps` to a bevel. With a finer middle it can bend. */
const boxShape = (steps: number, middle: number) => {
  const n = steps * 2 + middle;
  // how far along the flat part, and how far round the bevel
  const along = (k: number): [number, number] =>
    k <= steps ? [-1, -even(1 - k / steps)] : k >= n - steps ? [1, even((k - n + steps) / steps)] : [((k - steps) / middle) * 2 - 1, 0];
  return cubeShape(n, SOLID, (i, j, side) => {
    const [[a, u], [b, v]] = [along(i), along(j)];
    return [...normalize(side(u, v)), ...side(a, b), 0];
  });
};

/** A ball. As a limb, the mark says which end each point goes with. */
function ballShape(around: number, along: number): Shape {
  const verts: number[] = [];
  for (let j = 0; j <= along; j++)
    for (let i = 0; i <= around; i++) {
      const t = (j / along) * PI;
      const a = (i / around) * TAU;
      const p = [Math.sin(t) * Math.cos(a), Math.sin(t) * Math.sin(a), Math.cos(t)];
      verts.push(...p, ...p, j < along / 2 ? 1 : j > along / 2 ? 0 : 0.5);
    }
  return { verts, layout: SOLID, index: gridIndex(around, along) };
}

/** [distance from the middle, height, how round the corner is], from the bottom outwards and up. */
type Profile = [number, number, number?][];
/** Something turned on a lathe. */
function turned(profile: Profile, around: number): Shape {
  const line: [number, number][] = [];
  profile.forEach(([x, y, round = 0], i) => {
    const [a, b] = [profile[i - 1], profile[i + 1]];
    if (!round || !a || !b) {
      line.push([x, y]);
      return;
    }
    const [ax, ay, bx, by] = [a[0] - x, a[1] - y, b[0] - x, b[1] - y];
    const [la, lb] = [Math.hypot(ax, ay), Math.hypot(bx, by)];
    const k = Math.min(round, la * 0.49, lb * 0.49);
    for (let j = 0; j <= 3; j++) {
      const [p, q] = [((1 - j / 3) ** 2 * k) / la, ((j / 3) ** 2 * k) / lb];
      line.push([x + ax * p + bx * q, y + ay * p + by * q]);
    }
  });
  const verts: number[] = [];
  line.forEach(([r, z], j) => {
    let [out, up] = [0, 0];
    for (const [a, b] of [[line[j - 1], line[j]], [line[j], line[j + 1]]] as const) {
      if (!a || !b) continue;
      const long = Math.hypot(b[0] - a[0], b[1] - a[1]);
      out += (b[1] - a[1]) * long;
      up -= (b[0] - a[0]) * long;
    }
    const l = Math.hypot(out, up) || 1;
    for (let i = 0; i <= around; i++) {
      const [c, s] = [Math.cos((i / around) * TAU), Math.sin((i / around) * TAU)];
      verts.push(r * c, r * s, z, (out / l) * c, (out / l) * s, up / l, 0);
    }
  });
  return { verts, layout: SOLID, index: gridIndex(around, line.length - 1) };
}

/** The outline of a piece of track, the same as in the shader: below 0 is wood. */
function outline(x: number, y: number) {
  const half = PIECE.long / 2;
  const [a, b] = [Math.abs(x) - half + 0.012, Math.abs(y) - PIECE.wide + 0.02];
  const box = Math.hypot(Math.max(a, 0), Math.max(b, 0)) + Math.min(Math.max(a, b), 0) - 0.016;
  const knob = (at: number, more: number) => Math.min(Math.hypot(x - at, y) - 0.04 - more, Math.max(Math.abs(y) - 0.018 - more, Math.abs(x - at + 0.03) - 0.03));
  return Math.max(Math.min(box, knob(half + 0.036, 0)), -knob(-half + 0.036, 0.005));
}
/** A piece of track: two grooves for the wheels, a knob at one end and its socket at the other. */
function trackShape(): Shape {
  const verts: number[] = [];
  const index: number[] = [];
  const [inner, outer, deep, e] = [0.135, 0.205, 0.036, 0.01];
  const { long, wide, thick } = PIECE;

  // the top: strips along it, following its cross-section. The shader cuts the ends to shape
  const section: [number, number, number, number][] = [];
  const bend = (y: number, z: number, r: number, from: number, to: number, side = 1) => {
    for (let i = 0; i <= 3; i++) {
      const a = mix(from, to, i / 3);
      section.push([y + r * Math.cos(a), z + r * Math.sin(a), side * Math.cos(a), side * Math.sin(a)]);
    }
  };
  bend(wide - e, thick - e, e, 0, PI / 2);
  bend(outer + e, thick - e, e, PI / 2, PI);
  bend(outer - 0.008, thick - deep + 0.008, 0.008, 0, -PI / 2, -1);
  bend(inner + 0.008, thick - deep + 0.008, 0.008, -PI / 2, -PI, -1);
  bend(inner - e, thick - e, e, 0, PI / 2);
  const across = [...section, ...section.map(([y, z, ny, nz]): [number, number, number, number] => [-y, z, -ny, nz]).reverse()];
  for (const [y, z, ny, nz] of across) for (const x of [-long / 2 - 0.005, long / 2 + 0.085]) verts.push(x, y, z, 0, ny, nz, 0);
  index.push(...gridIndex(1, across.length - 1));

  // the side: a walk round the outline
  const slope = (x: number, y: number) => {
    const h = 1e-4;
    const [a, b] = [outline(x + h, y) - outline(x - h, y), outline(x, y + h) - outline(x, y - h)];
    const l = Math.hypot(a, b) || 1;
    return [a / l, b / l] as const;
  };
  const start = verts.length / 7;
  let [x, y] = [0, -wide + 0.004];
  let points = 0;
  let first: [number, number] | undefined;
  for (let going = true; going && points < 999; points++) {
    if (points > 20 && first && Math.hypot(x - first[0], y - first[1]) < 0.0057) {
      [x, y] = first;
      going = false;
    } else
      for (let k = 0; k < 4; k++) {
        const d = outline(x, y);
        const [nx, ny] = slope(x, y);
        x -= nx * d;
        y -= ny * d;
      }
    first ??= [x, y];
    const [nx, ny] = slope(x, y);
    const groove = Math.abs(y) > inner && Math.abs(y) < outer;
    verts.push(x, y, 0, nx, ny, 0, 1, x, y, thick - 0.004 - (groove ? deep : 0), nx, ny, 0, 1);
    x -= ny * 0.006;
    y += nx * 0.006;
  }
  index.push(...gridIndex(1, points - 1, start));
  return { verts, layout: SOLID, index };
}

/** A tunnel: an arch cut from one plank. */
function archShape(): Shape {
  const [deep, straight, inner, outer, e] = [0.23, 0.6, 0.4, 0.57, 0.022];
  // up one side, over and down: [out, up, its direction]
  const path: ((r: number) => [number, number, number, number])[] = [];
  for (let i = 0; i <= 3; i++) path.push((r) => [r, (i / 3) * straight, 1, 0]);
  for (let i = 1; i < 28; i++) {
    const [c, s] = [Math.cos((i / 28) * PI), Math.sin((i / 28) * PI)];
    path.push((r) => [r * c, straight + r * s, c, s]);
  }
  for (let i = 3; i >= 0; i--) path.push((r) => [-r, (i / 3) * straight, -1, 0]);
  const ring: [number, number, number, number][] = [];
  const corner = (x: number, r: number, from: number) => {
    for (let i = 0; i <= 3; i++) {
      const a = from - ((i / 3) * PI) / 2;
      ring.push([x + e * Math.cos(a), r + e * Math.sin(a), Math.cos(a), Math.sin(a)]);
    }
  };
  corner(deep - e, outer - e, PI / 2);
  corner(deep - e, inner + e, 0);
  corner(-deep + e, inner + e, -PI / 2);
  corner(-deep + e, outer - e, -PI);
  ring.push(ring[0]!);
  const verts: number[] = [];
  for (const at of path)
    for (const [x, r, nx, nr] of ring) {
      const [y, z, dy, dz] = at(r);
      verts.push(x, y, z, nx, nr * dy, nr * dz, 0);
    }
  return { verts, layout: SOLID, index: gridIndex(ring.length - 1, path.length - 1) };
}

/** Something a hat is stretched over, in heads: a ball, or a box with a turn. */
type Lump = { at: Vec3; r: number } | { at: Vec3; half: Vec3; turn: Quat };
interface Knitting {
  middle: Vec3;
  /** Where the brim goes, how tall and how thick it is. */
  brim: { at: number; tall: number; thick: number };
  /** How far the wool stands off what's under it. */
  loose: number;
}
const SPREAD = Array.from({ length: 800 }, (_, i): Vec3 => {
  const z = 1 - (2 * (i + 0.5)) / 800;
  const r = Math.sqrt(1 - z * z);
  return [r * Math.cos(i * 2.399963), r * Math.sin(i * 2.399963), z];
});
/** A hat: wool pulled tight over some lumps, down to a turned-up brim. */
function hatShape(lumps: Lump[], { middle, brim, loose }: Knitting): Shape {
  // how far the lumps reach in every direction. The wool is the tightest skin that holds all of that
  const reach = SPREAD.map((n) =>
    loose + Math.max(...lumps.map((l) => {
      const far = dot(sub(l.at, middle), n);
      if ("r" in l) return far + l.r;
      const axes: Vec3[] = [[l.half[0], 0, 0], [0, l.half[1], 0], [0, 0, l.half[2]]];
      return axes.reduce((sum, axis) => sum + Math.abs(dot(rotate(l.turn, axis), n)), far);
    })),
  );
  const skin = (d: Vec3) => {
    let r = 99;
    SPREAD.forEach((n, i) => {
      const k = dot(n, d);
      if (k > 0.12) r = Math.min(r, reach[i]! / k);
    });
    return add(middle, scale(d, r));
  };
  const [around, rows, round] = [84, 26, 12];
  const columns = Array.from({ length: around }, (_, i) => {
    const a = (i / around) * TAU;
    const at = (w: number) => skin([Math.sin(w) * Math.cos(a), Math.sin(w) * Math.sin(a), Math.cos(w)]);
    let [low, high] = [0.3, 2.6];
    for (let k = 0; k < 10; k++) {
      const half = (low + high) / 2;
      if (at(half)[2] > brim.at) low = half;
      else high = half;
    }
    const points = Array.from({ length: rows + 1 }, (_, j) => at(low * Math.max(j / rows, 0.004)));
    // how much wool there is from here to the brim
    const wool = points.map(() => 0);
    for (let j = rows - 1; j >= 0; j--) wool[j] = wool[j + 1]! + length(sub(points[j + 1]!, points[j]!));
    return { points, wool };
  });
  const verts: number[] = [];
  for (let j = 0; j <= rows; j++)
    for (let i = 0; i <= around; i++) {
      const at = (k: number, row: number) => columns[(k + around) % around]!.points[clamp(row, 0, rows)]!;
      const p = at(i, j);
      const n = j < 2 ? ([0, 0, 1] as Vec3) : normalize(cross(sub(at(i, j + 1), at(i, j - 1)), sub(at(i + 1, j), at(i - 1, j))));
      verts.push(...p, ...n, i / around, columns[i % around]!.wool[j]!, Math.hypot(p[0] - middle[0], p[1] - middle[1]) * TAU, 0);
    }
  const index = gridIndex(around, rows);
  // the brim: a flat tube that follows the edge
  const start = verts.length / 10;
  for (let i = 0; i <= around; i++) {
    const p = sub(columns[i % around]!.points[rows]!, middle);
    const r = Math.hypot(p[0], p[1]);
    const [ex, ey] = [p[0] / r, p[1] / r];
    for (let j = 0; j <= round; j++) {
      const [c, s] = [Math.cos((j / round) * TAU), Math.sin((j / round) * TAU)];
      const out = r + brim.thick * (0.35 + Math.sign(c) * Math.abs(c) ** 0.8);
      const up = brim.at + brim.tall * (0.55 + 0.95 * Math.sign(s) * Math.abs(s) ** 0.75);
      const n = normalize([(ex * c) / brim.thick, (ey * c) / brim.thick, s / brim.tall]);
      verts.push(middle[0] + ex * out, middle[1] + ey * out, up, ...n, i / around, s * brim.tall, r * TAU, 1);
    }
  }
  index.push(...gridIndex(round, around, start));
  return { verts, layout: [3, 3, 4], index };
}

/** The shapes, how many of each there can be, and how the shader stretches them. */
const enum Stretch { Box, Whole, Limb }
const lathe = (profile: Profile, max: number, around = 26) => ({ make: () => turned(profile, around), stretch: Stretch.Whole, max });
const SHAPES = {
  box: { make: () => boxShape(3, 1), stretch: Stretch.Box, max: 60 },
  roof: { make: () => boxShape(2, 10), stretch: Stretch.Box, max: 1 },
  ball: { make: () => ballShape(20, 12), stretch: Stretch.Whole, max: 90 },
  limb: { make: () => ballShape(14, 10), stretch: Stretch.Limb, max: 40 },
  track: { make: trackShape, stretch: Stretch.Whole, max: 32 },
  arch: { make: archShape, stretch: Stretch.Whole, max: 2 },
  peg: lathe([[0, 0], [1, 0, 0.12], [1, 1, 0.2], [0, 1]], 20, 18),
  wheel: lathe([[0, -0.5], [1, -0.5, 0.1], [1, 0.5, 0.12], [0.8, 0.5, 0.05], [0.74, 0.28, 0.05], [0.34, 0.28, 0.05], [0.28, 0.62, 0.08], [0, 0.62]], 14),
  boiler: lathe([[0, 0], [0.165, 0, 0.01], [0.165, 0.52, 0.012], [0, 0.52]], 1, 40),
  band: lathe([[0.16, -0.011], [0.1735, -0.011, 0.006], [0.1735, 0.011, 0.006], [0.16, 0.011]], 3, 40),
  nose: lathe([[0, 0], [0.176, 0, 0.012], [0.176, 0.135, 0.03], [0.135, 0.15, 0.008], [0.128, 0.163, 0.008], [0.045, 0.172, 0.01], [0.038, 0.19, 0.012], [0, 0.19]], 1, 40),
  chimney: lathe([[0.066, -0.03], [0.06, 0, 0.02], [0.05, 0.03, 0.03], [0.056, 0.2, 0.03], [0.088, 0.235, 0.015], [0.088, 0.275, 0.014], [0.06, 0.275, 0.008], [0.056, 0.14], [0, 0.14]], 1, 32),
  dome: lathe([[0.08, -0.03], [0.074, 0, 0.02], [0.064, 0.02, 0.02], [0.064, 0.075, 0.05], [0.03, 0.125, 0.03], [0.014, 0.135, 0.008], [0.014, 0.155, 0.012], [0, 0.158]], 1, 32),
  buffer: lathe([[0, -0.04], [0.026, -0.04], [0.026, 0.018, 0.008], [0.052, 0.024, 0.006], [0.052, 0.044, 0.012], [0, 0.052]], 2, 20),
  lamp: lathe([[0, -0.05], [0.04, -0.05, 0.008], [0.046, 0, 0.01], [0.062, 0.012, 0.008], [0.062, 0.04, 0.008], [0.05, 0.04, 0.004], [0.046, 0.028], [0, 0.04]], 1),
  cap: lathe([[0.078, -0.006], [0.082, 0, 0.004], [0.082, 0.034, 0.01], [0.104, 0.052, 0.018], [0.106, 0.082, 0.026], [0.06, 0.104, 0.03], [0, 0.108]], 1, 36),
  pot: lathe([[0, 0], [0.075, 0, 0.012], [0.105, 0.15, 0.004], [0.12, 0.15, 0.008], [0.124, 0.196, 0.01], [0.108, 0.196, 0.006], [0.104, 0.168], [0, 0.168]], 1, 32),
  seeds: lathe([[0, -0.02], [0.09, -0.02, 0.02], [0.092, 0.008, 0.02], [0.06, 0.03, 0.03], [0, 0.03]], 1, 32),
  torso: lathe([[0, -0.03], [0.12, -0.03, 0.05], [0.172, 0.01, 0.06], [0.172, 0.1, 0.1], [0.148, 0.24, 0.12], [0.112, 0.345, 0.06], [0.052, 0.385, 0.03], [0.046, 0.43], [0, 0.43]], 2, 36),
} satisfies Record<string, { make: () => Shape; stretch: Stretch; max: number }>;
type ShapeName = keyof typeof SHAPES;

const inHeads = 1 / HEAD / 0.9;
const HATS = {
  hers: () => hatShape([{ at: [0, 0, 0.12], r: 0.97 }, { at: [-0.08, 0, 0.6], r: 0.82 }], { middle: [0, 0, 0.45], brim: { at: 0.24, tall: 0.19, thick: 0.05 }, loose: 0.055 }),
  /** His is far too big, and there's something flat in it. */
  his: () =>
    hatShape(
      [
        { at: [0, 0, 0.1], r: 1.02 },
        { at: [-0.1, 0, 0.7], r: 0.84 },
        {
          at: [-0.12, 0.02, 1.3],
          half: [(PIECE.long / 2) * inHeads * 0.6, PIECE.wide * inHeads * 0.62, PIECE.thick * inHeads * 0.3],
          turn: qmul(turnX(0.2), qmul(turnY(-0.06), turnZ(0.62))),
        },
      ],
      { middle: [-0.04, 0, 0.62], brim: { at: 0.2, tall: 0.23, thick: 0.1 }, loose: 0.075 },
    ),
  /** The same hat with nothing in it. */
  empty: () =>
    hatShape([{ at: [0, 0, 0.1], r: 1.02 }, { at: [-0.1, 0, 0.72], r: 0.86 }, { at: [-0.2, 0.1, 1.02], r: 0.62 }], {
      middle: [-0.04, 0, 0.55], brim: { at: 0.2, tall: 0.23, thick: 0.1 }, loose: 0.075,
    }),
};
type HatName = keyof typeof HATS;
/** Stitches round each one, rows up it, how thick the wool is. */
const STITCHES: Record<HatName, Vec3> = { hers: [30, 7.2, 0.05], his: [30, 6.4, 0.056], empty: [30, 6.4, 0.056] };

/* -------------------------------------------------------------------------- */
/*  Paint                                                                     */
/* -------------------------------------------------------------------------- */

const RED: Vec3 = [0.6, 0.04, 0.026];
const COAL: Vec3 = [0.03, 0.031, 0.036];
const GOLD: Vec3 = [0.86, 0.56, 0.2];
const GREEN: Vec3 = [0.04, 0.205, 0.125];
const OCHRE: Vec3 = [0.76, 0.41, 0.06];
const BEECH: Vec3 = [0.72, 0.475, 0.275];
const PALE: Vec3 = [0.8, 0.58, 0.37];
const CREAM: Vec3 = [0.86, 0.8, 0.68];
const YELLOW: Vec3 = [0.86, 0.5, 0.035];
const BLUE: Vec3 = [0.05, 0.165, 0.44];
const RUST: Vec3 = [0.56, 0.13, 0.045];
const NAVY: Vec3 = [0.04, 0.065, 0.13];
const TEAL: Vec3 = [0.045, 0.215, 0.235];
const LEAF: Vec3 = [0.07, 0.21, 0.05];
const PETALS: Vec3 = [0.9, 0.5, 0.02];
const SKY: Vec3 = [0.12, 0.26, 0.48];
const WOOL: Vec3 = [0.88, 0.835, 0.755];
const SHEEPSKIN: Vec3 = [0.022, 0.019, 0.019];
const NONE = [0, 0, 0, 0];

/** What a child is made of. */
interface Child {
  size: number;
  hat: HatName;
  tip: number;
  body: number;
  top: Vec3;
  legs: Vec3;
  shoes: Vec3;
  hair: Vec3;
  wool: Vec3;
  seed: number;
}
const SHE: Child = { size: HER, hat: "hers", tip: -0.26, body: OVERALLS, top: CREAM, legs: TEAL, shoes: [0.48, 0.04, 0.028], hair: [0.215, 0.06, 0.02], wool: YELLOW, seed: 0.3 };
const HE: Child = { size: HIM, hat: "his", tip: -0.15, body: JUMPER, top: RUST, legs: NAVY, shoes: [0.085, 0.036, 0.018], hair: [0.05, 0.024, 0.013], wool: BLUE, seed: 0.6 };

/** The turn that carries up onto d. */
const upTo = (d: Vec3): Quat => {
  const [x, y, z] = normalize(d);
  if (z < -0.9999) return [1, 0, 0, 0];
  const l = Math.hypot(y, x, 1 + z);
  return [-y / l, x / l, 0, (1 + z) / l];
};
/** An elbow or a knee: two bones from a towards b, bent towards `hint`. Where the joint is, and where the end gets to. */
function bend(a: Vec3, b: Vec3, upper: number, lower: number, hint: Vec3): [Vec3, Vec3] {
  const far = sub(b, a);
  const reach = Math.min(length(far), (upper + lower) * 0.999);
  const u = normalize(far);
  const along = (upper * upper - lower * lower + reach * reach) / (2 * reach);
  const out = normalize(sub(hint, scale(u, dot(hint, u))));
  return [add(a, add(scale(u, along), scale(out, Math.sqrt(Math.max(0, upper * upper - along * along))))), add(a, scale(u, reach))];
}

/** Something loose, dragged along behind something else. */
function loose(hertz: number, damping: number, much: number, most: number) {
  const w = TAU * hertz;
  let at: number | null = null;
  let v = 0;
  let out = 0;
  return {
    /** How far it trails behind `to`. */
    pull(to: number, dt: number) {
      at ??= to;
      v += (-2 * damping * w * v - w * w * (at - to)) * dt;
      at += v * dt;
      return (out = clamp((at - to) * much, -most, most));
    },
    /** Whatever it hangs from has jumped somewhere else. */
    drop() {
      [at, v] = [null, 0];
    },
    get out() {
      return out;
    },
  };
}

interface Puff {
  age: number;
  /** Steam from the whistle, rather than smoke. */
  steam: boolean;
  x: number;
  size: number;
  seed: number;
}

/* -------------------------------------------------------------------------- */
/*  The loader                                                                */
/* -------------------------------------------------------------------------- */

/** He starts out this far to the left. */
const FAR = -3.9;
/** In the ending: a shrug and the whistle, and the moment he leaves the ground. */
const SHRUG = 5.1;
const DIVES = 6.22;
/** Getting ready to throw starts here, in flights. */
const WIND_UP = -0.35;

const compile = (gl: WebGL2RenderingContext) => ({
  pageShader: program(gl, PAGE_VS, PAGE_FS),
  solidShader: program(gl, SOLID_VS, SOLID_FS),
  knitShader: program(gl, KNIT_VS, KNIT_FS),
  woolShader: program(gl, WOOL_VS, WOOL_FS),
  noiseShader: program(gl, NOISE_VS, NOISE_FS),
});

/**
 * Draws the loader inside `element`. Returns null where WebGL2 isn't available.
 * It's made when it's about to be seen, and its shaders compile in the
 * background, so it never holds up the page it's on.
 */
export function createTrain(element: HTMLElement, options: TrainOptions = {}): Train | null {
  const canvas = document.createElement("canvas");
  canvas.setAttribute("aria-hidden", "true");
  const gl = canvas.getContext("webgl2", { alpha: true, antialias: true, premultipliedAlpha: true, powerPreference: "high-performance" });
  if (!gl) return null;

  let train: Train | null = null;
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
        train = build(element, canvas, gl, shaders, { ...options, dark });
        train.set(value);
      };
      start();
    },
    { rootMargin: "100%" },
  );
  near.observe(element);

  return {
    set(to) {
      value = to;
      train?.set(to);
    },
    setDark(to) {
      dark = to;
      train?.setDark(to);
    },
    destroy() {
      near.disconnect();
      clearTimeout(later);
      train?.destroy();
      canvas.remove();
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    },
  };
}

function build(element: HTMLElement, canvas: HTMLCanvasElement, gl: WebGL2RenderingContext, shaders: ReturnType<typeof compile>, options: TrainOptions): Train {
  const { still = false, onFull, onDone } = options;
  const { pageShader, solidShader, knitShader, woolShader, noiseShader } = shaders;
  const percent = (x: number) => `${(x * 100).toFixed(3)}%`;
  const [boxW, boxH] = [BOX.right - BOX.left, BOX.top - BOX.bottom];
  canvas.style.cssText = `position:absolute;pointer-events:none;max-width:none;left:${percent((VIEW.left - BOX.left) / boxW)};top:${percent((BOX.top - VIEW.top) / boxH)};width:${percent((VIEW.right - VIEW.left) / boxW)};height:${percent((VIEW.top - VIEW.bottom) / boxH)};opacity:${still ? 1 : 0};transition:opacity .3s`;

  // ---- what it's made of
  const pageData = pageShape();
  const page = upload(gl, pageData);
  const ROW = 20;
  const solids = (Object.keys(SHAPES) as ShapeName[]).map((name) => {
    const { make, stretch, max } = SHAPES[name];
    return { name, stretch, max, mesh: upload(gl, make(), [4, 4, 4, 4, 4], max), rows: new Float32Array(max * ROW), count: 0 };
  });
  const solid = Object.fromEntries(solids.map((s) => [s.name, s])) as Record<ShapeName, (typeof solids)[number]>;
  const hats = { hers: upload(gl, HATS.hers()), his: upload(gl, HATS.his()), empty: upload(gl, HATS.empty()) };
  const MAX_WOOL = 48;
  const wool = upload(gl, woolShape(9), [4, 4, 4, 4, 4], MAX_WOOL);
  const woolRows = new Float32Array(MAX_WOOL * ROW);

  gl.disable(gl.DEPTH_TEST);
  gl.bindVertexArray(gl.createVertexArray());
  gl.activeTexture(gl.TEXTURE1);
  const lumps = noise(gl, noiseShader, 64, 5, false);
  gl.activeTexture(gl.TEXTURE2);
  const curls = noise(gl, noiseShader, 128, 9, true);

  // every light's shadow map is a tile of one texture
  const [tileW, tileH] = element.clientWidth < 520 ? [640, 384] : [768, 456];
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
  const plainly = gl.createSampler()!;
  gl.samplerParameteri(plainly, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.samplerParameteri(plainly, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.bindSampler(3, plainly);
  gl.drawBuffers([gl.NONE]);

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
    const shape = (VIEW.top - VIEW.bottom) / (VIEW.right - VIEW.left);
    // big enough to look sharp, small enough for a laptop
    const most = Math.sqrt(3.2e6 / shape);
    const width = Math.max(1, Math.round(Math.min(most, ((element.clientWidth * (VIEW.right - VIEW.left)) / boxW) * sharpness)));
    const height = Math.max(1, Math.round(width * shape));
    if (canvas.width === width && canvas.height === height) return;
    canvas.width = width;
    canvas.height = height;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, small);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, quarter(width), quarter(height), 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  }

  // ---- what's going on
  let value = 0;
  let clock = 0;
  let night = options.dark ? 1 : 0;
  let wantNight = night;
  /** How many pieces are down, 3.5 being halfway through the fourth. */
  let laid = -1;
  /** The ending has its own clock, or null while there's track to lay. */
  let ending: number | null = null;
  /** The old track on its way out while the new one starts, by the ending's clock. */
  let clearing = CLEARED;
  /** Every piece's flight: below 0 it's on his head, from 1 on she has it. */
  const air = new Float32Array(PIECES).fill(WIND_UP);
  /** How long they've been waiting for you, at each of the two places that happens. */
  let idle = 0;
  let waiting = 0;
  let waits = 0;
  let resting = 0;
  let saidFull = false;
  let saidDone = false;

  const he = { x: FAR, v: 0, run: 0, walk: 0, blink: 0, next: 1.4 };
  const she = { blink: 0, next: 2.2 };
  const train = { x: trainAt(-1), v: 0, off: 0, puffed: 0, sincePuff: 0, chew: 0, blink: 0, next: 3 };
  const flower = loose(2.1, 0.13, 4, 0.3);
  const stalk = loose(3.4, 0.14, 1.4, 0.12);
  const wobble = loose(1.15, 0.14, 1.6, 0.8);
  const braids = loose(2, 0.16, 3.2, 0.8);
  const bounce = loose(2.6, 0.2, 2.6, 0.9);
  const jolt = loose(4.2, 0.18, 0.55, 0.06);
  const springs = [flower, stalk, wobble, braids, bounce, jolt];
  let puffs: Puff[] = [];

  /** Everyone's pose right now, and the one they're coming from after a jump in time. */
  let her: Pose | null = null;
  let him: Pose = hisWork({ laid, clock, x: FAR, run: 1, walk: 1, dip: 0, toss: 0, empty: 0 });
  let driver: Driver = driving(null);
  let before: { her: Pose | null; him: Pose } | null = null;
  let settled = 1;

  const wagonAt = (k: 0 | 1) => ride(train.x - WAGONS[k], AXLES.wagon, ending ?? 0);
  /** How many pieces your progress is good for. The first is on the house, and the last one goes in at 94. */
  const allowed = () => clamp(Math.floor((value + 5) / 9), 0, LAST);

  function jump(to: number) {
    before = { her, him };
    settled = 0;
    ending = to;
    waiting = 0;
  }

  /** Lay track as fast as it's paid for, or take it up again. */
  function work(dt: number) {
    const n = allowed();
    const i = Math.floor(laid) + 1;
    const ready = n + READY;
    // far behind means hurry up
    const takes = mix(0.52, 0.24, clamp((n - laid - 1) / 5));
    if (laid > ready && n < LAST) {
      laid = Math.max(ready, laid - dt * 6);
      idle = 0;
    } else if (i === 0) laid = Math.min(0, laid + dt * 2);
    else if (laid < LAST) {
      // she can't go on until she has the piece
      const stop = air[i]! < 1 ? i - 1 + READY : LAST;
      const next = Math.min(stop, laid + dt / takes);
      idle = next - laid < 1e-6 ? idle + dt : 0;
      laid = Math.max(laid, next);
    }
    if (laid >= LAST && n === LAST) {
      ending = HOP;
      train.off = train.x - trainThen(HOP);
      waits = 0;
      return;
    }

    // his side of it: throw the next one so that it lands in her hand on time
    const there = he.x > hisSpot(laid) - 0.5;
    for (let k = 1; k <= LAST; k++) {
      const a = air[k]!;
      if (k > n) {
        // thrown back
        if (a > 0 && laid <= k - 1 + READY) air[k] = Math.max(0, a - dt / 0.24);
        else if (a <= 0) air[k] = Math.max(WIND_UP, a - dt * 3);
        continue;
      }
      if (a >= 1) continue;
      const flight = mix(0.36, 0.26, clamp((n - k) / 5));
      const until = Math.max(0, k - 1 + READY - laid) * takes;
      if (a <= WIND_UP && !(there && until < flight * (1 - WIND_UP) && (k === 1 || air[k - 1]! > 0.25))) break;
      air[k] = Math.min(1, a + dt * clamp((1 - a) / Math.max(until, 1e-3), 0.8 / flight, 1.5 / flight));
    }
  }

  /** The hop out, the wait for the last of your progress, the dive, and the getaway. */
  function perform(dt: number) {
    let t = ending!;
    const full = value >= 100;
    if (t >= DIVES) {
      // too late to take it back: with less than 100 again they finish up quickly and make off with the track
      const stay = full && t <= REST;
      t += dt * (stay ? 1.12 : t < REST ? 2.6 : 1.15);
      if (stay) t = Math.min(REST, t);
      ending = t;
      if (stay && t >= LANDS && !saidFull) {
        saidFull = true;
        onFull?.();
      }
      if (stay && t >= SEEN && !saidDone) {
        saidDone = true;
        onDone?.();
      }
      resting = t === REST ? resting + dt : 0;
      if (t >= GONE) enter(t);
    } else if (allowed() < LAST) {
      // back into the groove
      if (t > WAIT) jump(WAIT);
      else {
        ending = Math.max(HOP, t - dt * 1.3);
        if (ending === HOP) {
          ending = null;
          laid = LAST;
        }
      }
    } else if (t < WAIT) ending = Math.min(WAIT, t + dt);
    else if (full) {
      if (t < SHRUG) jump(SHRUG);
      else ending = t + dt * (t < WAITED ? 1 : 1.12);
    } else if (t > WAITED) jump(WAIT + 0.02);
    else if (t < WAITED) ending = Math.min(WAITED, t + dt);
    else if ((waiting += dt) > (waits ? 3.2 : 1.6)) {
      waits++;
      jump(WAIT + 0.02);
    }
  }

  /** Here they come again. */
  function enter(since: number) {
    ending = null;
    clearing = since;
    laid = -1;
    air.fill(WIND_UP);
    Object.assign(he, { x: FAR, v: 0, run: 1, walk: 1 });
    Object.assign(train, { x: trainAt(-1), v: 0, off: 0 });
    for (const s of springs) s.drop();
    before = null;
    settled = 1;
    idle = waiting = waits = resting = 0;
    saidFull = saidDone = false;
  }

  const blinking = (o: { blink: number; next: number }, dt: number) => {
    o.next -= dt;
    if (o.next < -0.09) o.next = 1.2 + Math.random() * 3.2;
    o.blink = 1 - smooth(Math.abs(o.next), 0.02, 0.085);
  };
  const eyes = (p: Pose, blink: number): Pose => (p.eyes || !blink ? p : { ...p, eyes: blink });

  function step(dt: number) {
    clock += dt;
    if (night !== wantNight) night = clamp(night + Math.sign(wantNight - night) * dt * 1.8);
    if (clearing < CLEARED) clearing = Math.min(CLEARED, clearing + dt * 1.15);
    if (ending === null) work(dt);
    else perform(dt);
    move(dt);
  }

  /** Everything that follows from where they are in the story. */
  function move(dt: number) {
    const t = ending;
    // him, on his feet
    const to = clamp((hisSpot(laid) - he.x) * 6, -3, 3);
    he.v += (to - he.v) * (1 - Math.exp(-dt * 14));
    he.x += he.v * dt;
    he.run += (smooth(he.v, 0.6, 1.8) - he.run) * (1 - Math.exp(-dt * 12));
    he.walk += (smooth(Math.abs(he.v), 0.02, 0.3) - he.walk) * (1 - Math.exp(-dt * 16));

    // the train, never further than there's track
    const x = train.x;
    if (t === null) {
      const w = 9;
      train.v += (w * w * (trainAt(laid) - train.x) - 2 * w * train.v) * dt;
      train.x += train.v * dt;
      const end = laid < 0 ? trainAt(-1) + (laid + 1) * 0.5 : trackEnds(laid);
      if (train.x > end) [train.x, train.v] = [end, Math.min(train.v, 0)];
    } else {
      train.off *= Math.exp(-dt * 7);
      train.x = trainThen(t) + train.off;
      train.v = dt ? (train.x - x) / dt : 0;
    }

    blinking(she, dt);
    blinking(he, dt);
    blinking(train, dt);

    // poses
    let [dip, toss] = [0, 0];
    for (let i = 1; i <= LAST; i++) {
      const a = air[i]!;
      dip = Math.max(dip, smooth(a, WIND_UP, -0.14) * (1 - smooth(a, -0.14, 0)));
      toss = Math.max(toss, smooth(a, -0.05, 0.08) * (1 - smooth(a, 0.08, 0.44)));
    }
    him = t === null ? hisWork({ laid, clock, x: he.x, run: he.run, walk: he.walk, dip, toss, empty: smooth(air[LAST]!, 0.4, 0.9) }) : hisEnding(t, train.x);
    her = t === null ? working(laid, clock, smooth(idle, 0.7, 1.1)) : herEnding(t, wagonAt(1), waiting);
    if (before) {
      settled = Math.min(1, settled + dt / 0.18);
      him = blend(before.him, him, smooth(settled));
      if (her && before.her) her = blend(before.her, her, smooth(settled));
      if (settled === 1) before = null;
    }
    driver = driving(t);

    // everything that hangs, stands or sits loosely
    flower.pull(train.x - WAGONS[0], dt);
    stalk.pull(wagonAt(0).up, dt);
    jolt.pull(ride(train.x, AXLES.engine, t ?? 0).up, dt);
    wobble.pull(he.x, dt);
    if (her) {
      braids.pull(her.hips[0] - 0.35 * Math.cos(her.turn - PI) * Math.sin(her.lean), dt);
      bounce.pull(her.hips[2], dt);
    }
    if (!(t !== null && t > CLACK && t < 9.15)) train.chew += dt * 8.5; // even the sheep stops chewing for that

    // smoke: a puff to a chuff, one now and then while it waits, and steam when it whistles
    const chimney = train.x + 0.44;
    train.puffed += Math.abs(train.x - x);
    train.sincePuff += dt;
    const out = chimney > -2 && chimney < 1.75;
    const faces = t !== null && t < DIVES; // no smoke in front of them while they work it out
    if (driver.pull > 0.5) {
      if (out && train.sincePuff > 0.055) puff(chimney - 0.3, true, 1);
    } else if (out && !faces && train.puffed > 0.17) puff(chimney, false, 1);
    else if (out && t === null && train.sincePuff > 1.3) puff(chimney, false, 0.55);
    for (const p of puffs) p.age += faces && !p.steam ? dt * 2.2 : dt;
    puffs = puffs.filter((p) => p.age < (p.steam ? 0.42 : 1.36));
  }
  function puff(x: number, steam: boolean, size: number) {
    train.puffed = train.sincePuff = 0;
    if (puffs.length < MAX_WOOL - 8) puffs.push({ age: 0, steam, x, size, seed: Math.random() });
  }

  // ---- drawing
  let woolCount = 0;
  let lamp: [number, number, number, number] = [0, 0, 0, 0];
  let worn: { name: HatName; turn: Quat; p: Vec3; size: number; color: Vec3 }[] = [];

  function put(name: ShapeName, turn: Quat, p: Vec3, size: Vec3, color: Vec3, is = PAINT, more = NONE, round = 0, seed = 0.3) {
    const s = solid[name];
    if (s.count < s.max) s.rows.set([...turn, ...p, round, ...size, seed, ...color, is, ...more], s.count++ * ROW);
  }
  function addWool(turn: Quat, p: Vec3, size: Vec3, color: Vec3, long: number, lumpy: number, fine: number, seed: number, boxy = 2) {
    if (woolCount < MAX_WOOL) woolRows.set([...turn, ...p, boxy, ...size, seed, ...scale(size, fine), long, ...color, lumpy], woolCount++ * ROW);
  }
  const addLimb = (a: Vec3, b: Vec3, ra: number, rb: number, color: Vec3, is = PAINT, seed = 0.2) => {
    const d = sub(b, a);
    put("limb", upTo(d), a, [length(d), rb, 0], color, is, NONE, ra, seed);
  };
  const addTrack = ({ p, q }: Placed, seed: number) => put("track", q, p, [1, 1, 1], BEECH, TRACK, NONE, 0, seed);

  /** Puts things in something's own directions, at its own size. */
  const kit = (at: Vec3, turn: Quat, size: number) => (name: ShapeName, p: Vec3, q: Quat, s: Vec3, color: Vec3, is = PAINT, more = NONE, round = 0, seed = 0.3) =>
    put(name, qmul(turn, q), inside(at, turn, scale(p, size)), scale(s, size), color, is, more, round * size, seed);
  const ONE: Vec3 = [1, 1, 1];
  const AHEAD = turnY(PI / 2);
  const BACK = turnY(-PI / 2);
  type Kit = ReturnType<typeof kit>;

  function addWheels(add_: Kit, places: number[], r: number, color: Vec3, x: number) {
    for (const p of places)
      for (const s of [1, -1])
        add_("wheel", [p, s * 0.17, r - 0.034], qmul(turnX((-s * PI) / 2), turnZ((s * x) / (r * 1.12) + p * 2)), [r, r, 0.058], COAL, WHEEL, [...color, 0], 0, p * 3 + s);
  }

  function addEngine(at: Vec3, turn: Quat, x: number) {
    const part = kit(at, turn, 1.12);
    const box = (p: Vec3, half: Vec3, color: Vec3, round = 0.012, is = PAINT) => part("box", p, STRAIGHT, half, color, is, NONE, round, p[0] * 1.7 + p[2]);
    addWheels(part, [-0.3, 0.02], 0.116, RED, x);
    addWheels(part, [0.335], 0.086, RED, x);
    box([0, 0, 0.115], [0.44, 0.1, 0.055], COAL);
    box([-0.025, 0, 0.195], [0.525, 0.215, 0.026], COAL, 0.014);
    for (const s of [1, -1]) {
      // the rod that joins the big wheels
      const a = -x / 0.13 + (s > 0 ? 1.57 : 0);
      const [cx, cz] = [0.036 * Math.cos(a), 0.082 + 0.036 * Math.sin(a)];
      box([-0.14 + cx, s * 0.212, cz], [0.185, 0.01, 0.016], GOLD, 0.008, BRASS);
      for (const p of [-0.3, 0.02]) part("peg", [p + cx, s * 0.2, cz], turnX((-s * PI) / 2), [0.022, 0.022, 0.032], GOLD, BRASS);
    }
    part("boiler", [-0.12, 0, 0.385], AHEAD, ONE, RED, PAINT, NONE, 0, 0.7);
    part("band", [0.02, 0, 0.385], AHEAD, ONE, GOLD, BRASS);
    part("band", [0.2, 0, 0.385], AHEAD, ONE, GOLD, BRASS);
    part("nose", [0.335, 0, 0.385], AHEAD, ONE, COAL);
    part("chimney", [0.395, 0, 0.548], STRAIGHT, ONE, COAL);
    part("band", [0.395, 0, 0.752], STRAIGHT, [0.375, 0.375, 0.95], GOLD, BRASS);
    part("dome", [0.115, 0, 0.54], STRAIGHT, ONE, GOLD, BRASS);
    part("peg", [0.115, 0, 0.69], STRAIGHT, [0.016, 0.016, 0.06], GOLD, BRASS);
    part("peg", [0.115, 0, 0.735], STRAIGHT, [0.024, 0.024, 0.016], GOLD, BRASS);
    part("lamp", [0.46, 0, 0.585], AHEAD, [0.9, 0.9, 0.9], GOLD, BRASS);
    part("peg", [0.492, 0, 0.585], AHEAD, [0.044, 0.044, 0.012], CREAM, LAMP);
    // the cab: a low wall, four posts and a curved roof
    box([-0.325, 0, 0.325], [0.215, 0.205, 0.115], RED, 0.016);
    for (const p of [-0.518, -0.132]) for (const s of [1, -1]) box([p, s * 0.182, 0.6], [0.022, 0.022, 0.19], RED, 0.01);
    box([-0.132, 0, 0.7], [0.014, 0.17, 0.05], RED, 0.008);
    part("roof", [-0.325, 0, 0.835], STRAIGHT, [0.275, 0.255, 0.02], NAVY, PAINT, [0, 0, 0, 1.15 / 1.12], 0.014);
    for (const s of [1, -1]) {
      box([-0.325, s * 0.206, 0.33], [0.15, 0.004, 0.062], GOLD, 0.003, BRASS);
      box([-0.325, s * 0.208, 0.33], [0.142, 0.005, 0.054], RED, 0.003);
    }
    box([0.515, 0, 0.185], [0.022, 0.225, 0.05], RED, 0.01);
    for (const s of [1, -1]) part("buffer", [0.537, s * 0.135, 0.19], AHEAD, ONE, GOLD, BRASS);
    part("peg", [-0.555, 0, 0.185], BACK, [0.034, 0.034, 0.045], COAL);
    lamp = [...inside(at, turn, [0.58, 0, 0.655]), smooth(night) * smooth(at[0], -2.6, -2.1) * (1 - smooth(at[0], 1.5, 1.85))];
  }

  function addWagon(at: Vec3, turn: Quat, color: Vec3, seed: number, x: number) {
    const part = kit(at, turn, 1.12);
    const box = (p: Vec3, half: Vec3, c: Vec3, round = 0.01, is = PAINT) => part("box", p, STRAIGHT, half, c, is, NONE, round, seed + p[0] + p[1]);
    addWheels(part, [-0.205, 0.205], 0.1, CREAM, x);
    box([0, 0, 0.15], [0.34, 0.115, 0.034], COAL);
    box([0, 0, 0.192], [0.35, 0.215, 0.02], BEECH, 0.01, WOOD);
    box([0, 0, 0.215], [0.31, 0.19, 0.006], BEECH, 0.004, WOOD);
    for (const s of [1, -1]) {
      box([0, s * 0.198, 0.3], [0.335, 0.017, 0.09], color, 0.012);
      box([s * 0.318, 0, 0.3], [0.017, 0.19, 0.09], color, 0.012);
      box([0, s * 0.198, 0.398], [0.346, 0.024, 0.012], BEECH, 0.008, WOOD);
      box([s * 0.318, 0, 0.398], [0.024, 0.215, 0.012], BEECH, 0.008, WOOD);
      part("peg", [s * 0.345, 0, 0.165], s > 0 ? AHEAD : BACK, [0.034, 0.034, 0.04], COAL);
    }
  }

  /** A sunflower in a pot, one petal short. */
  function addSunflower(at: Vec3, turn: Quat) {
    const lean = flower.out * 0.8 - 0.02;
    const tall = stalk.out;
    put("pot", turn, at, ONE, [0.56, 0.18, 0.08]);
    put("peg", turn, add(at, [0, 0, 0.15]), [0.103, 0.103, 0.022], [0.03, 0.016, 0.01], SKIN);
    const root = add(at, [0, 0, 0.17]);
    const middle = add(root, [lean * 0.25, -0.005, 0.19 + tall * 0.5]);
    const top = add(root, [lean, -0.02, 0.36 + tall]);
    addLimb(root, middle, 0.018, 0.017, LEAF);
    addLimb(middle, top, 0.017, 0.016, LEAF);
    put("ball", qmul(turnZ(-0.35), turnY(-0.5)), add(root, [0.075 + lean * 0.1, -0.02, 0.13]), [0.085, 0.045, 0.009], LEAF);
    put("ball", qmul(turnZ(PI + 0.45), turnY(-0.35)), add(root, [-0.075 + lean * 0.15, -0.02, 0.18]), [0.085, 0.045, 0.009], LEAF);
    const out = normalize([0.1 + lean * 2.2, -0.8, 0.62]);
    const face = upTo(out);
    const heart = add(top, scale(out, 0.03));
    for (let ring = 0; ring < 2; ring++)
      for (let i = 0; i < 15; i++) {
        if (!ring && i === 12) continue; // the driver ate it
        const odd = pick(i + ring * 31) - 0.5;
        const q = qmul(face, qmul(turnZ(((i + ring * 0.5) / 15) * TAU + 0.1 + odd * 0.08), turnY((ring ? 0.1 : -0.2) + odd * 0.16)));
        const long = 0.076 + odd * 0.01;
        put("ball", q, inside(heart, q, [0.082 + long * 0.72, 0, ring ? -0.012 : 0.004]), [long, 0.03, 0.0065], PETALS, PETAL, NONE, 0, 0.4);
      }
    put("seeds", face, heart, ONE, COAL, SEEDS);
  }

  /** The driver: more wool than the cab was built for, an elbow out of the window and a petal in its mouth. */
  function addDriver(at: Vec3, turn: Quat, x: number, d: Driver) {
    // it has to pull its head in for the tunnels
    const h = x - 0.32;
    const tunnel = 1 - smooth(h, -2.02, -1.78) * (1 - smooth(h, 1.8, 2.02));
    const bob = 0.007 * Math.sin(x * 24) + jolt.out;
    const on = (v: Vec3) => inside(at, turn, scale(v, 1.12));
    addWool(turn, on([-0.325, 0, 0.56 + bob * 0.5]), [0.232, 0.262, 0.19], WOOL, 0.036, 0.07, 1.7, 0.31, 2.6);
    addWool(turn, on([-0.285, -0.215 + 0.1 * tunnel, 0.6 + bob * 0.8]), [0.11, 0.11, 0.105], WOOL, 0.03, 0.04, 3, 0.6);

    const head = qmul(turn, qmul(turnZ(mix(d.turn, -0.25, tunnel)), qmul(turnY(d.nod), turnX(-0.08 + d.tilt + 0.03 * Math.sin(x * 12)))));
    const neck = on([-0.285, -0.33 + 0.17 * tunnel, 0.655 + bob]);
    const face = (v: Vec3) => inside(neck, head, scale(v, 1.3));
    addLimb(face([0.01, 0, 0.018]), face([0.118, 0, -0.038]), 0.086, 0.058, SHEEPSKIN, SKIN);
    const lids = mix(d.lids, -1, train.blink);
    for (const s of [1, -1]) {
      put("ball", qmul(head, qmul(turnZ(s * 0.3), turnX(-s * (0.3 + d.ears)))), face([-0.01, s * 0.112, 0.012]), [0.034, 0.074, 0.015], SHEEPSKIN, SKIN);
      put("ball", head, face([0.066, s * 0.054, 0.046]), [0.043, 0.043, 0.043], SHEEPSKIN, EYEBALL, [0.8, s * 0.1 + d.look[0], 0.02 + d.look[1], 0.8], 0, lids);
    }
    addWool(head, face([-0.03, 0, 0.062]), [0.082, 0.092, 0.045], WOOL, 0.026, 0.03, 3.2, 0.55);

    // its cap jumps when the engine does
    const capTurn = qmul(head, qmul(turnY(-0.22), turnX(0.16)));
    const capAt = face([-0.052, 0.004, 0.088 + 0.012 * d.pull + 1.2 * Math.max(0, jolt.out)]);
    const cap = (v: Vec3) => inside(capAt, capTurn, scale(v, 1.16));
    put("cap", capTurn, capAt, [1.22, 1.22, 1.25], [0.9, 0.88, 0.83], STRIPES, [...SKY, 0]);
    put("ball", qmul(capTurn, turnY(0.24)), cap([0.078, 0, 0.004]), [0.07, 0.086, 0.0085], SKY);
    put("ball", capTurn, cap([0.086, 0, 0.024]), [0.009, 0.016, 0.016], GOLD, BRASS);

    // one arm on the sill, the way drivers do. For the whistle it goes up to the cord
    const low = 0.715 - 0.06 * d.pull;
    const cord: Vec3 = [-0.17, -0.262, low];
    addLimb(on([-0.17, -0.25, 0.8]), on(cord), 0.005, 0.005, CREAM, SKIN);
    put("ball", turn, on(cord), [0.024, 0.024, 0.026], RED);
    const elbow = between(on([-0.405, -0.262, 0.448]), on([-0.15, -0.33, 0.48]), d.reach);
    const hoof = between(on([-0.3, -0.275, 0.44]), on([-0.17, -0.285, low - 0.012]), d.reach);
    addLimb(between(on([-0.395, -0.205, 0.5]), on([-0.215, -0.215, 0.47]), d.reach), elbow, 0.036, 0.034, SHEEPSKIN, SKIN);
    addLimb(elbow, hoof, 0.034, 0.031, SHEEPSKIN, SKIN);
    const [s, c] = [Math.sin(train.chew), Math.cos(train.chew)];
    put("ball", qmul(head, qmul(turnZ(-0.55 + 0.3 * s), turnY(0.42 + 0.34 * c))), face([0.2, -0.03 + 0.006 * s, -0.075 + 0.007 * c]), [0.072, 0.028, 0.007], PETALS, PETAL, NONE, 0, 0.4);
  }

  /** A wooden child in a pose. */
  function addChild(o: Pose, who: Child, braided: boolean) {
    const s = who.size;
    const facing = turnZ(o.turn);
    const body = qmul(facing, qmul(turnX(o.roll), turnY(o.lean)));
    const on = (v: Vec3) => inside(o.hips, body, scale(v, s));
    const ahead = rotate(facing, [1, 0, 0]);
    put("torso", body, o.hips, [s * o.flat, s * (1 + 0.28 * (1 - o.flat)), s], who.top, who.body, [...who.legs, 0], 0, 0.4);
    ([0, 1] as const).forEach((i) => {
      const side = i ? -1 : 1;
      // an arm, that gets a little longer if it has to
      const shoulder = on([-0.005, side * 0.118, 0.318]);
      const longer = clamp(length(sub(o.hands[i], shoulder)) / (0.306 * s), 1, 1.55) * s;
      const out = add(add(scale(rotate(facing, [0, side, 0]), 0.8), [0, 0, o.elbows[i]]), scale(ahead, -0.25));
      const [elbow, wrist] = bend(shoulder, o.hands[i], 0.158 * longer, 0.15 * longer, out);
      addLimb(shoulder, elbow, 0.05 * s, 0.044 * s, who.top);
      addLimb(elbow, wrist, 0.044 * s, 0.04 * s, who.top);
      const along = normalize(sub(wrist, elbow));
      put("ball", upTo(along), add(wrist, scale(along, 0.03 * s)), [0.047 * s, 0.047 * s, 0.053 * s], PALE, WOOD, NONE, 0, 0.6);
      // a leg
      const foot = o.feet[i];
      const hip = on([0.005, side * 0.082, 0.03]);
      const [knee, ankle] = bend(hip, foot.p, 0.135 * s, 0.13 * s, add(ahead, [0, 0, 0.3]));
      addLimb(hip, knee, 0.068 * s, 0.06 * s, who.legs);
      addLimb(knee, ankle, 0.06 * s, 0.052 * s, who.legs);
      const shoe = qmul(turnZ(foot.turn), turnY(foot.tip));
      put("ball", shoe, inside(ankle, shoe, [0.03 * s, 0, -0.012 * s]), [0.092 * s, 0.058 * s, 0.05 * s], who.shoes);
    });

    const head = qmul(turnZ(o.face), qmul(turnY(o.nod), turnX(o.tilt)));
    const r = HEAD * s;
    const middle = add(on([0, 0, 0.395]), add(rotate(head, [0.012 * s, 0, 0.12 * s]), rotate(body, [0, 0, 0.04 * s])));
    const at = (v: Vec3) => inside(middle, head, scale(v, r));
    put("ball", head, middle, [r, r * 1.02, r * 0.96], who.hair, FACE, [o.eyes, o.look, o.brow, o.mouth], 0, who.seed);
    put("ball", head, at([0.985, 0, -0.115]), [r * 0.1, r * 0.105, r * 0.095], PALE, WOOD, NONE, 0, 0.6);
    for (const d of [1, -1]) put("ball", qmul(head, turnZ(d * 0.25)), at([-0.02, d, -0.1]), [r * 0.16, r * 0.09, r * 0.2], PALE, WOOD, NONE, 0, 0.6);

    if (!o.hat) {
      // hat hair
      for (const [y, z, long, back] of [[0.02, 0.96, 0.3, -0.55], [-0.16, 0.93, 0.24, -0.8], [0.18, 0.92, 0.22, -0.35]] as const) {
        const root = at([-0.1, y, z * 0.98]);
        addLimb(root, add(root, scale(rotate(head, normalize([back, y * 1.6, 0.9])), long * r)), r * 0.085, r * 0.03, who.hair);
      }
      return;
    }
    const tipped = qmul(head, turnY(who.tip));
    const top = at([-0.02, 0, 0.02]);
    worn.push({ name: who.hat, turn: tipped, p: top, size: r, color: who.wool });
    if (!braided) return;
    // a bobble, and two braids of wooden beads
    addWool(tipped, inside(top, tipped, scale([-0.06, 0, 1.5], r)), [0.34 * r, 0.34 * r, 0.31 * r], scale(who.wool, 1.06), 0.03 * s, 0.022, 4.2, 0.7);
    const busy = ending === null ? 1 : 1 - smooth(ending, 4, 4.25);
    const back = braids.out;
    const up = clamp(-bounce.out, -0.1, 0.9);
    for (const d of [1, -1]) {
      const left = d > 0;
      const hangs = add(add(scale(ahead, 0.1), scale(rotate(facing, [0, 0.28, 0]), d)), [(left ? 0.62 : 0.45) * busy + back * (left ? 1 : 0.9), (left ? -0.1 : 0.1) * busy, -1 + (left ? 0.25 : 0.15) * busy + up]);
      const down_ = normalize(hangs);
      const q = upTo(down_);
      let p = at([-0.12, d * 0.93, -0.42]);
      [0.2, 0.205, 0.19, 0.165].forEach((k, i) => {
        put("ball", qmul(q, turnY(i % 2 ? 0.38 : -0.38)), p, [k * r * 0.92, k * r, k * r * 1.02], who.hair, PAINT, NONE, 0, 0.2 + i * 0.13);
        p = add(p, scale(down_, k * r * 1.38));
      });
      put("ball", q, p, [r * 0.125, r * 0.125, r * 0.075], RED);
      put("ball", q, add(p, scale(down_, r * 0.16)), [r * 0.115, r * 0.115, r * 0.17], who.hair);
    }
  }

  function gather() {
    for (const s of solids) s.count = 0;
    woolCount = 0;
    worn = [];
    const t = ending;
    for (const s of [1, -1]) put("arch", STRAIGHT, [s * (HALF - 0.04), 0, 0], ONE, BEECH, ARCH, NONE, 0, s * 0.31 + 0.4);

    // the track
    const sliding = t !== null ? pulled(t) : clearing < CLEARED ? pulled(clearing) : 0;
    const grain = (i: number) => i * 0.41 + 0.13;
    if (t !== null || sliding)
      for (let i = 0; i < PIECES; i++) {
        const { p, q } = down(i);
        if (i !== MISSING && p[0] + sliding < 2.9) addTrack({ p: add(p, [sliding, 0, 0]), q }, grain(i));
      }
    if (t === null) {
      if (!sliding) addTrack(down(PIECES - 1), grain(PIECES - 1));
      const first = air.findIndex((a, i) => i > 0 && i <= LAST && a < 1);
      const stack = first < 0 ? [] : tower(him, first, wobble.out, clock);
      for (let i = 0; i <= LAST; i++) {
        const a = i ? air[i]! : 1;
        if (a <= 0) addTrack(stack[i]!, grain(i));
        else if (a < 1) addTrack(inTheAir(i, stack[i]!, a), grain(i));
        else addTrack(laid >= i ? down(i) : inHerHands(i, laid - i + 1), grain(i));
      }
    } else {
      const piece = loosePiece(t);
      if (piece) addTrack(piece, 0.77);
      const hat = looseHat(t);
      if (hat) worn.push({ name: "empty", turn: hat.q, p: hat.p, size: HEAD * HIM, color: BLUE });
    }

    // the train
    lamp = [0, 0, 0, 0];
    const engine = ride(train.x, AXLES.engine, t ?? 0);
    engine.p[2] += 0.0035 * Math.sin(train.x * 48) * Math.min(1, Math.abs(train.v));
    if (train.x < 3.1) {
      addEngine(engine.p, engine.q, train.x);
      addDriver(engine.p, engine.q, train.x, driver);
    }
    const [front, last] = [wagonAt(0), wagonAt(1)];
    if (Math.abs(front.p[0]) < 2.9) {
      addWagon(front.p, front.q, GREEN, 0.2, train.x);
      addSunflower(inside(front.p, front.q, [0.13, 0, 0.245]), front.q);
    }
    if (Math.abs(last.p[0]) < 2.9) addWagon(last.p, last.q, OCHRE, 0.6, train.x);
    for (const { age: a, steam, x, size, seed } of puffs) {
      const k = seed - 0.5;
      const r = steam ? (0.03 + 0.085 * smooth(a, 0, 0.25)) * (1 - smooth(a, 0.2, 0.42)) : (0.042 + 0.115 * smooth(a, 0, 0.62) * (0.8 + 0.4 * seed)) * size * (1 - smooth(a, 0.8, 1.36));
      if (r < 0.01) continue;
      const p: Vec3 = steam
        ? [x + (0.75 + 0.45 * k) * a, 0.5 * (pick(seed) - 0.5) * a, TOP + 0.875 + 1.25 * a - a * a]
        : [x - 0.16 * a - 0.1 * a * a + 0.05 * k * a, 0.03 + 0.1 * k * a, TOP + 0.93 + 0.17 * smooth(a, 0, 0.2) + 0.4 * a];
      addWool(qmul(turnY(seed * 5), turnX(seed)), p, [r * 1.15, r, r * 0.9], [0.9, 0.885, 0.86], r * 0.3, r * 0.55, 0.208 / r, seed);
    }

    // the family
    if (her) addChild(eyes(her, she.blink), SHE, true);
    if (him.hips[0] < 3.4) addChild(eyes(him, he.blink), HE, false);

    for (const s of solids) if (s.count) s.mesh.fill(s.rows.subarray(0, s.count * ROW));
    if (woolCount) wool.fill(woolRows.subarray(0, woolCount * ROW));
  }

  const lightMatrices = new Float32Array(LIGHTS.flat(2));
  const drawn = [pageShader, solidShader, knitShader, woolShader];
  const SHELLS = 8;
  function drawSolids() {
    for (const kind of [Stretch.Box, Stretch.Whole, Stretch.Limb]) {
      gl.uniform1i(solidShader.at("uKind"), kind);
      for (const s of solids) if (s.stretch === kind && s.count) s.mesh.draw(s.count);
    }
  }
  function drawHats() {
    for (const h of worn) {
      gl.uniform4fv(knitShader.at("uTurn"), h.turn);
      gl.uniform4f(knitShader.at("uPlace"), ...h.p, h.size);
      gl.uniform3fv(knitShader.at("uColor"), h.color);
      gl.uniform3fv(knitShader.at("uStitch"), STITCHES[h.name]);
      hats[h.name].draw();
    }
  }
  /**
   * Draws the first few things, or all of them, and says whether that was everything. The graphics chip gets each
   * material ready the first time it's drawn, which takes a moment, so it starts with one and adds one a frame.
   */
  function draw(parts = Infinity) {
    const next = () => parts-- > 0;
    gather();
    for (const s of drawn) {
      gl.useProgram(s.p);
      gl.uniform1i(s.at("uShadows"), 0);
      gl.uniformMatrix3fv(s.at("uLights"), false, lightMatrices);
      gl.uniform2f(s.at("uScreen"), canvas.width, canvas.height);
      gl.uniform1f(s.at("uNight"), smooth(night));
      gl.uniform4fv(s.at("uLamp"), lamp);
      gl.uniform1i(s.at("uLumps"), 1);
      gl.uniform1i(s.at("uCurls"), 2);
      gl.uniform1i(s.at("uDepths"), 3);
      gl.uniform1i(s.at("uSmall"), 4);
    }
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_3D, lumps);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_3D, curls);
    gl.activeTexture(gl.TEXTURE0);
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.disable(gl.BLEND);

    // 1. what each light can see
    const show = (unit: number, texture: WebGLTexture | null) => {
      gl.activeTexture(unit);
      gl.bindTexture(gl.TEXTURE_2D, texture);
    };
    for (const unit of [gl.TEXTURE0, gl.TEXTURE3, gl.TEXTURE4]) show(unit, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, shadowBuffer);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.POLYGON_OFFSET_FILL);
    gl.polygonOffset(1.2, 2);
    for (const s of drawn) {
      if (!next()) break;
      gl.useProgram(s.p);
      gl.uniform1i(s.at("uCasting"), 1);
      if (s === woolShader) gl.uniform1f(s.at("uShell"), 0.42);
      for (let i = 0; i < LIGHTS.length; i++) {
        gl.viewport((i % TILES) * tileW, Math.floor(i / TILES) * tileH, tileW, tileH);
        gl.uniformMatrix3fv(s.at("uLight"), false, lightMatrices.subarray(i * 9, i * 9 + 9));
        if (s === pageShader) page.draw(1, pageData.near);
        else if (s === solidShader) drawSolids();
        else if (s === knitShader) drawHats();
        else if (woolCount) wool.draw(woolCount);
      }
      gl.uniform1i(s.at("uCasting"), 0);
    }
    gl.disable(gl.POLYGON_OFFSET_FILL);

    // 2. the small picture of the page's light
    show(gl.TEXTURE0, shadows);
    show(gl.TEXTURE3, shadows);
    gl.disable(gl.DEPTH_TEST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, smallBuffer);
    gl.viewport(0, 0, quarter(canvas.width), quarter(canvas.height));
    gl.clearColor(1, 0.5, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (next()) {
      gl.useProgram(pageShader.p);
      gl.uniform1i(pageShader.at("uAhead"), 1);
      page.draw();
      gl.uniform1i(pageShader.at("uAhead"), 0);
    }
    gl.enable(gl.DEPTH_TEST);

    // 3. the picture
    show(gl.TEXTURE4, small);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    if (next()) {
      gl.useProgram(solidShader.p);
      drawSolids();
    }
    if (next()) {
      gl.useProgram(knitShader.p);
      drawHats();
    }
    if (next()) {
      gl.useProgram(pageShader.p);
      page.draw();
    }
    if (next() && woolCount) {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.useProgram(woolShader.p);
      for (let k = 0; k < SHELLS; k++) {
        gl.uniform1f(woolShader.at("uShell"), k / SHELLS);
        wool.draw(woolCount);
      }
    }
    gl.bindVertexArray(null);
    return parts >= 0;
  }

  // ---- the loop: runs while there's something to see, sleeps when there isn't
  let frame = 0;
  let last = 0;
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

  const busy = () => {
    if (!onScreen || gone || still) return false;
    if (night !== wantNight || puffs.length) return true;
    if (resting > 8) return false; // finished, and nobody has moved on
    return value > 0 || idle < 15; // or nothing has started
  };
  function tick(now: number) {
    frame = 0;
    if (warm) {
      last = now;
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
    const gap = Math.min((now - last) / 1000, 0.05);
    last = now;
    if (gap > 0) {
      keepPace(gap);
      const steps = Math.max(1, Math.ceil(gap * 240));
      for (let i = 0; i < steps; i++) step(gap / steps);
    }
    draw();
    if (busy()) frame = requestAnimationFrame(tick);
  }
  function wake() {
    if (frame || gone || !onScreen || still) return;
    last = performance.now();
    frame = requestAnimationFrame(tick);
  }

  /** Reduced motion: everyone is simply where your progress has got them. */
  function settle() {
    night = wantNight;
    const n = allowed();
    ending = value >= 100 ? REST : n === LAST ? 5.3 : null;
    laid = Math.min(LAST, n + READY);
    air.fill(WIND_UP).fill(1, 0, n + 1);
    Object.assign(he, { x: hisSpot(laid), v: 0, run: 0, walk: 0, blink: 0, next: 9 });
    Object.assign(she, { blink: 0, next: 9 });
    Object.assign(train, { x: trainAt(laid), v: 0, off: 0, puffed: 0, sincePuff: 0, blink: 0, next: 9 });
    for (const s of springs) s.drop();
    move(0);
    draw();
    if (value < 100) saidFull = saidDone = false;
    else if (!saidDone) {
      saidFull = saidDone = true;
      onFull?.();
      onDone?.();
    }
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
  else {
    move(0);
    frame = requestAnimationFrame(tick);
  }

  return {
    set(to) {
      const next = clamp(to, 0, 100);
      if (next < 100) saidFull = saidDone = false;
      if (next !== value) idle = Math.min(idle, 1.2);
      value = next;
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
      cancelAnimationFrame(frame);
      resize.disconnect();
      watch.disconnect();
    },
  };
}
