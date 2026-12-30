import { CHANCE, Shader, WHOLE_CANVAS, attach, bind, chanceTexture, plate, type Size } from "./gl";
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
/** Each of the two passes that cast the wall is done in strips, one per frame, so that it never holds up the scroll. */
const STRIPS = 6;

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

/** First pass, the mould: small relief, distance to the edge of the letters and depth of the air bubbles. */
const MOULD = `#version 300 es
precision highp float;
precision highp int;
layout(location = 0) out vec4 o_mould;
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

void main() {
  vec2 p = vec2(gl_FragCoord.x, u_size.y - gl_FragCoord.y) / u_size.y;
  float d = texture(u_letters, p * vec2(u_size.y / u_size.x, 1.0)).r;
  // The edge of a cast is never perfect.
  d += (noise(p * 46.0) - 0.5) * 0.0016 + (noise(p * 120.0) - 0.5) * 0.0005;

  float patchy = smoothstep(0.38, 0.8, cloud(p * 2.6 + 20.0, 3));
  float hole = bubbles(p * 34.0, 0.08 + 0.30 * patchy) * 0.0085 + bubbles(p * 90.0 + 50.0, 0.12 + 0.34 * patchy) * 0.0036;

  float h = (cloud(p * 1.7, 3) - 0.5) * 0.0075;
  h += (cloud(p * 19.0, 4) - 0.5) * 0.00075;
  h += (noise(p * 430.0) - 0.5) * 0.00016;
  h -= hole;
  vec2 form = formwork(p);
  float open = 1.0 - standing(d);
  h -= open * smoothstep(0.0021, 0.0008, form.x + (noise(p * 160.0) - 0.5) * 0.0011) * 0.0042;
  h += open * smoothstep(0.012, 0.0, form.x) * (noise(p * 14.0) - 0.35) * 0.0016;
  h -= open * smoothstep(0.0118, 0.0092, form.y) * 0.013;
  o_mould = vec4(h, d, hole, 1.0);
}`;

/** Second pass, the cast: height, colour of the concrete, how much sky reaches it, distance to the letters, and slope. */
const CAST = `#version 300 es
precision highp float;
precision highp int;
uniform sampler2D u_mould;
layout(location = 0) out vec4 o_relief;
layout(location = 1) out vec4 o_slope;
${NOISE}

float height(ivec2 at) {
  vec4 m = texelFetch(u_mould, clamp(at, ivec2(0), ivec2(u_size) - 1), 0);
  return standing(m.g) * ${DEPTH.toFixed(3)} + m.r;
}

void main() {
  ivec2 at = ivec2(gl_FragCoord.xy);
  vec2 p = vec2(gl_FragCoord.x, u_size.y - gl_FragCoord.y) / u_size.y;
  vec4 mould = texelFetch(u_mould, at, 0);
  vec2 slope = vec2(height(at + ivec2(1, 0)) - height(at - ivec2(1, 0)), height(at - ivec2(0, 1)) - height(at + ivec2(0, 1))) * u_size.y * 0.5;
  float raised = standing(mould.g);
  vec2 form = formwork(p);
  float open = 1.0 - raised;

  float tone = 0.67 + (cloud(p * 1.3 + 3.0, 5) - 0.5) * 0.21 + (cloud(p * 9.0, 4) - 0.5) * 0.06 + (noise(p * 620.0) - 0.5) * 0.035;
  tone += raised * 0.035;
  tone -= smoothstep(0.00012, 0.0011, mould.b) * 0.20;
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
  float corner = 1.0 - open * smoothstep(-0.055, 0.0, mould.g) * 0.42;
  o_relief = vec4(raised * ${DEPTH.toFixed(3)} + mould.r, tone, corner, mould.g);
  o_slope = vec4(-slope, 0.0, 1.0);
}`;

/** Casts the wall and keeps what is needed to light it. */
export class Concrete {
  /** Height, colour of the concrete, how much sky reaches it and distance to the letters. */
  relief: WebGLTexture | null = null;
  slope: WebGLTexture | null = null;
  size: Size = { width: 0, height: 0 };
  private seen = 1;
  readonly chance: WebGLTexture;
  private readonly gl: WebGL2RenderingContext;
  private readonly mouldShader: Shader;
  private readonly castShader: Shader;
  private readonly mouldTarget: WebGLFramebuffer;
  private readonly castTarget: WebGLFramebuffer;
  private field: WebGLTexture | null = null;
  private mould: WebGLTexture | null = null;
  /** Grows each time a wall is asked for: only the last one is cast. */
  private order = 0;
  private measuring = false;
  private strip = 0;

  /** The relief needs textures with decimals, and not every browser can draw into them. */
  static possible(gl: WebGL2RenderingContext) {
    return !!(gl.getExtension("EXT_color_buffer_float") || gl.getExtension("EXT_color_buffer_half_float"));
  }

  constructor(gl: WebGL2RenderingContext) {
    this.gl = gl;
    this.mouldShader = new Shader(gl, WHOLE_CANVAS, MOULD);
    this.castShader = new Shader(gl, WHOLE_CANVAS, CAST);
    this.mouldTarget = gl.createFramebuffer()!;
    this.castTarget = gl.createFramebuffer()!;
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
    for (const old of [this.field, this.mould, this.relief, this.slope]) gl.deleteTexture(old);
    this.field = plate(gl, gl.LINEAR);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16F, sheet.width, sheet.height, 0, gl.RED, gl.FLOAT, field);
    this.mould = plate(gl, gl.NEAREST, size);
    this.relief = plate(gl, gl.LINEAR, size);
    this.slope = plate(gl, gl.NEAREST, size);
    attach(gl, this.mouldTarget, [this.mould]);
    attach(gl, this.castTarget, [this.relief, this.slope]);
    this.strip = 0;
  }

  /** Does the next strip. True when the whole wall is ready to be lit. */
  advance() {
    if (!this.mouldShader.ready || !this.castShader.ready || this.measuring || !this.relief) return false;
    if (this.strip >= STRIPS * 2) return true;
    const { gl, size: { width, height } } = this;
    const moulding = this.strip < STRIPS;
    const shader = moulding ? this.mouldShader : this.castShader;
    gl.bindFramebuffer(gl.FRAMEBUFFER, moulding ? this.mouldTarget : this.castTarget);
    gl.viewport(0, 0, width, height);
    shader.use();
    bind(gl, shader, "u_letters", this.field, 0);
    bind(gl, shader, "u_chance", this.chance, 1);
    if (!moulding) bind(gl, shader, "u_mould", this.mould, 2);
    gl.uniform2f(shader.at("u_size"), width, height);
    gl.uniform1f(shader.at("u_seen"), this.seen);
    const from = Math.floor((height * (this.strip % STRIPS)) / STRIPS);
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(0, from, width, Math.ceil(height / STRIPS) + 1);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disable(gl.SCISSOR_TEST);
    this.strip++;
    return this.strip >= STRIPS * 2;
  }
}
