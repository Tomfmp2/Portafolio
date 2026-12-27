import { CHANCE, Shader, WHOLE_CANVAS, chanceTexture } from "@/lib/gl";
import { coverageOf, measureField } from "@/lib/measure-field";

/**
 * A wall of cast concrete with a word standing out of it, lit in real time.
 * It downloads nothing: the relief is computed once on the graphics card (the
 * grain, the air bubbles, the joints of the formwork, the letters) and every
 * frame only walks that relief to find what is in shadow.
 *
 * Lengths are fractions of the height of the stage; y grows downwards.
 */

export interface Light {
  /** Direction to the sun, from the wall. */
  sun: readonly [number, number, number];
  sunColour: readonly [number, number, number];
  sky: readonly [number, number, number];
  /** Where the orb floats, its size and how lit it is, from 0 to 1. */
  orb: { x: number; y: number; radius: number; power: number };
  seconds: number;
  /** From 0 to 1: how finely the shadows are searched for. */
  detail: number;
}

/** How far the letters stand out of the wall. */
const DEPTH = 0.034;
/** The field of the letters is smooth, so a fraction of the pixels is enough. */
const FIELD_SCALE = 0.5;
/** Each of the two passes that cast the wall is done in strips, one per frame, so that it never holds up the scroll. */
const STRIPS = 6;
/** Steps towards each light at full detail: among the letters, and in the grain of the concrete. */
const STEPS = { letters: 26, grain: 6 };

/** How much the film leans when it comes off, for each unit of aspect, and the radius of its fold. */
const LEAN = 0.34;
const CURL = { from: 0.05, to: 0.12 };

/** 1 on top of the letters and 0 on the wall. The slope between them is wide enough in pixels not to show teeth. */
const STANDING = `
float standing(float d) {
  float slope = max(0.0026, 2.8 / u_size.y);
  return smoothstep(-slope, slope, d);
}`;

/** Random numbers, and the clouds made with them. Reading them compiles in a moment; working them out took seconds. */
const NOISE = `
uniform vec2 u_size;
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
  const vec2 PANEL = vec2(0.93, 0.62);
  p.x += PANEL.x * 0.18;
  vec2 cell = fract(p / PANEL) * PANEL;
  vec2 corner = min(cell, PANEL - cell);
  return vec2(min(corner.x, corner.y), length(corner - vec2(0.15, 0.12)));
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

const LIGHT = `#version 300 es
precision highp float;
uniform vec2 u_size;
uniform sampler2D u_relief;
uniform sampler2D u_slope;
uniform vec3 u_sun;
uniform vec3 u_sunColour;
uniform vec3 u_sky;
uniform vec4 u_orb;
uniform float u_seconds;
uniform ivec2 u_steps;
out vec4 o_colour;

const float DEPTH = ${DEPTH.toFixed(4)};
const vec3 RED = vec3(1.0, 0.044, 0.107), ORANGE = vec3(1.0, 0.195, 0.010), AMBER = vec3(1.0, 0.584, 0.074), PINK = vec3(1.0, 0.275, 0.440);

${STANDING}
vec4 relief(vec2 p) { return textureLod(u_relief, vec2(p.x * u_size.y / u_size.x, 1.0 - p.y), 0.0); }
/** Height without the letters. */
float grain(vec4 wall) { return wall.r - standing(wall.a) * DEPTH; }

/**
 * How much of a light reaches a point. \`run\` is how far the ray travels along the
 * wall for each unit that it rises, and \`size\` how large the light looks from there.
 */
float lit(vec2 p, vec4 wall, vec2 run, float size) {
  float fine = 1.0, own = grain(wall);
  // Holes and grain: a short climb, in fixed steps.
  for (int i = 1; i <= u_steps.y; i++) {
    float up = 0.013 * float(i * i) / float(u_steps.y * u_steps.y);
    fine = min(fine, 1.0 - smoothstep(0.0, 0.0012 + 0.2 * up, grain(relief(p + run * up)) - own - up));
  }
  // Nothing is taller than the letters, so nothing darkens the top of one.
  float top = standing(wall.a);
  if (top > 0.99) return fine;
  // Letters: each step is as long as the distance to the nearest one, until the ray flies over them.
  float open = fine, slant = max(length(run), 1e-4), t = 0.0015;
  vec2 way = run / slant;
  // Where the ray is, how far beside the letters and how far above them.
  vec3 last = vec3(0.0, -wall.a, own - DEPTH);
  for (int i = 0; i < u_steps.x && open > 0.0; i++) {
    vec3 now = vec3(t, -relief(p + way * t).a, own + t / slant - DEPTH);
    open = min(open, 0.5 + 0.5 * max(now.y, now.z) / (size * t + 0.0006));
    // It is closest to a letter when it stops being beside it and goes over it, and that is hardly ever on a step.
    float was = last.y - last.z, is = now.y - now.z;
    if (was * is < 0.0) {
      vec3 closest = mix(last, now, was / (was - is));
      open = min(open, 0.5 + 0.5 * closest.z / (size * closest.x + 0.0006));
    }
    if (now.z > size * t) break;
    last = now;
    t += clamp(abs(now.y) * 0.9, 0.002 + t * 0.08, 0.12);
  }
  return mix(smoothstep(0.0, 1.0, clamp(open, 0.0, 1.0)), fine, top);
}

void main() {
  vec2 uv = gl_FragCoord.xy / u_size;
  vec2 p = vec2(gl_FragCoord.x, u_size.y - gl_FragCoord.y) / u_size.y;
  vec4 wall = texelFetch(u_relief, ivec2(gl_FragCoord.xy), 0);
  vec3 n = normalize(vec3(texelFetch(u_slope, ivec2(gl_FragCoord.xy), 0).xy, 1.0));
  float h = wall.r;
  vec3 albedo = pow(vec3(wall.g) * vec3(1.0, 0.988, 0.966), vec3(2.2));

  vec3 light = u_sky * wall.b * (0.75 + 0.25 * n.z);
  if (u_sunColour.r > 0.003) {
    float facing = max(dot(n, u_sun), 0.0);
    if (facing > 0.0) light += u_sunColour * facing * lit(p, wall, u_sun.xy / u_sun.z, 0.035);
  }

  vec2 away = p - u_orb.xy;
  float d = length(away) / u_orb.z;
  if (u_orb.w > 0.003) {
    float z = u_orb.z * 1.25;
    vec3 to = vec3(-away, z - h);
    float reach = length(to);
    vec3 dir = to / reach;
    float open = lit(p, wall, to.xy / to.z, 0.16);
    // Two sources, one on each side of the ball, so the shadows have colour of their own.
    vec2 lean = vec2(0.7, -0.6) * u_orb.z;
    vec3 warm = normalize(vec3(to.xy + lean, to.z)), cold = normalize(vec3(to.xy - lean, to.z));
    float fall = 1.0 / (1.0 + pow(reach / 0.34, 2.0) * 2.6);
    light += u_orb.w * fall * open * (mix(ORANGE, AMBER, 0.55) * max(dot(n, warm), 0.0) * 3.1 + mix(RED, PINK, 0.45) * max(dot(n, cold), 0.0) * 1.7);
    light += u_orb.w * fall * vec3(1.0, 0.30, 0.10) * 0.10 * wall.b;
  }
  vec3 colour = albedo * light;

  // The orb of the product: diffuse gradients that turn, with a blurred edge, like a light and not a disc.
  if (u_orb.w > 0.003 && d < 5.0) {
    float turn = u_seconds * 0.35;
    vec2 q = mat2(cos(turn), -sin(turn), sin(turn), cos(turn)) * away / u_orb.z;
    vec3 body = mix(ORANGE, AMBER, smoothstep(1.25, 0.0, length(q - vec2(0.55, -0.5))));
    body = mix(body, RED, smoothstep(1.2, 0.1, length(q - vec2(-0.55, 0.62))) * 0.85);
    body = mix(body, PINK, smoothstep(0.85, 0.0, length(q - vec2(-0.75, -0.2))) * 0.6);
    colour = mix(colour, body * 1.05, (1.0 - smoothstep(0.70, 1.0, d)) * u_orb.w);
    colour += (PINK * 0.10 + AMBER * 0.07) * exp(-d * 1.55) * u_orb.w;
  }

  colour = colour / (1.0 + max(max(colour.r, colour.g), colour.b) * 0.16);
  // A little noise, so that the soft light does not show bands.
  float dither = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  o_colour = vec4(pow(colour, vec3(1.0 / 2.2)) + (dither - 0.5) / 200.0, 1.0);
}`;

/**
 * The film that has kept the concrete damp since the last world: it comes off from a corner and
 * folds back over itself. What is still stuck to the wall is left transparent, because it is the
 * last world itself; only the wall that has been uncovered and the back of the film are drawn.
 */
const FILM = `#version 300 es
precision highp float;
precision highp int;
uniform sampler2D u_lit;
/** The way in which the film comes off, how far it has gone and the radius of the fold. */
uniform vec4 u_fold;
out vec4 o_colour;
${NOISE}
const float HALF_TURN = 3.14159265;
const vec3 BACK = vec3(0.88, 0.056, 0.005), SUN = vec3(-0.47, -0.55, 0.69);

/** How far out of the film a point is. It ends past the corner of the stage: enough for its tip to be seen as soon as it comes off. */
float outside(vec2 p) {
  vec2 d = p - vec2(u_size.x / u_size.y, 1.0) - 0.20;
  return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
}

vec3 film(vec3 n, float lift) {
  vec3 mirrored = reflect(vec3(0.0, 0.0, -1.0), n);
  float window_ = smoothstep(0.70, 0.93, dot(mirrored, normalize(vec3(-0.55, -0.62, 0.62))));
  float wall = smoothstep(-0.2, 1.0, dot(mirrored, normalize(vec3(0.75, 0.55, 0.2))));
  vec3 colour = BACK * (0.26 + 1.05 * max(dot(n, SUN), 0.0) * lift);
  colour += vec3(1.0, 0.90, 0.78) * (window_ * 0.70 + 0.012) * lift;
  return colour + vec3(0.60, 0.30, 0.14) * wall * wall * 0.10 + vec3(0.9, 0.5, 0.3) * pow(1.0 - n.z, 4.0) * 0.08;
}

void main() {
  vec2 p = vec2(gl_FragCoord.x, u_size.y - gl_FragCoord.y) / u_size.y;
  vec2 way = u_fold.xy, from = p - vec2(u_size.x / u_size.y, 1.0);
  float curl = u_fold.w, pixel = 1.0 / u_size.y;
  // Something so light never folds along a straight line.
  float along = dot(from, vec2(-way.y, way.x));
  float ahead = dot(from, way) - u_fold.z - 0.022 * sin(along * 3.7 + u_fold.z * 4.0) - 0.008 * sin(along * 11.0 - u_fold.z * 9.0);

  // The wall, in the shade of the film until it is far enough.
  float gap = max(-ahead - curl, 0.0);
  float shade = mix(0.30, 1.0, smoothstep(curl * 0.4, curl * 2.8, gap)) * (1.0 - 0.6 * exp(-gap / (curl * 0.25)));
  o_colour = vec4(texelFetch(u_lit, ivec2(gl_FragCoord.xy), 0).rgb * pow(shade, 1.0 / 2.2), 1.0) * step(ahead, 0.0);
  if (ahead < -curl - pixel) return;

  // The point of the film that is seen here, once it is unrolled.
  float over = clamp(-ahead / curl, 0.0, 1.0);
  float unrolled = ahead < 0.0 ? curl * (HALF_TURN - asin(over)) : HALF_TURN * curl + ahead;
  vec2 at = p - way * (ahead + unrolled);
  float beyond = outside(at);
  if (ahead > 0.0) o_colour = vec4(0.0, 0.0, 0.0, 0.42 * exp(-max(beyond, 0.0) / 0.045));
  if (beyond > pixel) return;

  vec3 n = vec3(-way * over, sqrt(1.0 - over * over));
  const float STEP = 0.02;
  float here = cloud(at * 5.0 + 9.0, 2);
  vec2 wrinkles = vec2(cloud(at * 5.0 + vec2(STEP * 5.0, 0.0) + 9.0, 2), cloud(at * 5.0 + vec2(0.0, STEP * 5.0) + 9.0, 2)) - here;
  // It bends again next to its edge, that hangs loose.
  n = normalize(n + vec3(wrinkles * 1.5 - way * 0.45 * exp(beyond / 0.07), 0.0));
  vec3 colour = film(n, mix(0.62, 1.0, smoothstep(0.0, curl * 1.4, ahead + curl)));
  colour += vec3(1.0, 0.42, 0.16) * exp(-abs(beyond) / (pixel * 1.6)) * 0.35;
  float cover = smoothstep(pixel, -pixel, beyond) * smoothstep(-curl - pixel, -curl + pixel, ahead);
  float grain = noise(gl_FragCoord.xy * 0.7) - 0.5;
  o_colour = mix(o_colour, vec4(pow(colour, vec3(1.0 / 2.2)) + grain / 120.0, 1.0), cover);
}`;

export class Wall {
  private readonly gl: WebGL2RenderingContext;
  private readonly mouldShader: Shader;
  private readonly castShader: Shader;
  private readonly lightShader: Shader;
  private readonly filmShader: Shader;
  private readonly chance: WebGLTexture;
  private readonly mouldTarget: WebGLFramebuffer;
  private readonly castTarget: WebGLFramebuffer;
  private readonly litTarget: WebGLFramebuffer;
  private field: WebGLTexture | null = null;
  private mould: WebGLTexture | null = null;
  private relief: WebGLTexture | null = null;
  private slope: WebGLTexture | null = null;
  private lit: WebGLTexture | null = null;
  private size = { width: 0, height: 0 };
  /** Grows each time a wall is asked for: only the last one is cast. */
  private order = 0;
  private measuring = false;
  private strip = 0;

  /** Null when the browser cannot draw into textures with decimals, which the relief needs. */
  static create(canvas: HTMLCanvasElement) {
    const gl = canvas.getContext("webgl2", { antialias: false, depth: false, powerPreference: "high-performance" });
    if (!gl || !(gl.getExtension("EXT_color_buffer_float") || gl.getExtension("EXT_color_buffer_half_float"))) return null;
    return new Wall(gl);
  }

  private constructor(gl: WebGL2RenderingContext) {
    this.gl = gl;
    this.mouldShader = new Shader(gl, WHOLE_CANVAS, MOULD);
    this.castShader = new Shader(gl, WHOLE_CANVAS, CAST);
    this.lightShader = new Shader(gl, WHOLE_CANVAS, LIGHT);
    this.filmShader = new Shader(gl, WHOLE_CANVAS, FILM);
    this.mouldTarget = gl.createFramebuffer()!;
    this.castTarget = gl.createFramebuffer()!;
    this.litTarget = gl.createFramebuffer()!;
    gl.bindVertexArray(gl.createVertexArray());
    this.chance = chanceTexture(gl);
  }

  /**
   * Starts to cast a wall of this size. `draw` paints the word in black on the canvas it is given.
   * Meanwhile the last wall that was lit is still on the canvas.
   */
  cast(width: number, height: number, draw: (pen: CanvasRenderingContext2D, width: number, height: number) => void) {
    const sheet = document.createElement("canvas");
    sheet.width = Math.round(width * FIELD_SCALE);
    sheet.height = Math.round(height * FIELD_SCALE);
    const pen = sheet.getContext("2d", { willReadFrequently: true })!;
    draw(pen, sheet.width, sheet.height);
    const order = ++this.order;
    this.measuring = true;
    void measureField(coverageOf(pen)).then((field) => {
      if (order !== this.order) return;
      this.measuring = false;
      this.prepare({ width, height }, sheet, field);
    });
  }

  /** What is still being measured will not be cast. */
  dispose() {
    this.order++;
  }

  private prepare(size: { width: number; height: number }, sheet: HTMLCanvasElement, field: Float32Array) {
    const { gl } = this;
    this.size = size;
    for (const old of [this.field, this.mould, this.relief, this.slope, this.lit]) gl.deleteTexture(old);
    this.field = this.texture(gl.LINEAR);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16F, sheet.width, sheet.height, 0, gl.RED, gl.FLOAT, field);
    const plate = (filter: number, format: number = gl.RGBA16F) => {
      const texture = this.texture(filter);
      gl.texStorage2D(gl.TEXTURE_2D, 1, format, size.width, size.height);
      return texture;
    };
    this.mould = plate(gl.NEAREST);
    this.relief = plate(gl.LINEAR);
    this.slope = plate(gl.NEAREST);
    this.lit = plate(gl.NEAREST, gl.RGBA8);
    this.attach(this.mouldTarget, [this.mould]);
    this.attach(this.castTarget, [this.relief, this.slope]);
    this.attach(this.litTarget, [this.lit]);
    this.strip = 0;
  }

  /** Does the next strip. True when the whole wall is ready to be lit. */
  advance() {
    if (this.measuring || !this.relief || !this.mouldShader.ready || !this.castShader.ready || !this.lightShader.ready || !this.filmShader.ready) return false;
    if (this.strip >= STRIPS * 2) return true;
    const { gl, size: { width, height } } = this;
    const moulding = this.strip < STRIPS;
    const shader = moulding ? this.mouldShader : this.castShader;
    gl.bindFramebuffer(gl.FRAMEBUFFER, moulding ? this.mouldTarget : this.castTarget);
    gl.viewport(0, 0, width, height);
    shader.use();
    this.bind(shader, "u_letters", this.field, 0);
    this.bind(shader, "u_chance", this.chance, 1);
    if (!moulding) this.bind(shader, "u_mould", this.mould, 2);
    gl.uniform2f(shader.at("u_size"), width, height);
    const from = Math.floor((height * (this.strip % STRIPS)) / STRIPS);
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(0, from, width, Math.ceil(height / STRIPS) + 1);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disable(gl.SCISSOR_TEST);
    this.strip++;
    return this.strip >= STRIPS * 2;
  }

  /** Lights the wall. While it is under the film, what is seen is up to `peel`. */
  light({ sun, sunColour, sky, orb, seconds, detail }: Light, covered: boolean) {
    const { gl, lightShader: shader, size: { width, height } } = this;
    if (gl.canvas.width !== width || gl.canvas.height !== height) Object.assign(gl.canvas, { width, height });
    gl.bindFramebuffer(gl.FRAMEBUFFER, covered ? this.litTarget : null);
    gl.viewport(0, 0, width, height);
    shader.use();
    this.bind(shader, "u_relief", this.relief, 0);
    this.bind(shader, "u_slope", this.slope, 1);
    gl.uniform2f(shader.at("u_size"), width, height);
    gl.uniform3fv(shader.at("u_sun"), sun);
    gl.uniform3fv(shader.at("u_sunColour"), sunColour);
    gl.uniform3fv(shader.at("u_sky"), sky);
    gl.uniform4f(shader.at("u_orb"), orb.x, orb.y, orb.radius, orb.power);
    gl.uniform1f(shader.at("u_seconds"), seconds);
    gl.uniform2i(shader.at("u_steps"), Math.ceil(STEPS.letters * detail), Math.ceil(STEPS.grain * detail));
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  /** Draws the last light with part of the film still on the wall: from 0, all of it, to 1. */
  peel(progress: number) {
    const { gl, filmShader: shader, size: { width, height } } = this;
    const aspect = width / height, lean = Math.atan(aspect * LEAN);
    const curl = CURL.from + (CURL.to - CURL.from) * progress;
    const end = aspect * Math.sin(lean) + Math.cos(lean) + curl * 1.4;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, width, height);
    shader.use();
    this.bind(shader, "u_lit", this.lit, 0);
    this.bind(shader, "u_chance", this.chance, 1);
    gl.uniform2f(shader.at("u_size"), width, height);
    gl.uniform4f(shader.at("u_fold"), -Math.sin(lean), -Math.cos(lean), -curl * 1.4 + (end + curl * 1.4) * progress ** 1.12, curl);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  private attach(target: WebGLFramebuffer, textures: WebGLTexture[]) {
    const { gl } = this;
    gl.bindFramebuffer(gl.FRAMEBUFFER, target);
    textures.forEach((texture, i) => gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, texture, 0));
    gl.drawBuffers(textures.map((_, i) => gl.COLOR_ATTACHMENT0 + i));
  }

  private texture(filter: number) {
    const { gl } = this;
    const texture = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, texture);
    for (const [name, value] of [[gl.TEXTURE_MIN_FILTER, filter], [gl.TEXTURE_MAG_FILTER, filter], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, name, value);
    return texture;
  }

  private bind(shader: Shader, name: string, texture: WebGLTexture | null, unit: number) {
    const { gl } = this;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.uniform1i(shader.at(name), unit);
  }
}
