import { Concrete, DEPTH, NOISE, STANDING } from "@/lib/concrete";
import { Shader, WHOLE_CANVAS, attach, bind, plate } from "@/lib/gl";
import { ORB } from "./evening";

/**
 * A wall of cast concrete with a word standing out of it, lit in real time:
 * every frame walks its relief to find what is in shadow.
 *
 * Lengths are fractions of the height of what is always in sight of the stage; y grows downwards.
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
  /** From 1, standing out of the wall, to 0: how much of the letters is still out. */
  rise: number;
}

/** Steps towards each light at full detail: among the letters, and in the grain of the concrete. */
const STEPS = { letters: 26, grain: 6 };

/** How much the film leans when it comes off, for each unit of aspect, and the radius of its fold. */
const LEAN = 0.34;
const CURL = { from: 0.05, to: 0.12 };

const LIGHT = `#version 300 es
precision highp float;
uniform vec2 u_size;
uniform float u_unit;
uniform sampler2D u_relief;
uniform sampler2D u_slope;
uniform vec3 u_sun;
uniform vec3 u_sunColour;
uniform vec3 u_sky;
uniform vec4 u_orb;
uniform float u_seconds;
uniform ivec2 u_steps;
uniform float u_rise;
out vec4 o_colour;

const float DEPTH = ${DEPTH.toFixed(4)};
const vec3 RED = vec3(1.0, 0.044, 0.107), ORANGE = vec3(1.0, 0.195, 0.010), AMBER = vec3(1.0, 0.584, 0.074), PINK = vec3(1.0, 0.275, 0.440);

${STANDING}
vec4 relief(vec2 p) { return textureLod(u_relief, vec2(0.0, 1.0) + vec2(p.x, -p.y) * u_unit / u_size, 0.0); }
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
  float height = DEPTH * u_rise;
  vec3 last = vec3(0.0, -wall.a, own - height);
  for (int i = 0; i < u_steps.x && open > 0.0; i++) {
    vec3 now = vec3(t, -relief(p + way * t).a, own + t / slant - height);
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
  vec2 p = vec2(gl_FragCoord.x, u_size.y - gl_FragCoord.y) / u_unit;
  vec4 wall = texelFetch(u_relief, ivec2(gl_FragCoord.xy), 0);
  // The sides of the letters go down with them.
  float top = standing(wall.a), side = min(12.0 * top * (1.0 - top), 1.0);
  vec3 n = normalize(vec3(texelFetch(u_slope, ivec2(gl_FragCoord.xy), 0).xy * mix(1.0, u_rise, side), 1.0));
  float h = wall.r - top * DEPTH * (1.0 - u_rise);
  wall.b = mix(1.0, wall.b, u_rise);
  vec3 albedo = pow(vec3(wall.g) * vec3(1.0, 0.988, 0.966), vec3(2.2));

  vec3 light = u_sky * wall.b * (0.75 + 0.25 * n.z);
  if (u_sunColour.r > 0.003) {
    float facing = max(dot(n, u_sun), 0.0);
    if (facing > 0.0) light += u_sunColour * facing * lit(p, wall, u_sun.xy / u_sun.z, 0.035);
  }

  vec2 away = p - u_orb.xy;
  float d = length(away) / u_orb.z;
  if (u_orb.w > 0.003) {
    float z = u_orb.z * ${ORB.away};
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
  vec2 d = p - u_size / u_unit - 0.20;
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
  vec2 p = vec2(gl_FragCoord.x, u_size.y - gl_FragCoord.y) / u_unit;
  vec2 way = u_fold.xy, from = p - u_size / u_unit;
  float curl = u_fold.w, pixel = 1.0 / u_unit;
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
  private readonly concrete: Concrete;
  private readonly lightShader: Shader;
  private readonly filmShader: Shader;
  private readonly litTarget: WebGLFramebuffer;
  private lit: WebGLTexture | null = null;
  private litSize = { width: 0, height: 0 };

  /** Null when the browser cannot draw the relief of the concrete. */
  static create(canvas: HTMLCanvasElement) {
    const gl = canvas.getContext("webgl2", { antialias: false, depth: false, powerPreference: "high-performance" });
    return gl && Concrete.possible(gl) ? new Wall(gl) : null;
  }

  private constructor(gl: WebGL2RenderingContext) {
    this.gl = gl;
    this.concrete = new Concrete(gl);
    this.lightShader = new Shader(gl, WHOLE_CANVAS, LIGHT);
    this.filmShader = new Shader(gl, WHOLE_CANVAS, FILM);
    this.litTarget = gl.createFramebuffer()!;
    gl.bindVertexArray(gl.createVertexArray());
  }

  /**
   * Starts to cast a wall of this size, with so many pixels in each `unit`. `draw` paints the word in black on the canvas it is given.
   * Meanwhile the last wall that was lit is still on the canvas.
   */
  cast(width: number, height: number, unit: number, draw: (pen: CanvasRenderingContext2D, width: number, height: number) => void) {
    this.concrete.cast({ width, height }, unit, draw);
  }

  dispose() {
    this.concrete.dispose();
  }

  /** Does the next part of the wall. True when all of it is ready to be lit. */
  advance() {
    const cast = this.concrete.advance();
    return this.lightShader.ready && this.filmShader.ready && cast;
  }

  /** Lights the wall. While it is under the film, what is seen is up to `peel`. */
  light({ sun, sunColour, sky, orb, seconds, detail, rise }: Light, covered: boolean) {
    const { gl, lightShader: shader, concrete: { size, unit, relief, slope } } = this;
    const { width, height } = size;
    if (gl.canvas.width !== width || gl.canvas.height !== height) Object.assign(gl.canvas, { width, height });
    if (covered) this.keepLit(size);
    gl.bindFramebuffer(gl.FRAMEBUFFER, covered ? this.litTarget : null);
    gl.viewport(0, 0, width, height);
    shader.use();
    bind(gl, shader, "u_relief", relief, 0);
    bind(gl, shader, "u_slope", slope, 1);
    gl.uniform2f(shader.at("u_size"), width, height);
    gl.uniform1f(shader.at("u_unit"), unit);
    gl.uniform3fv(shader.at("u_sun"), sun);
    gl.uniform3fv(shader.at("u_sunColour"), sunColour);
    gl.uniform3fv(shader.at("u_sky"), sky);
    gl.uniform4f(shader.at("u_orb"), orb.x, orb.y, orb.radius, orb.power);
    gl.uniform1f(shader.at("u_seconds"), seconds);
    gl.uniform1f(shader.at("u_rise"), rise);
    gl.uniform2i(shader.at("u_steps"), Math.ceil(STEPS.letters * detail), Math.ceil(STEPS.grain * detail));
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  /** Draws the last light with part of the film still on the wall: from 0, all of it, to 1. */
  peel(progress: number) {
    const { gl, filmShader: shader, concrete: { size: { width, height }, unit, chance } } = this;
    const corner = { x: width / unit, y: height / unit }, lean = Math.atan(corner.x * LEAN);
    const curl = CURL.from + (CURL.to - CURL.from) * progress;
    const end = corner.x * Math.sin(lean) + corner.y * Math.cos(lean) + curl * 1.4;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, width, height);
    shader.use();
    bind(gl, shader, "u_lit", this.lit, 0);
    bind(gl, shader, "u_chance", chance, 1);
    gl.uniform2f(shader.at("u_size"), width, height);
    gl.uniform1f(shader.at("u_unit"), unit);
    gl.uniform4f(shader.at("u_fold"), -Math.sin(lean), -Math.cos(lean), -curl * 1.4 + (end + curl * 1.4) * progress ** 1.12, curl);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  /** Room for the light that is seen through the film. */
  private keepLit(size: { width: number; height: number }) {
    const { gl } = this;
    if (size.width === this.litSize.width && size.height === this.litSize.height) return;
    this.litSize = size;
    gl.deleteTexture(this.lit);
    this.lit = plate(gl, gl.NEAREST, size, gl.RGBA8);
    attach(gl, this.litTarget, [this.lit]);
  }
}
