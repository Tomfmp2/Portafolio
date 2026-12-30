import { CHANCE, Shader, attach, bind, chanceTexture, plate, type Size } from "./gl";
import { coverageOf, measureField } from "./measure-field";

/**
 * A wall of cast concrete, with or without a word standing out of it. It downloads nothing: the
 * grain, the air bubbles, the joints of the formwork and the letters are worked out once on the
 * graphics card, and the worlds that share the wall only have to light it.
 *
 * Lengths are fractions of the height of the stage; y grows downwards.
 */

/** How far the letters stand out of the wall. */
export const DEPTH = 0.034;
/** Panels of the formwork, how far the first one is cut by the edge, and where their tie holes are from each corner. */
export const PANEL = { width: 0.93, height: 0.62, cut: 0.18 };
const HOLE = { x: 0.15, y: 0.12 };
/** The field of the letters is smooth, so a fraction of the pixels is enough. */
const FIELD_SCALE = 0.5;
/** Each pass that casts the wall is done in strips, one per frame, so that it never holds up the scroll. */
const STRIPS = { mould: 6, stone: 6, slope: 2 };
/** The darkest that concrete can be. A graphics card that says less has drawn nothing. */
const DARKEST = 0.1;

/** Every tie hole of a wall of this aspect. For `seen`, see `Concrete.cast`. */
export function tieHoles(aspect: number, seen: number) {
  const holes: { x: number; y: number }[] = [];
  for (let column = 0; (column - PANEL.cut - 1) * PANEL.width * seen < aspect; column++) {
    for (let row = 0; row * PANEL.height * seen < 1; row++) {
      for (const x of [HOLE.x, PANEL.width - HOLE.x]) {
        for (const y of [HOLE.y, PANEL.height - HOLE.y]) holes.push({ x: ((column - PANEL.cut) * PANEL.width + x) * seen, y: (row * PANEL.height + y) * seen });
      }
    }
  }
  return holes.filter(({ x, y }) => x > 0 && x < aspect && y < 1);
}

/** 1 on top of the letters and 0 on the wall. The slope between them is wide enough in pixels not to show teeth. */
export const STANDING = `
float standing(float d) {
  float slope = max(0.0026, 2.8 / u_size.y);
  return smoothstep(-slope, slope, d);
}`;

/** Random numbers, and the clouds made with them. Reading them compiles in a moment; working them out took seconds. */
export const NOISE = `
uniform vec2 u_size;
uniform float u_seen;
uniform sampler2D u_letters;
uniform sampler2D u_chance;
vec4 chance(ivec2 cell) { return texelFetch(u_chance, cell & ${CHANCE - 1}, 0); }
float noise(vec2 p) {
  ivec2 i = ivec2(floor(p));
  vec2 f = fract(p);
  f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  vec4 a = chance(i), b = chance(i + ivec2(1, 0)), c = chance(i + ivec2(0, 1)), d = chance(i + ivec2(1, 1));
  return mix(mix(a.x, b.x, f.x), mix(c.x, d.x, f.x), f.y);
}
float cloud(vec2 p, int octaves) {
  float sum = 0.0, weight = 0.5;
  for (int i = 0; i < octaves; i++) { sum += noise(p) * weight; p = mat2(1.6, 1.2, -1.2, 1.6) * p + 7.3; weight *= 0.5; }
  return sum / (1.0 - weight * 2.0);
}
/** Distance to the nearest joint of the formwork and to the nearest tie hole. */
vec2 formwork(vec2 p) {
  const vec2 PANEL = vec2(${PANEL.width}, ${PANEL.height});
  p /= u_seen;
  p.x += PANEL.x * ${PANEL.cut};
  vec2 cell = fract(p / PANEL) * PANEL;
  vec2 corner = min(cell, PANEL - cell);
  return vec2(min(corner.x, corner.y), length(corner - vec2(${HOLE.x}, ${HOLE.y}))) * u_seen;
}
${STANDING}`;

/** One of the strips: the rows between two, from 0 to 1. */
const STRIP = `#version 300 es
uniform vec2 u_rows;
void main() {
  vec2 corner = vec2(gl_VertexID % 2, gl_VertexID / 2);
  gl_Position = vec4(corner.x * 2.0 - 1.0, mix(u_rows.x, u_rows.y, corner.y) * 2.0 - 1.0, 0.0, 1.0);
}`;

const HEAD = `#version 300 es
precision highp float;
precision highp int;
precision mediump sampler2D;
${NOISE}
/** Bubbles of air caught against the formwork: many tiny ones and a few large. */
float bubbles(vec2 p, float amount) {
  ivec2 cell = ivec2(floor(p));
  float depth = 0.0;
  for (int i = 0; i < 9; i++) {
    ivec2 at = cell + ivec2(i % 3 - 1, i / 3 - 1);
    vec4 odds = chance(at + 97);
    float radius = 0.035 + 0.20 * pow(odds.w, 9.0);
    float hole = smoothstep(1.0, 0.45, length(vec2(at) + odds.xy - p) / radius) * radius;
    depth = max(depth, hole * step(odds.z, amount));
  }
  return depth;
}
float holes(vec2 p) {
  float patchy = smoothstep(0.38, 0.8, cloud(p * 2.6 + 20.0, 3));
  return bubbles(p * 34.0, 0.08 + 0.30 * patchy) * 0.0085 + bubbles(p * 90.0 + 50.0, 0.12 + 0.34 * patchy) * 0.0036;
}
vec2 here() { return vec2(gl_FragCoord.x, u_size.y - gl_FragCoord.y) / u_size.y; }
`;

/** First pass, the mould: small relief, and distance to the edge of the letters. */
const MOULD = `${HEAD}
out vec4 o_relief;
void main() {
  vec2 p = here();
  float d = texture(u_letters, p * vec2(u_size.y / u_size.x, 1.0)).r;
  // The edge of a cast is never perfect.
  d += (noise(p * 46.0) - 0.5) * 0.0016 + (noise(p * 120.0) - 0.5) * 0.0005;

  float h = (cloud(p * 1.7, 3) - 0.5) * 0.0075;
  h += (cloud(p * 19.0, 4) - 0.5) * 0.00075;
  h += (noise(p * 430.0) - 0.5) * 0.00016;
  h -= holes(p);
  vec2 form = formwork(p);
  float open = 1.0 - standing(d);
  h -= open * smoothstep(0.0021, 0.0008, form.x + (noise(p * 160.0) - 0.5) * 0.0011) * 0.0042;
  h += open * smoothstep(0.012, 0.0, form.x) * (noise(p * 14.0) - 0.35) * 0.0016;
  h -= open * smoothstep(0.0118, 0.0092, form.y) * 0.013;
  o_relief = vec4(h, d, 0.0, 1.0);
}`;

/** Second pass, the stone: colour of the concrete, and how much sky reaches it. */
const STONE = `${HEAD}
uniform sampler2D u_relief;
out vec4 o_stone;
void main() {
  vec2 p = here();
  float d = texelFetch(u_relief, ivec2(gl_FragCoord.xy), 0).g;
  float raised = standing(d), open = 1.0 - raised;
  vec2 form = formwork(p);

  float tone = 0.67 + (cloud(p * 1.3 + 3.0, 5) - 0.5) * 0.21 + (cloud(p * 9.0, 4) - 0.5) * 0.06 + (noise(p * 620.0) - 0.5) * 0.035;
  tone += raised * 0.035;
  tone -= smoothstep(0.00012, 0.0011, holes(p)) * 0.20;
  // Rain leaves its marks under every edge that stops it.
  float drip = smoothstep(0.42, 0.85, noise(vec2(p.x * 62.0, p.y * 1.1)) * 0.65 + noise(vec2(p.x * 210.0, p.y * 2.6)) * 0.35);
  float below = 0.0;
  for (int i = 1; i <= 8; i++) {
    float above = texture(u_letters, (p - vec2(0.0, float(i) * 0.02)) * vec2(u_size.y / u_size.x, 1.0)).r;
    below = max(below, smoothstep(-0.002, 0.004, above) * (1.0 - float(i) / 9.0));
  }
  tone -= open * below * drip * 0.17;
  tone -= open * smoothstep(0.02, 0.0, form.x) * 0.035 * noise(p * 11.0);
  tone -= open * smoothstep(0.0125, 0.0085, form.y) * 0.16;

  // Corners get less of the sky.
  float corner = 1.0 - open * smoothstep(-0.055, 0.0, d) * 0.42;
  o_stone = vec4(tone, corner, 0.0, 1.0);
}`;

/** Third pass, the slope of the wall with its letters. */
const SLOPE = `#version 300 es
precision highp float;
precision highp int;
precision mediump sampler2D;
uniform vec2 u_size;
uniform sampler2D u_relief;
out vec4 o_slope;
${STANDING}
float height(ivec2 at) {
  vec2 wall = texelFetch(u_relief, clamp(at, ivec2(0), ivec2(u_size) - 1), 0).rg;
  return standing(wall.g) * ${DEPTH.toFixed(3)} + wall.r;
}
void main() {
  ivec2 at = ivec2(gl_FragCoord.xy);
  vec2 slope = vec2(height(at + ivec2(1, 0)) - height(at - ivec2(1, 0)), height(at - ivec2(0, 1)) - height(at + ivec2(0, 1))) * u_size.y * 0.5;
  o_slope = vec4(-slope, 0.0, 1.0);
}`;

type Pass = keyof typeof STRIPS;
const PASSES = Object.keys(STRIPS) as Pass[];

/**
 * Casts the wall and keeps what is needed to light it, two numbers in each texture. There are graphics cards in phones
 * that say they can draw four numbers with decimals, or on several textures at once, and leave them empty.
 */
export class Concrete {
  /** Height of the wall without its letters, and distance to them. */
  relief: WebGLTexture | null = null;
  /** Colour of the concrete, and how much sky reaches it. */
  stone: WebGLTexture | null = null;
  slope: WebGLTexture | null = null;
  size: Size = { width: 0, height: 0 };
  private seen = 1;
  readonly chance: WebGLTexture;
  private readonly gl: WebGL2RenderingContext;
  private readonly shaders: Record<Pass, Shader>;
  private readonly target: WebGLFramebuffer;
  private field: WebGLTexture | null = null;
  /** Grows each time a wall is asked for: only the last one is cast. */
  private order = 0;
  private measuring = false;
  /** The strips that are left. */
  private work: { pass: Pass; from: number; to: number }[] = [];

  /** The relief needs textures with decimals, and not every browser can draw into them. */
  static possible(gl: WebGL2RenderingContext) {
    return !!(gl.getExtension("EXT_color_buffer_float") || gl.getExtension("EXT_color_buffer_half_float"));
  }

  constructor(gl: WebGL2RenderingContext) {
    this.gl = gl;
    this.shaders = { mould: new Shader(gl, STRIP, MOULD), stone: new Shader(gl, STRIP, STONE), slope: new Shader(gl, STRIP, SLOPE) };
    this.target = gl.createFramebuffer()!;
    this.chance = chanceTexture(gl);
  }

  /**
   * Starts to cast a wall of this size. `seen` is the part of its height that the bars of a phone never cover: the formwork is
   * made for it, so that its joint is over the text whether they are there or not. `draw` paints the word in black on the canvas
   * it is given; without it the wall is bare.
   */
  cast(size: Size, seen: number, draw?: (pen: CanvasRenderingContext2D, width: number, height: number) => void) {
    const order = ++this.order;
    this.seen = seen;
    if (!draw) {
      this.measuring = false;
      return this.prepare(size, { width: 1, height: 1 }, new Float32Array([-1]));
    }
    const sheet = document.createElement("canvas");
    sheet.width = Math.round(size.width * FIELD_SCALE);
    sheet.height = Math.round(size.height * FIELD_SCALE);
    const pen = sheet.getContext("2d", { willReadFrequently: true })!;
    draw(pen, sheet.width, sheet.height);
    this.measuring = true;
    void measureField(coverageOf(pen)).then((field) => {
      if (order !== this.order) return;
      this.measuring = false;
      this.prepare(size, sheet, field);
    });
  }

  /** What is still being measured will not be cast. */
  dispose() {
    this.order++;
  }

  private prepare(size: Size, sheet: Size, field: Float32Array) {
    const { gl } = this;
    this.size = size;
    for (const old of [this.field, this.relief, this.stone, this.slope]) gl.deleteTexture(old);
    this.field = plate(gl, gl.LINEAR);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16F, sheet.width, sheet.height, 0, gl.RED, gl.FLOAT, field);
    this.relief = plate(gl, gl.LINEAR, size, gl.RG16F);
    this.stone = plate(gl, gl.LINEAR, size, gl.RG16F);
    this.slope = plate(gl, gl.LINEAR, size, gl.RG16F);
    this.work = PASSES.flatMap((pass) => Array.from({ length: STRIPS[pass] }, (_, i) => ({ pass, from: Math.round((size.height * i) / STRIPS[pass]), to: Math.round((size.height * (i + 1)) / STRIPS[pass]) })));
  }

  /** Does the next strip. True when the whole wall is ready to be lit. */
  advance() {
    const { gl, shaders, relief, stone, slope, size: { width, height } } = this;
    // All of them are asked: that is what sets them going.
    const ready = PASSES.filter((pass) => shaders[pass].ready).length === PASSES.length;
    if (!ready || this.measuring || !relief) return false;
    const strip = this.work.shift();
    if (!strip) return true;
    const { pass, from, to } = strip;
    const shader = shaders[pass];
    attach(gl, this.target, { mould: relief, stone: stone!, slope: slope! }[pass]);
    gl.viewport(0, 0, width, height);
    shader.use();
    if (pass !== "slope") {
      bind(gl, shader, "u_letters", this.field, 0);
      bind(gl, shader, "u_chance", this.chance, 1);
      gl.uniform1f(shader.at("u_seen"), this.seen);
    }
    if (pass !== "mould") bind(gl, shader, "u_relief", relief, 2);
    gl.uniform2f(shader.at("u_size"), width, height);
    gl.uniform2f(shader.at("u_rows"), from / height, to / height);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    if (!this.work.length) this.check();
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return !this.work.length;
  }

  /** Looks at the wall once: it is better printed than black. */
  private check() {
    const { gl, size: { width, height } } = this;
    const stone = new Float32Array(4);
    attach(gl, this.target, this.stone!);
    gl.getError();
    gl.readPixels(Math.floor(width / 2), Math.floor(height / 2), 1, 1, gl.RGBA, gl.FLOAT, stone);
    // One that cannot be asked says nothing about the wall.
    if (gl.getError() || gl.isContextLost() || stone[0] > DARKEST) return;
    throw new Error("concrete: this graphics card has not drawn it");
  }
}
