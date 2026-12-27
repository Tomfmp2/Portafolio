import { signedDistance } from "@/lib/distance-field";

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
/** The wall is cast in strips, one per frame, so that it never holds up the scroll. */
const STRIPS = 10;
/** Steps towards each light at full detail. */
const STEPS = { sun: 24, orb: 14 };

const VERTEX = `#version 300 es
void main() {
  gl_Position = vec4(vec2(gl_VertexID % 2, gl_VertexID / 2) * 4.0 - 1.0, 0.0, 1.0);
}`;

const CAST = `#version 300 es
precision highp float;
precision highp int;
uniform vec2 u_size;
uniform sampler2D u_letters;
layout(location = 0) out vec4 o_relief;
layout(location = 1) out vec4 o_normal;

uvec2 pcg(uvec2 v) {
  v = v * 1664525u + 1013904223u;
  v.x += v.y * 1664525u; v.y += v.x * 1664525u;
  v ^= v >> 16u;
  v.x += v.y * 1664525u; v.y += v.x * 1664525u;
  return v ^ (v >> 16u);
}
vec2 chance(ivec2 cell) { return vec2(pcg(uvec2(cell + 40000))) / 4294967295.0; }

float noise(vec2 p) {
  ivec2 i = ivec2(floor(p));
  vec2 f = fract(p);
  f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  return mix(mix(chance(i).x, chance(i + ivec2(1, 0)).x, f.x), mix(chance(i + ivec2(0, 1)).x, chance(i + ivec2(1, 1)).x, f.x), f.y);
}
float cloud(vec2 p, int octaves) {
  float sum = 0.0, weight = 0.5;
  for (int i = 0; i < octaves; i++) { sum += noise(p) * weight; p = mat2(1.6, 1.2, -1.2, 1.6) * p + 7.3; weight *= 0.5; }
  return sum / (1.0 - weight * 2.0);
}
/** Bubbles of air caught against the formwork: many tiny ones and a few large. */
float bubbles(vec2 p, float amount) {
  ivec2 cell = ivec2(floor(p));
  float depth = 0.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    ivec2 at = cell + ivec2(x, y);
    vec2 centre = chance(at), odds = chance(at + 911);
    if (odds.x > amount) continue;
    float radius = 0.035 + 0.20 * pow(odds.y, 9.0);
    depth = max(depth, smoothstep(1.0, 0.45, length(vec2(at) + centre - p) / radius) * radius);
  }
  return depth;
}

const float PANEL_W = 0.93, PANEL_H = 0.62;
/** Distance to the nearest joint of the formwork and to the nearest tie hole. */
vec2 formwork(vec2 p) {
  p.x += PANEL_W * 0.18;
  vec2 cell = fract(p / vec2(PANEL_W, PANEL_H)) * vec2(PANEL_W, PANEL_H);
  float joint = min(min(cell.x, PANEL_W - cell.x), min(cell.y, PANEL_H - cell.y));
  vec2 corner = vec2(min(cell.x, PANEL_W - cell.x), min(cell.y, PANEL_H - cell.y));
  return vec2(joint, length(corner - vec2(0.15, 0.12)));
}

float letters(vec2 p) {
  float d = texture(u_letters, p * vec2(u_size.y / u_size.x, 1.0)).r;
  // The edge of a cast is never perfect.
  return d + (noise(p * 46.0) - 0.5) * 0.0016 + (noise(p * 120.0) - 0.5) * 0.0005;
}
/** 1 on top of the letters and 0 on the wall. The slope between them is at least two pixels wide, or it would show teeth. */
float standing(vec2 p) {
  float slope = max(0.0026, 2.0 / u_size.y);
  return smoothstep(-slope, slope, letters(p));
}
float holes(vec2 p) {
  float patchy = smoothstep(0.38, 0.8, cloud(p * 2.6 + 20.0, 3));
  return bubbles(p * 34.0, 0.08 + 0.30 * patchy) * 0.0085 + bubbles(p * 90.0 + 50.0, 0.12 + 0.34 * patchy) * 0.0036;
}

float height(vec2 p) {
  float raised = standing(p);
  float h = raised * ${DEPTH.toFixed(3)};
  h += (cloud(p * 1.7, 3) - 0.5) * 0.0075;
  h += (cloud(p * 19.0, 4) - 0.5) * 0.00075;
  h += (noise(p * 430.0) - 0.5) * 0.00016;
  h -= holes(p);
  vec2 form = formwork(p);
  float open = 1.0 - raised;
  h -= open * smoothstep(0.0021, 0.0008, form.x + (noise(p * 160.0) - 0.5) * 0.0011) * 0.0042;
  h += open * smoothstep(0.012, 0.0, form.x) * (noise(p * 14.0) - 0.35) * 0.0016;
  h -= open * smoothstep(0.0118, 0.0092, form.y) * 0.013;
  return h;
}

void main() {
  vec2 p = vec2(gl_FragCoord.x, u_size.y - gl_FragCoord.y) / u_size.y;
  float e = 1.0 / u_size.y;
  float h = height(p);
  vec2 slope = vec2(height(p + vec2(e, 0.0)) - height(p - vec2(e, 0.0)), height(p + vec2(0.0, e)) - height(p - vec2(0.0, e))) / (2.0 * e);

  float d = letters(p);
  float raised = standing(p);
  vec2 form = formwork(p);
  float open = 1.0 - raised;

  float tone = 0.67 + (cloud(p * 1.3 + 3.0, 5) - 0.5) * 0.21 + (cloud(p * 9.0, 4) - 0.5) * 0.06 + (noise(p * 620.0) - 0.5) * 0.035;
  tone += raised * 0.035;
  tone -= smoothstep(0.00012, 0.0011, holes(p)) * 0.20;
  // Rain leaves its marks under every edge that stops it.
  float drip = smoothstep(0.42, 0.85, noise(vec2(p.x * 62.0, p.y * 1.1)) * 0.65 + noise(vec2(p.x * 210.0, p.y * 2.6)) * 0.35);
  float below = 0.0;
  for (int i = 1; i <= 8; i++) below = max(below, smoothstep(-0.002, 0.004, letters(p - vec2(0.0, float(i) * 0.02))) * (1.0 - float(i) / 9.0));
  tone -= open * below * drip * 0.17;
  tone -= open * smoothstep(0.02, 0.0, form.x) * 0.035 * noise(p * 11.0);
  tone -= open * smoothstep(0.0125, 0.0085, form.y) * 0.16;

  // Corners get less of the sky.
  float corner = 1.0 - open * smoothstep(-0.055, 0.0, d) * 0.42;
  o_relief = vec4(h, tone, corner, raised);
  o_normal = vec4(-slope, 0.0, 1.0);
}`;

const LIGHT = `#version 300 es
precision highp float;
uniform vec2 u_size;
uniform sampler2D u_relief;
uniform sampler2D u_normal;
uniform vec3 u_sun;
uniform vec3 u_sunColour;
uniform vec3 u_sky;
uniform vec4 u_orb;
uniform float u_seconds;
uniform ivec2 u_steps;
out vec4 o_colour;

const float TOP = ${(DEPTH + 0.004).toFixed(4)};
const vec3 RED = vec3(1.0, 0.044, 0.107), ORANGE = vec3(1.0, 0.195, 0.010), AMBER = vec3(1.0, 0.584, 0.074), PINK = vec3(1.0, 0.275, 0.440);

float relief(vec2 p) { return textureLod(u_relief, vec2(p.x * u_size.y / u_size.x, 1.0 - p.y), 0.0).r; }

/** How much of a light reaches a point: walks towards it through everything that is taller. */
float lit(vec2 p, float h, vec2 run, float rise, float softness, float jitter, int steps) {
  float open = 1.0;
  float climb = TOP - h;
  for (int i = 0; i < steps; i++) {
    float k = (float(i) + 0.3 + jitter * 0.5) / float(steps);
    float up = climb * k * k + 0.0004;
    float over = relief(p + run / rise * up) - h - up;
    open = min(open, 1.0 - smoothstep(0.0, softness * up + 0.0012, over));
    if (open < 0.01) break;
  }
  return open;
}

void main() {
  vec2 uv = gl_FragCoord.xy / u_size;
  vec2 p = vec2(gl_FragCoord.x, u_size.y - gl_FragCoord.y) / u_size.y;
  vec4 wall = texelFetch(u_relief, ivec2(gl_FragCoord.xy), 0);
  vec3 n = normalize(vec3(texelFetch(u_normal, ivec2(gl_FragCoord.xy), 0).xy, 1.0));
  float h = wall.r;
  float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  vec3 albedo = pow(vec3(wall.g) * vec3(1.0, 0.988, 0.966), vec3(2.2));

  vec3 light = u_sky * wall.b * (0.75 + 0.25 * n.z);
  if (u_sunColour.r > 0.003) {
    float facing = max(dot(n, u_sun), 0.0);
    if (facing > 0.0) light += u_sunColour * facing * lit(p, h, u_sun.xy, u_sun.z, 0.12, grain, u_steps.x);
  }

  vec2 away = p - u_orb.xy;
  float d = length(away) / u_orb.z;
  if (u_orb.w > 0.003) {
    float z = u_orb.z * 1.25;
    vec3 to = vec3(-away, z - h);
    float reach = length(to);
    vec3 dir = to / reach;
    float open = lit(p, h, to.xy, to.z, 0.55, grain, u_steps.y);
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
  o_colour = vec4(pow(colour, vec3(1.0 / 2.2)) + (grain - 0.5) / 200.0, 1.0);
}`;

export class Wall {
  private readonly gl: WebGL2RenderingContext;
  private readonly castProgram: WebGLProgram;
  private readonly lightProgram: WebGLProgram;
  private readonly uniforms = new Map<string, WebGLUniformLocation | null>();
  private readonly target: WebGLFramebuffer;
  private textures: WebGLTexture[] = [];
  private field: WebGLTexture | null = null;
  private size = { width: 0, height: 0 };
  private strip = STRIPS;

  /** Null when the browser cannot draw into textures with decimals, which the relief needs. */
  static create(canvas: HTMLCanvasElement) {
    const gl = canvas.getContext("webgl2", { alpha: false, antialias: false, depth: false, powerPreference: "high-performance" });
    if (!gl || !(gl.getExtension("EXT_color_buffer_float") || gl.getExtension("EXT_color_buffer_half_float"))) return null;
    return new Wall(gl);
  }

  private constructor(gl: WebGL2RenderingContext) {
    this.gl = gl;
    this.castProgram = this.program(CAST);
    this.lightProgram = this.program(LIGHT);
    this.target = gl.createFramebuffer()!;
    gl.bindVertexArray(gl.createVertexArray());
  }

  /** Starts to cast a wall of this size. `draw` paints the word in black on the canvas it is given. */
  cast(width: number, height: number, draw: (pen: CanvasRenderingContext2D, width: number, height: number) => void) {
    const { gl } = this;
    this.size = { width, height };
    gl.canvas.width = width;
    gl.canvas.height = height;

    const sheet = document.createElement("canvas");
    sheet.width = Math.round(width * FIELD_SCALE);
    sheet.height = Math.round(height * FIELD_SCALE);
    const pen = sheet.getContext("2d", { willReadFrequently: true })!;
    draw(pen, sheet.width, sheet.height);
    const { data } = pen.getImageData(0, 0, sheet.width, sheet.height);
    const alpha = new Uint8Array(sheet.width * sheet.height);
    for (let i = 0; i < alpha.length; i++) alpha[i] = data[i * 4 + 3];
    const field = signedDistance(alpha, sheet.width, sheet.height);
    for (let i = 0; i < field.length; i++) field[i] /= sheet.height;

    this.textures.forEach((texture) => gl.deleteTexture(texture));
    if (this.field) gl.deleteTexture(this.field);
    this.field = this.texture(gl.LINEAR);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16F, sheet.width, sheet.height, 0, gl.RED, gl.FLOAT, field);
    this.textures = [gl.LINEAR, gl.NEAREST].map((filter) => {
      const texture = this.texture(filter);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA16F, width, height);
      return texture;
    });
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.target);
    this.textures.forEach((texture, i) => gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, texture, 0));
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    this.strip = 0;
  }

  /** Casts the next strip. True when the whole wall is ready to be lit. */
  advance() {
    if (this.strip >= STRIPS) return true;
    const { gl, size: { width, height } } = this;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.target);
    gl.viewport(0, 0, width, height);
    gl.useProgram(this.castProgram);
    this.bind(this.castProgram, "u_letters", this.field, 0);
    gl.uniform2f(this.at(this.castProgram, "u_size"), width, height);
    const from = Math.floor((height * this.strip) / STRIPS);
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(0, from, width, Math.ceil(height / STRIPS) + 1);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disable(gl.SCISSOR_TEST);
    this.strip++;
    return this.strip >= STRIPS;
  }

  light({ sun, sunColour, sky, orb, seconds, detail }: Light) {
    const { gl, lightProgram: program, size: { width, height } } = this;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, width, height);
    gl.useProgram(program);
    this.bind(program, "u_relief", this.textures[0], 0);
    this.bind(program, "u_normal", this.textures[1], 1);
    gl.uniform2f(this.at(program, "u_size"), width, height);
    gl.uniform3fv(this.at(program, "u_sun"), sun);
    gl.uniform3fv(this.at(program, "u_sunColour"), sunColour);
    gl.uniform3fv(this.at(program, "u_sky"), sky);
    gl.uniform4f(this.at(program, "u_orb"), orb.x, orb.y, orb.radius, orb.power);
    gl.uniform1f(this.at(program, "u_seconds"), seconds);
    gl.uniform2i(this.at(program, "u_steps"), Math.ceil(STEPS.sun * detail), Math.ceil(STEPS.orb * detail));
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  dispose() {
    this.gl.getExtension("WEBGL_lose_context")?.loseContext();
  }

  /** Mirrored, so that at the borders the wall still casts shadows from outside of the stage. */
  private texture(filter: number) {
    const { gl } = this;
    const texture = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, texture);
    for (const [name, value] of [[gl.TEXTURE_MIN_FILTER, filter], [gl.TEXTURE_MAG_FILTER, filter], [gl.TEXTURE_WRAP_S, gl.MIRRORED_REPEAT], [gl.TEXTURE_WRAP_T, gl.MIRRORED_REPEAT]]) gl.texParameteri(gl.TEXTURE_2D, name, value);
    return texture;
  }

  private bind(program: WebGLProgram, name: string, texture: WebGLTexture | null, unit: number) {
    const { gl } = this;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.uniform1i(this.at(program, name), unit);
  }

  private at(program: WebGLProgram, name: string) {
    const key = `${program === this.castProgram ? "cast" : "light"}.${name}`;
    if (!this.uniforms.has(key)) this.uniforms.set(key, this.gl.getUniformLocation(program, name));
    return this.uniforms.get(key)!;
  }

  private program(fragment: string) {
    const { gl } = this;
    const program = gl.createProgram()!;
    for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, fragment]] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(`wall: ${gl.getShaderInfoLog(shader)}`);
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    return program;
  }
}
