/**
 * Bubble wrap list - the bubble wrap itself.
 *
 * One canvas over a plain HTML list, no libraries, no pictures. The wrap is a
 * height map: how far the film stands off the page at every point. A shader
 * follows light through it, in at the top of a bubble and out at the bottom,
 * so the reflections bend by themselves when a finger pushes in. It only
 * draws while something moves. MIT licensed.
 * Made by Rohan Gotwal - https://x.com/rohangotwal
 */

// Everything is measured in units: a bubble is 90 from its middle to its rim, and the text is 84 high.
const EM = 84;
const RADIUS = 90;
const BORDER = 24; // film around the bubbles
const HALF = RADIUS + BORDER;
/** Room around the wrap for its shadow, and for the lines that fly off a pop. */
const ROOM = { left: 44, right: 84, top: 64, bottom: 64 };
/** Most rows one sheet can have. */
export const MOST = 24;

/** The sizes the list is laid out with, in em. */
export const WRAP_WIDTH = (HALF * 2) / EM;
export const ROW_HEIGHT = 194 / EM;
export const OVERLAP = (HALF - 97) / EM;

export interface BubblesOptions {
  /** The colour of the tick. */
  color: string;
  /** The colour behind the list. Looked up on the page when it's left out. */
  background?: string;
  /** Reduced motion: everything is simply where it belongs. */
  still?: boolean;
  /** Someone popped this one, by pressing it or by sliding over it. */
  onPop: (row: number) => void;
}

export interface Bubbles {
  /** Which rows are done. Whatever changed pops, or fills up again. */
  set: (done: boolean[]) => void;
  setBackground: (background?: string) => void;
  /** Presses one from a distance, for the keyboard and for clicks on the words. */
  poke: (row: number) => void;
  /** Whether the last press already popped something, so its click has nothing left to do. */
  handled: () => boolean;
  destroy: () => void;
}

// ---------- the shaders

const SHARED = `#version 300 es
precision highp float;
precision highp sampler2D;
const int MOST = ${MOST};
const float HIGH = 66.;     // a full bubble
uniform vec4 uSheet;        // first bubble's x and y, the step to the next, the radius
uniform float uRows;
float hash(float n) { return fract(sin(n * 127.1) * 43758.5453); }
float hash(vec2 p) { p = fract(p * vec2(.1031, .1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + 1.), f.x), f.y);
}
float ridge(float x) { return abs(fract(x) - .5) * 2.; }
/** Where a point is in its own row: x and y from the middle of the bubble, and which row. */
vec3 cell(vec2 p) {
  float row = clamp(floor((p.y - uSheet.y) / uSheet.z + .5), 0., uRows - 1.);
  return vec3(p.x - uSheet.x, p.y - uSheet.y - row * uSheet.z, row);
}
/** How far outside the sheet a point is. It was cut with scissors, so not quite straight. */
float cut(vec2 p) {
  float half_ = .5 * (uRows - 1.) * uSheet.z, wide = uSheet.w + ${BORDER}.;
  vec2 q = vec2(p.x + 1.5 * sin(p.y * .021) + .8 * sin(p.y * .06 + 2.), p.y + 1.2 * sin(p.x * .05));
  vec2 d = abs(q - vec2(uSheet.x, uSheet.y + half_)) - vec2(wide, half_ + wide) + 7.;
  return length(max(d, 0.)) + min(max(d.x, d.y), 0.) - 7.;
}
/** The little tear in a popped bubble, a different one in each. Negative inside the hole. */
float tear(vec3 c, float air) {
  float open = 1. - air;
  if (open < .02) return 99.;
  float s = hash(c.z + 7.), turn = -2.45 + .9 * (hash(c.z * 3.7 + 1.) - .3), l = 20. + 5. * s;
  vec2 at = uSheet.w * (.50 + .05 * s) * vec2(cos(turn), sin(turn)), along = vec2(-sin(turn + .35), cos(turn + .35)), q = c.xy - at;
  float x = dot(q, along), y = dot(q, vec2(along.y, -along.x)) + .012 * x * x + sin(x * .31 + s * 9.);
  float w = (5.2 + 1.6 * s) * open * (1. - x * x / (l * l)) - 1.6 * (1. - open);
  return max((abs(y) - w) * .85, abs(x) - l);
}
`;

const CORNERS = `#version 300 es
void main() { gl_Position = vec4(vec2((gl_VertexID << 1) & 2, gl_VertexID & 2) * 2. - 1., 0, 1); }`;

/** How high the film stands, everywhere on the sheet. */
const HEIGHT = `${SHARED}
out float height;
uniform float uDetail;      // points per unit
uniform vec4 uPress[MOST];  // where the finger is, how hard it presses, how much air is left
uniform vec4 uJelly[MOST];  // how the bubble leans, how it's squashed, how the empty film flutters
uniform vec4 uSnap;         // the wave a pop sends through the sheet
uniform vec3 uFinger;
float softMin(float a, float b, float k) { float h = clamp(.5 + .5 * (b - a) / k, 0., 1.); return mix(b, a, h) - k * h * (1. - h); }
float around(float angle, float to) { return mod(angle - to + 3.1416, 6.2832) - 3.1416; }
float crumple(vec2 d, float s) {
  float a = 0.;
  for (int k = 0; k < 5; k++) {
    float g = 6.2832 * hash(s + float(k) * 3.1), f = .75 + .55 * hash(s + float(k) * 5.7);
    vec2 e = d + .10 * vec2(noise(d * 2.6 + s), noise(d * 2.6 + s + 9.));
    a += (ridge(dot(e, vec2(cos(g), sin(g))) * f + hash(s + float(k) * 9.2)) - .5) * (k < 3 ? 1. : .55);
  }
  return a;
}
void main() {
  vec2 p = uSheet.xy - uSheet.w - ${BORDER + 4}. + gl_FragCoord.xy / uDetail;
  vec3 c = cell(p);
  int i = int(c.z);
  vec4 press = uPress[i], jelly = uJelly[i];
  float s = hash(c.z + 1.) * 40., hard = press.z, air = press.w, R = uSheet.w * (1. + .035 * hard);
  vec2 d = c.xy / R;
  d *= 1. + .010 * sin(atan(d.y, d.x) * 2. + s);
  float r = length(d), angle = atan(d.y, d.x);
  // the sheet never lies quite flat
  float base = 1.9 * noise(p * .016 + 3.) + .9 * noise(p * vec2(.05, .022) + 7.);
  float far = length(p - uSnap.xy);
  base += uSnap.w * sin((far - uSnap.z) * .055) * exp(-pow((far - uSnap.z) / 90., 2.));

  if (r >= 1.) {
    // between the bubbles: creases that run off the rims, and the edges of the bubbles that were cut away
    float w = 0.;
    for (int k = 0; k < 9; k++) {
      float g = 6.2832 * (float(k) + .75 * hash(s + float(k))) / 9., b = around(angle, g) * r;
      w += (hash(s + float(k) * 2.3) - .25) * exp(-b * b / (.004 + .010 * hash(s + float(k) * 4.1))) * exp(-(r - 1.) * (3. + 4. * hash(s + float(k) * 6.7)));
    }
    float inner = step(c.z, uRows - 1.5) * step(0., c.y) + step(.5, c.z) * step(c.y, 0.);
    float f = base + 2.4 * (1. + .8 * hard) * w * smoothstep(1., 1.06, r) * (1. - inner * smoothstep(uSheet.z * .5 - 9., uSheet.z * .5 - 1., abs(c.y))) + 2. * exp(-pow((r - 1.045) / .022, 2.));
    float q = length(vec2(abs(c.x) - uSheet.w * 2.08, abs(c.y) - uSheet.z * .5)) / uSheet.w;
    height = f + 3.4 * exp(-pow((q - 1.) / .030, 2.)) + (1.6 + 3.4 * noise(c.xy * .09 + s)) * smoothstep(1., .93, q);
    return;
  }

  // full: a skin pulled tight over air, never quite smooth at the shoulders
  vec2 lean = d - jelly.xy * (1. - r * r);
  float l = min(length(lean), .9999);
  if (r > .93) l = mix(l, r, smoothstep(.93, 1., r));
  float top = HIGH * (1. + jelly.z) * pow(max(1. - pow(l, 3. + .9 * hard), 0.), .46);
  float pleats = 0.;
  for (int k = 0; k < 13; k++) {
    float g = 6.2832 * (float(k) + .8 * hash(s + float(k))) / 13., b = around(angle, g);
    pleats += exp(-b * b / (.003 + .006 * hash(s + float(k) * 3.7))) * (.3 + .7 * hash(s + float(k) * 2.3));
  }
  top *= 1. + .026 * (noise(lean * 1.4 + s * 3.) - .5) + .008 * (noise(lean * 3.6 + s) - .5);
  top -= 5. * pleats * smoothstep(.55, .94, r) * smoothstep(1.01, .95, r);
  // under a finger: a deep dent, folds that point at the fingertip, and the air pushed out to the sides
  vec2 e = (c.xy - press.xy) / R;
  float folds = atan(e.y, e.x) * 1.4324 + .35 * noise(e * 3. + s);
  top *= 1. + .13 * hard * smoothstep(.45, .78, r);
  top += hard * 7. * (ridge(folds + hash(s + 2.)) + .6 * ridge(folds * 2.333 + hash(s + 5.)) - .8) * smoothstep(.16, .42, length(e)) * smoothstep(1., .72, r);
  vec2 away = p - uFinger.xy;
  top = max(softMin(top, uFinger.z - 21. + dot(away, away) * .026, 13.), base + 3.);

  // empty: the same film with nowhere to go
  float wave = angle + .44 * (noise(d * 2.2 + s) - .5), folded = ridge(wave * .9549 + hash(s)) * .6 + ridge(wave * 1.7507 + hash(s + 4.)) * .4;
  float flat_ = (2.6 + 11. * folded * smoothstep(.50, .84, r) * smoothstep(1.04, .88, r) + 4.6 * crumple(d * .8 + jelly.w * .05, s) * smoothstep(1., .6, r) * smoothstep(.26, .62, r)) * smoothstep(1., .84, r) * (1. + jelly.w)
    + 6. * smoothstep(1., .95, r) * smoothstep(.80, .95, r) * (.35 + noise(vec2(angle * 3., s)));
  float lip = tear(c, air);
  flat_ += (1. - air) * 11. * exp(-pow(max(lip, 0.) / 8., 2.)) * smoothstep(-4., 2., lip);
  height = mix(max(flat_, 0.) + base, top, air);
}`;

/** The same, with the way the film faces next to it, so the picture can look both up in one go. */
const FACING = `#version 300 es
precision highp float;
precision highp sampler2D;
out vec4 film;
uniform sampler2D uHeight;
uniform float uDetail;
float at(ivec2 p) { return texelFetch(uHeight, clamp(p, ivec2(0), textureSize(uHeight, 0) - 1), 0).r; }
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec3 n = normalize(vec3(at(p - ivec2(1, 0)) - at(p + ivec2(1, 0)), at(p - ivec2(0, 1)) - at(p + ivec2(0, 1)), 2. / uDetail));
  film = vec4(at(p), n.xy, 1);
}`;

/** The picture: light through the film onto the page, and back up to you. */
const PICTURE = `${SHARED}
out vec4 color;
uniform sampler2D uFilm;
uniform vec4 uPress[MOST];
uniform vec2 uMark[MOST];   // how much of the tick is drawn, how far the burst is
uniform vec3 uPage, uInk, uTick;
uniform vec2 uCorner;       // the canvas's top left
uniform vec3 uScreen;       // its size in pixels, and pixels per unit
uniform vec4 uSeed;
const float TOP = 84.;      // nothing stands higher than this
const vec3 ROOM = vec3(.80, .92, 1.);
const vec3 WARM = vec3(1., .985, .95);
// a big window on the left, a long thin one along the top, a warm wall on the right
const vec3 SUN = normalize(vec3(-.74, -.36, .62));
const float AWAY = 1700.;
const vec2 WINDOW = vec2(560., 430.);

float sheet(vec2 p) { vec3 c = cell(p); return max(cut(p), -tear(c, uPress[int(c.z)].w)); }
vec4 look(vec2 p) { return textureLod(uFilm, (p - uSheet.xy + uSheet.w + ${BORDER + 4}.) / (2. * (uSheet.w + ${BORDER + 4}.) + vec2(0, (uRows - 1.) * uSheet.z)), 0.); }
float film(vec2 p) { return look(p).r; }
vec3 facing(vec2 p) { vec2 n = look(p).gb; return vec3(n, sqrt(max(1. - dot(n, n), 1e-4))); }
float mirror(float c) { float g = 1. - c, r = .042 + .958 * g * g * g * g * g; return 2. * r / (1. + r); }
/** What's left of the light after one layer of film. Seen from the side there's more of it, and it's a little blue. */
vec3 through(float c) { return (1. - mirror(c) * .8) * exp(-vec3(.215, .110, .062) * (1. / max(c, .10) - .80)); }
float box(vec2 p, vec2 b, float r) { vec2 d = abs(p) - b + r; return length(max(d, 0.)) + min(max(d.x, d.y), 0.) - r; }
vec2 onto(vec3 r, vec3 to) { vec3 x = normalize(cross(vec3(0, 0, 1), to)); return vec2(dot(r, x), dot(r, cross(to, x))) / dot(r, to); }
vec3 around(vec3 x, vec3 r, vec3 middle) {
  if (r.z < 0.) return uPage * .62 * smoothstep(-1.2, 0., r.z);
  float sunny = max(dot(r, SUN), 0.);
  vec3 c = ROOM * mix(.30, .16, smoothstep(0., .55, r.z)) + WARM * (.9 * pow(sunny, 6.) + 2.6 * pow(sunny, 30.));
  if (sunny > .05) {
    vec3 sx = normalize(cross(vec3(0, 0, 1), SUN)), at = middle + SUN * AWAY, h = x + r * dot(at - x, SUN) / sunny - at;
    vec2 u = vec2(dot(h, sx), dot(h, cross(SUN, sx)));
    c = mix(c, WARM * (15. + 4. * u.y / 430.), smoothstep(30., -30., box(u, WINDOW, 70.)) * smoothstep(8., 34., min(abs(u.x), abs(u.y))));
  }
  const vec3 LONG = normalize(vec3(.10, -.93, .36)), WALL = normalize(vec3(.90, .18, .40));
  if (dot(r, LONG) > .1) c += vec3(.86, .94, 1.) * 5. * smoothstep(.09, -.07, box(onto(r, LONG), vec2(.95, .10), .10));
  if (dot(r, WALL) > .1) c += vec3(1., .93, .84) * 4.2 * smoothstep(.12, -.10, box(onto(r, WALL), vec2(.26, .40), .12));
  return c;
}
float line(vec2 p, vec2 a, vec2 b) { vec2 q = p - a, d = b - a; return length(q - d * clamp(dot(q, d) / dot(d, d), 0., 1.)); }
bool near(vec2 a, vec2 b) {
  vec2 lo = min(a, b), hi = max(a, b), from = uSheet.xy - uSheet.w - 28., to = uSheet.xy + uSheet.w + 28. + vec2(0, (uRows - 1.) * uSheet.z);
  return hi.x > from.x && lo.x < to.x && hi.y > from.y && lo.y < to.y;
}
void main() {
  vec2 pixel = vec2(gl_FragCoord.x, uScreen.y - gl_FragCoord.y);
  vec2 rough = vec2(hash(pixel + uSeed.xy * 91.7), hash(pixel.yx + uSeed.yx * 57.3 + 11.));
  vec2 p = uCorner + (pixel + uSeed.xy) / uScreen.z;
  // you sit a little below the list, looking up at it: that's what shows how high the bubbles are
  vec3 middle = vec3(uSheet.x, uSheet.y + .5 * (uRows - 1.) * uSheet.z, 0.);
  vec3 page = vec3(p, 0.), eye = middle + vec3(90., 940., 2150.), d = normalize(page - eye);
  vec3 kept = vec3(1.), shine = vec3(0.);

  // down through the film, in and out of every bubble on the way
  vec3 start = page - d * (TOP / -d.z);
  if (near(start.xy, p)) {
    const float STEPS = 30.;
    float whole = TOP / -d.z, before = 0.;
    bool under = false;
    int layers = 0;
    for (float i = 1.; i <= STEPS; i++) {
      float t = whole * i / STEPS;
      vec3 x = start + d * t;
      if (sheet(x.xy) > 0.) { under = false; before = t; continue; }
      bool now = x.z < film(x.xy);
      if (now != under) {
        float lo = before, hi = t;
        for (int j = 0; j < 6; j++) {
          float m = .5 * (lo + hi);
          vec3 y = start + d * m;
          if ((y.z < film(y.xy)) == under) lo = m; else hi = m;
        }
        vec3 y = start + d * .5 * (lo + hi), n = facing(y.xy);
        if (dot(n, d) > 0.) n = -n;
        float c = -dot(n, d);
        shine += kept * (around(y, reflect(d, n), middle) * mirror(c) + ROOM * .012 * (min(1. / max(c, .05), 7.) - .7) * (.25 + .75 * abs(dot(n, SUN))));
        kept *= through(c);
        under = now;
        if (++layers > 5) break;
      }
      before = t;
    }
  }

  // the light on its way to the page, through the film as well
  float edge = sheet(p);
  vec3 sx = normalize(cross(vec3(0, 0, 1), SUN));
  vec2 pane = fract(uSeed.zw + vec2(hash(pixel), hash(pixel + 77.))) - .5;
  vec3 to = normalize(middle + SUN * AWAY + sx * pane.x * 2. * WINDOW.x + cross(SUN, sx) * pane.y * 2. * WINDOW.y - page);
  vec3 light = edge < 0. ? vec3(.93, .965, .985) : vec3(1.);
  if (near(p, p + to.xy / to.z * TOP)) {
    bool under = edge < 0.;
    vec2 last = p;
    for (int i = 0; i < 16; i++) {
      float z = (float(i) + 1. - .9 * fract(rough.x + float(i) * .618)) * TOP / 16.;
      vec2 x = p + to.xy / to.z * z;
      bool now = sheet(x) < 0. && film(x) > z;
      if (now != under) {
        if (z > 5.) light *= through(abs(dot(facing(.5 * (x + last)), to)));
        under = now;
      }
      last = x;
    }
  }

  // the page: the tick, and the little lines of the burst
  vec3 c = cell(p);
  int row = int(c.z);
  float r = length(c.xy) / uSheet.w, bright = 0.;
  if (r < 1.) bright = uPress[row].w * (1. - .6 * uPress[row].z) * smoothstep(.30, .90, dot(c.xy / uSheet.w, normalize(-SUN.xy))) * smoothstep(.985, .84, r) * smoothstep(.52, .86, r);
  float tick = 0., burst = uMark[row].y;
  if (uMark[row].x > .004) {
    vec2 A = vec2(-30, 3), B = vec2(-8, 26), C = vec2(34, -25);
    float u = uMark[row].x * 2.6, e = line(c.xy, A, mix(A, B, min(u, 1.) + .001));
    if (u > 1.) e = min(e, line(c.xy, B, mix(B, C, (u - 1.) / 1.6)));
    tick = smoothstep(8.6, 7.4, e);
  }
  const vec3 DAY = WARM * .80 + vec3(.94, .98, 1.05) * .20;
  vec3 lit = (WARM * .80 * light + vec3(.94, .98, 1.05) * .20 * (.6 + .4 * light) + vec3(1., .97, .9) * bright * .5) / DAY;
  vec3 under = mix(uPage, uTick, tick) * lit;
  if (burst > 0. && burst < 1. && r < 1.9) {
    float out_ = 1. - pow(1. - burst, 3.), z = (fract((atan(c.y, c.x) + .26) / 6.2832 * 12.) - .5) * 6.2832 / 12.;
    float e = line(r * vec2(cos(z), sin(z)) * uSheet.w, vec2(mix(1.02, 1.42, 1. - pow(1. - burst, 1.7)) * uSheet.w, 0.), vec2(mix(1.08, 1.62, out_) * uSheet.w, 0.)) - 5. * (1. - burst * .8);
    under = mix(under, uInk, smoothstep(.7, -.7, e) * smoothstep(1., .75, burst));
  }
  // the cut edge of the sheet catches the light and leaves a thin shadow
  if (edge < 0.) under *= vec3(.955, .985, 1.);
  under = mix(under, under * vec3(.50, .62, .72), smoothstep(1.6, .3, abs(edge + 1.2)));
  shine += kept * vec3(.22) * smoothstep(1.2, .1, abs(edge + 3.6));
  under *= 1. - vec3(.20, .17, .14) * smoothstep(10., 0., edge) * step(0., edge);

  vec3 below = kept * under, left = max(1. - below, .02);
  // only the difference with the page is kept: small numbers add up more precisely
  color = vec4(below + left * (1. - exp(-shine / left)) - uPage, 1);
}`;

/**
 * Every look so far, averaged, as something to lay over the page: shade where
 * it's darker, light where it's brighter, and nothing at all where there's no
 * film. That's why it sits on any background.
 */
const ONTO_PAGE = `#version 300 es
precision highp float;
precision highp sampler2D;
out vec4 color;
uniform sampler2D uPicture;
uniform vec3 uPage;
vec3 screen(vec3 c) { return mix(c * 12.92, 1.055 * pow(max(c, vec3(1e-5)), vec3(1. / 2.4)) - .055, step(.0031308, c)); }
void main() {
  vec4 sum = texelFetch(uPicture, ivec2(gl_FragCoord.xy), 0);
  vec3 c = screen(clamp(uPage + sum.rgb / max(sum.a, .01), 0., 1.)), page = max(screen(uPage), .004);
  vec3 ratio = c / page;
  float shade = clamp(1. - min(ratio.r, min(ratio.g, ratio.b)), 0., 1.);
  color = vec4(max(c - page * (1. - shade), 0.), shade);
}`;

// ---------- small tools

const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const mix = (a: number, b: number, k: number) => a + (b - a) * k;
const smooth = (x: number, a: number, b: number) => {
  const k = clamp((x - a) / (b - a));
  return k * k * (3 - 2 * k);
};
/** A spring that was hit `s` seconds ago. */
const ring = (s: number, speed: number, dies: number) => (s <= 0 ? 0 : Math.exp(-s / dies) * Math.sin(2 * Math.PI * speed * s));

type Color = [number, number, number];
let paint: CanvasRenderingContext2D | null = null;
/** Any CSS colour, as the amounts of light it stands for, and how solid it is. */
function read(css: string): { light: Color; solid: number } {
  paint ??= Object.assign(document.createElement("canvas"), { width: 1, height: 1 }).getContext("2d", { willReadFrequently: true })!;
  paint.clearRect(0, 0, 1, 1);
  paint.fillStyle = css;
  paint.fillRect(0, 0, 1, 1);
  const [r, g, b, a] = paint.getImageData(0, 0, 1, 1).data as unknown as [number, number, number, number];
  const lin = (v: number) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4);
  return { light: [lin(r), lin(g), lin(b)], solid: a / 255 };
}
/** The first thing behind an element that has a colour. */
function behind(element: Element): Color {
  for (let el: Element | null = element; el; el = el.parentElement) {
    const { light, solid } = read(getComputedStyle(el).backgroundColor);
    if (solid > 0.5) return light;
  }
  return [1, 1, 1];
}

interface Shader {
  program: WebGLProgram;
  at: (name: string) => WebGLUniformLocation | null;
}
function compile(gl: WebGL2RenderingContext) {
  const make = (source: string): Shader => {
    const program = gl.createProgram()!;
    for (const [type, text] of [
      [gl.VERTEX_SHADER, CORNERS],
      [gl.FRAGMENT_SHADER, source],
    ] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, text);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    const known = new Map<string, WebGLUniformLocation | null>();
    const at = (name: string) => {
      if (!known.has(name)) known.set(name, gl.getUniformLocation(program, name));
      return known.get(name)!;
    };
    return { program, at };
  };
  return { height: make(HEIGHT), facing: make(FACING), picture: make(PICTURE), ontoPage: make(ONTO_PAGE) };
}

// ---------- the wrap

/** Puts bubble wrap over the rows of a list. Null when the browser can't, so you can show something plain. */
export function createBubbles(element: HTMLElement, options: BubblesOptions): Bubbles | null {
  const canvas = document.createElement("canvas");
  canvas.setAttribute("aria-hidden", "true");
  const context = canvas.getContext("webgl2", { alpha: true, antialias: false, premultipliedAlpha: true, powerPreference: "high-performance" });
  if (!context?.getExtension("EXT_color_buffer_float")) return null;
  const gl: WebGL2RenderingContext = context;
  const { still = false } = options;
  canvas.style.cssText = `position:absolute;pointer-events:none;max-width:none;opacity:${still ? 1 : 0};transition:opacity .3s`;

  // ---- what each bubble is up to
  interface Bubble {
    done: boolean;
    /** When it last popped or filled up. */
    at: number;
    /** The last one of the list goes with a bigger bang. */
    big: boolean;
  }
  let bubbles: Bubble[] = [];
  let clock = 0;
  let cheer = -99; // when they all jumped for joy
  const finger = { x: 0, y: 0, z: 140, row: -1, press: -1, until: 0, seen: false };
  const LONG_AGO = -99;

  interface Look {
    press: number[];
    jelly: number[];
    mark: number[];
    x: number;
    y: number;
  }
  function pose(i: number): Look {
    const bubble = bubbles[i]!;
    const s = clock - bubble.at;
    let air = 1, tick = 0, burst = 0, squash = 0, flutter = 0, leanX = 0, leanY = 0, x = 0, y = 0;
    if (bubble.done) {
      air = 1 - smooth(s, 0, 0.034);
      flutter = 1.5 * Math.exp(-s / 0.1) * Math.abs(Math.cos(2 * Math.PI * 8 * s)) * smooth(s, 0, 0.03);
      burst = s / (bubble.big ? 0.3 : 0.22);
      tick = smooth(s, 0.09, 0.24);
    } else {
      air = smooth(s, 0, 0.15);
      squash = 0.24 * ring(s - 0.08, 5.2, 0.13);
      leanX = 0.05 * ring(s - 0.075, 4.1, 0.16);
      tick = 1 - smooth(s, 0, 0.11);
    }
    // when one goes off, the whole sheet shakes like jelly
    bubbles.forEach((other, j) => {
      const n = Math.abs(i - j);
      const since = clock - other.at - n * 0.035;
      if (!other.done || since <= 0 || since > 1.4) return;
      const a = (other.big ? 2.1 : 1) * 0.62 ** n;
      if (n) {
        leanY += 0.085 * a * Math.sign(i - j) * ring(since, 5.6, 0.17);
        squash += 0.11 * a * ring(since, 6.3, 0.15);
        flutter += 0.55 * a * Math.exp(-since / 0.1) * Math.abs(Math.sin(2 * Math.PI * 7 * since));
      }
      y -= (n ? 7 : 13) * a * ring(since, 4.2, 0.11);
      x += (n ? 2 : 7) * a * ring(since, 5.2, 0.1);
    });
    const u = (clock - cheer - i * 0.075) / 0.3;
    if (u > 0 && u < 1) y -= 17 * Math.sin(Math.PI * u) * (1 - 0.25 * u);
    y += 3.5 * ring((u - 1) * 0.3, 6, 0.07);
    const fx = finger.x;
    const fy = finger.y - i * step;
    const press = clamp((86 - finger.z) / 66) * (1 - smooth(Math.hypot(fx, fy) / RADIUS, 0.35, 0.95)) * smooth(air, 0, 0.6);
    return {
      press: [press ? fx : 0, press ? fy : 0, press, clamp(air)],
      jelly: [leanX * air, leanY * air, squash * air, flutter * (1 - air)],
      mark: [tick, burst > 0 && burst < 1 ? burst : 0],
      x,
      y,
    };
  }

  // ---- the page: how big it is, and what colours are in it
  let unit = 1; // CSS pixels in a unit
  let step = 194; // units from one bubble to the next
  let sharpness = Math.min(window.devicePixelRatio || 1, 2);
  let detail = 1;
  const tickColor = read(options.color).light;
  let background = options.background;
  const findPage = () => (background ? read(background).light : behind(element));
  let page = findPage();
  let wantPage = page;
  const list = () => [...element.querySelectorAll<HTMLElement>("[data-row]")];
  let rows: HTMLElement[] = [];

  // ---- what it's drawn on
  const texture = () => {
    const t = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, t);
    for (const side of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, side, gl.CLAMP_TO_EDGE);
    return { t, buffer: gl.createFramebuffer()!, w: 0, h: 0 };
  };
  const [heights, film, picture] = [texture(), texture(), texture()];
  function size(target: typeof heights, format: number, w: number, h: number, soft: boolean) {
    if (target.w === w && target.h === h) return;
    Object.assign(target, { w, h });
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, target.t);
    gl.texImage2D(gl.TEXTURE_2D, 0, format, w, h, 0, format === gl.R32F ? gl.RED : gl.RGBA, gl.FLOAT, null);
    for (const way of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, way, soft ? gl.LINEAR : gl.NEAREST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.buffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, target.t, 0);
    lastHeights = "";
  }
  let lastHeights = "";
  let samples = 0; // how many looks at it since it last moved
  let looked = 0; // how many ever, so no two are the same
  let fresh = true; // the picture has nothing in it yet

  function place() {
    rows = list();
    if (!rows.length || !element.clientWidth) return;
    unit = parseFloat(getComputedStyle(element).fontSize) / EM;
    const [first, second] = [rows[0]!.offsetTop + rows[0]!.offsetHeight / 2, rows[1] ? rows[1].offsetTop - rows[0]!.offsetTop : 0];
    step = second ? second / unit : 194;
    const wide = (HALF * 2 + ROOM.left + ROOM.right) * unit;
    const high = ((rows.length - 1) * step + HALF * 2 + ROOM.top + ROOM.bottom) * unit;
    Object.assign(canvas.style, {
      left: `${-ROOM.left * unit}px`,
      top: `${first - (HALF + ROOM.top) * unit}px`,
      width: `${wide}px`,
      height: `${high}px`,
    });
    const [w, h] = [Math.max(1, Math.round(wide * sharpness)), Math.max(1, Math.round(high * sharpness))];
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    size(picture, gl.RGBA16F, w, h, false);
    detail = clamp(unit * sharpness * 1.25, 0.7, 1.8);
    const [fw, fh] = [Math.round((HALF + 4) * 2 * detail), Math.round(((HALF + 4) * 2 + (rows.length - 1) * step) * detail)];
    size(heights, gl.R32F, fw, fh, false);
    size(film, gl.RGBA16F, fw, fh, true);
    lastHeights = "";
    fresh = true;
  }

  // ---- drawing
  let shaders: ReturnType<typeof compile> | null = null;
  const triangle = () => gl.drawArrays(gl.TRIANGLES, 0, 3);
  const use = (s: Shader) => {
    gl.useProgram(s.program);
    gl.uniform4f(s.at("uSheet"), HALF, HALF, step, RADIUS);
    gl.uniform1f(s.at("uRows"), rows.length);
    gl.uniform1f(s.at("uDetail"), detail);
  };
  const show = (t: WebGLTexture) => {
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, t);
  };

  /** Draws the wrap as it is now, `more` looks at a time. Looks add up while nothing moves. */
  function draw(more: number) {
    if (!shaders || !rows.length || rows.length > MOST || bubbles.length !== rows.length) return;
    const looks = bubbles.map((_, i) => pose(i));
    gl.bindVertexArray(null);
    gl.disable(gl.BLEND);

    // 1. the film, when it moved
    let moved = false;
    let wave = [0, 0, 0, 0];
    bubbles.forEach((b, i) => {
      const s = clock - b.at;
      if (b.done && s >= 0 && s < 0.6) wave = [HALF, HALF + step * i, RADIUS + s * 1500, (b.big ? 7 : 4) * Math.exp(-s / 0.16) * smooth(s, 0, 0.03)];
    });
    const press = looks.flatMap((l) => l.press);
    const jelly = looks.flatMap((l) => l.jelly);
    const tip = [HALF + finger.x, HALF + finger.y, finger.z];
    const key = [press, jelly, wave, finger.z < 130 ? tip : 0].flat().map((v) => v.toFixed(3)).join();
    if (key !== lastHeights) {
      lastHeights = key;
      moved = true;
      gl.viewport(0, 0, heights.w, heights.h);
      gl.bindFramebuffer(gl.FRAMEBUFFER, heights.buffer);
      use(shaders.height);
      gl.uniform4fv(shaders.height.at("uPress"), press);
      gl.uniform4fv(shaders.height.at("uJelly"), jelly);
      gl.uniform4fv(shaders.height.at("uSnap"), wave);
      gl.uniform3fv(shaders.height.at("uFinger"), tip);
      triangle();
      gl.bindFramebuffer(gl.FRAMEBUFFER, film.buffer);
      use(shaders.facing);
      show(heights.t);
      triangle();
    }

    // 2. the picture. Moving it is a few looks per frame, and the rest come once it lies still
    const marks = looks.flatMap((l) => l.mark);
    const marked = marks.join();
    if (marked !== lastMarks) moved = true;
    lastMarks = marked;
    gl.viewport(0, 0, picture.w, picture.h);
    gl.bindFramebuffer(gl.FRAMEBUFFER, picture.buffer);
    if (fresh || (moved && still)) {
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
    }
    if (fresh || moved) samples = 0;
    const s = shaders.picture;
    use(s);
    show(film.t);
    gl.uniform4fv(s.at("uPress"), press);
    gl.uniform2fv(s.at("uMark"), marks);
    gl.uniform3fv(s.at("uPage"), page);
    gl.uniform3fv(s.at("uInk"), read(getComputedStyle(element).color).light);
    gl.uniform3fv(s.at("uTick"), tickColor);
    gl.uniform2f(s.at("uCorner"), -ROOM.left, -ROOM.top);
    gl.uniform3f(s.at("uScreen"), picture.w, picture.h, unit * sharpness);
    const keep = bubbles.some((b) => clock - b.at < 0.14) ? 0.25 : 0.62;
    gl.enable(gl.BLEND);
    for (let k = 0; k < more; k++) {
      // while it moves, what was there fades away instead of going at once: smoother, but a pop stays sharp
      gl.blendColor(0, 0, 0, moved && !k ? keep : 1);
      gl.blendFunc(gl.ONE, gl.CONSTANT_ALPHA);
      const at = (by: number, from: number) => (looked * by + from) % 1;
      gl.uniform4f(s.at("uSeed"), at(0.754877666, 0.5) - 0.5, at(0.569840291, 0.5) - 0.5, at(0.618034, 0.31), at(0.414214, 0.17));
      triangle();
      samples++;
      looked = (looked + 1) % 4096;
    }
    gl.disable(gl.BLEND);
    fresh = false;

    // 3. onto the page
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    use(shaders.ontoPage);
    show(picture.t);
    gl.uniform3fv(shaders.ontoPage.at("uPage"), page);
    triangle();

    // the words jump with their bubble, and the line under them twangs
    looks.forEach(({ x, y }, i) => {
      const words = rows[i]!.querySelector<HTMLElement>("[data-words]");
      const rule = rows[i]!.querySelector("path");
      const off = Math.abs(x) + Math.abs(y) > 0.05;
      const to = off ? `translate(${(x / EM).toFixed(4)}em,${(y / EM).toFixed(4)}em)` : "";
      if (words && words.style.transform !== to) words.style.transform = to;
      rule?.setAttribute("d", `M0 50Q50 ${(50 + (off ? clamp(y, -15, 9) * 2 * (100 / EM) : 0)).toFixed(2)} 100 50`);
    });
  }
  let lastMarks = "";

  // ---- the loop: runs while something moves, then a moment longer to get the picture clean, then sleeps
  const ENOUGH = 32;
  let frame = 0;
  let before = 0;
  let onScreen = true;
  let gone = false;

  // a slow device gets a softer picture rather than a slow one
  const softest = Math.min(sharpness, 0.9);
  let slow = 0;
  function keepPace(gap: number) {
    slow = gap > 0.024 ? slow + 1 : Math.max(0, slow - 0.5);
    if (slow < 8 || sharpness <= softest) return;
    slow = 0;
    sharpness = Math.max(softest, sharpness * 0.75);
    place();
  }

  const wantHeight = () => {
    if (finger.press >= 0) return 26;
    if (clock < finger.until) return 22;
    return finger.row >= 0 && !bubbles[finger.row]?.done ? 78 : 140;
  };
  const moving = () =>
    clock - Math.max(cheer, ...bubbles.map((b) => b.at)) < 1.6 + bubbles.length * 0.075 ||
    Math.abs(finger.z - wantHeight()) > 0.3 ||
    page.some((v, i) => Math.abs(v - wantPage[i]!) > 0.0005);

  function tick(now: number) {
    frame = 0;
    if (gone) return;
    const gap = Math.min((now - before) / 1000, 0.05);
    before = now;
    const was = moving();
    clock += gap;
    const to = wantHeight();
    finger.z += (to - finger.z) * (1 - Math.exp(-gap * (to < finger.z ? 32 : 13)));
    if (was) keepPace(gap);
    if (page !== wantPage) {
      const k = 1 - Math.exp(-gap * 7);
      const next = page.map((v, i) => mix(v, wantPage[i]!, k)) as Color;
      page = next.some((v, i) => Math.abs(v - wantPage[i]!) > 0.0005) ? next : wantPage;
      fresh = true;
    }
    draw(was ? 3 : 4);
    canvas.style.opacity = "1";
    if (onScreen && (moving() || samples < ENOUGH)) frame = requestAnimationFrame(tick);
  }
  function wake() {
    if (gone || !shaders) return;
    if (still) {
      clock += 60;
      page = wantPage;
      fresh = true;
      draw(ENOUGH);
    } else if (!frame && onScreen) {
      before = performance.now() - 16;
      frame = requestAnimationFrame(tick);
    }
  }

  // ---- fingers
  let pressing: ReturnType<typeof setTimeout> | undefined;
  let popped = false; // by this press
  let sliding = false;
  /** Which bubble is under the pointer, if any, and exactly where. */
  function under(event: PointerEvent) {
    const box = element.getBoundingClientRect();
    const first = rows[0];
    if (!first) return -1;
    const x = (event.clientX - box.left) / unit - HALF;
    // the bubbles stand up, so you touch them a little above where they're stuck
    const y = (event.clientY - box.top - first.offsetTop - first.offsetHeight / 2) / unit + 16;
    const row = Math.round(y / step);
    if (row < 0 || row >= rows.length || Math.hypot(x, y - row * step) > RADIUS * 1.1) return -1;
    if (finger.z > 125) Object.assign(finger, { x, y });
    finger.x = mix(finger.x, x, 0.7);
    finger.y = mix(finger.y, y, 0.7);
    return row;
  }
  function pop(row: number) {
    popped = true;
    finger.until = clock + 0.09;
    finger.press = -1;
    options.onPop(row);
  }
  function down(event: PointerEvent) {
    popped = sliding = false;
    if (event.button) return;
    const row = under(event);
    finger.row = row;
    if (row < 0 || bubbles[row]?.done) return;
    finger.press = row;
    // a mouse button is a push. A thumb may only want to scroll, so that waits for the click
    if (event.pointerType !== "touch") {
      popped = sliding = true;
      clearTimeout(pressing);
      pressing = setTimeout(() => pop(row), 70);
    }
    wake();
  }
  function move(event: PointerEvent) {
    if (event.pointerType === "touch") return;
    const row = under(event);
    if (sliding && !(event.buttons & 1)) sliding = false;
    // hold it down and run along the sheet: they all go
    if (sliding && row >= 0 && row !== finger.press && row !== finger.row && !bubbles[row]?.done) pop(row);
    finger.row = row;
    if (row >= 0 || finger.z < 130) wake();
  }
  function up() {
    if (finger.press >= 0 && !popped) finger.press = -1;
    sliding = false;
    wake();
  }
  function leave() {
    finger.row = -1;
    up();
  }
  if (!still) {
    element.addEventListener("pointerdown", down);
    element.addEventListener("pointermove", move);
    element.addEventListener("pointerleave", leave);
    element.addEventListener("pointercancel", leave);
    window.addEventListener("pointerup", up);
  }

  // ---- getting ready: only once it's nearly on the screen, and in the background
  let later = 0;
  const near = new IntersectionObserver(
    (entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      near.disconnect();
      const background_ = gl.getExtension("KHR_parallel_shader_compile");
      const made = compile(gl);
      const start = () => {
        if (background_ && Object.values(made).some(({ program }) => !gl.getProgramParameter(program, background_.COMPLETION_STATUS_KHR))) {
          later = window.setTimeout(start, 16);
          return;
        }
        shaders = made;
        place();
        wake();
      };
      start();
    },
    { rootMargin: "100%" },
  );
  near.observe(element);
  const watch = new IntersectionObserver(([entry]) => {
    onScreen = entry?.isIntersecting ?? true;
    if (onScreen) wake();
  });
  watch.observe(element);
  const resize = new ResizeObserver(() => {
    if (!shaders) return;
    place();
    if (!frame) draw(still ? ENOUGH : 4);
    wake();
  });
  resize.observe(element);
  element.appendChild(canvas);

  return {
    set(done) {
      const before_ = bubbles;
      bubbles = done.map((now, i) => {
        const old = before_[i];
        if (old && old.done === now) return old;
        return { done: now, at: old || before_.length ? clock : LONG_AGO, big: false };
      });
      const changed = bubbles.find((b, i) => b !== before_[i] && b.at === clock);
      if (changed) {
        // the last one goes with a bang, and then they all jump
        changed.big = changed.done && done.length > 1 && done.every(Boolean);
        cheer = changed.big ? clock + 0.7 : LONG_AGO;
      }
      if (bubbles.length !== rows.length && shaders) place();
      wake();
    },
    setBackground(to) {
      background = to;
      wantPage = findPage();
      wake();
    },
    poke(row) {
      clearTimeout(pressing);
      // a thumb is already deep in it
      if (still || finger.z < 50) return pop(row);
      Object.assign(finger, { x: 0, y: row * step, press: row });
      finger.z = Math.min(finger.z, 84);
      pressing = setTimeout(() => pop(row), 70);
      wake();
    },
    handled: () => popped,
    destroy() {
      gone = true;
      cancelAnimationFrame(frame);
      clearTimeout(pressing);
      clearTimeout(later);
      for (const watcher of [near, watch, resize]) watcher.disconnect();
      element.removeEventListener("pointerdown", down);
      element.removeEventListener("pointermove", move);
      element.removeEventListener("pointerleave", leave);
      element.removeEventListener("pointercancel", leave);
      window.removeEventListener("pointerup", up);
      canvas.remove();
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    },
  };
}
