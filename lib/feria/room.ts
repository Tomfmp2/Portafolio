import { Shader, WHOLE_CANVAS, attach, bind, plate } from "@/lib/gl";
import type { Concrete } from "@/lib/concrete";

/** Lamps of the room, from left to right. Each one writes its shadows on a colour channel of its own. */
export const LAMPS = 3;
/**
 * Numbers of each ball: across, up, away from the wall, radius and glow. The whole part of the
 * glow says of which lamp it is a spark, and the rest how hot it is.
 */
export const BODY = 5;

/** Lengths are half heights of the stage, from its middle; y grows upwards and z towards the visitor. */
export interface Lights {
  /** Across, up and away from the wall of each lamp. */
  places: Float32Array;
  /** Red, green and blue of each one: what the wall gets right in front of it. */
  colours: Float32Array;
  /** How each lamp is seen: across, up, size, and how lit it is. It has no size when it is not in sight. */
  bulbs: Float32Array;
  /** The colour of each one, whether it is lit or not. */
  tints: Float32Array;
  /** What is left when they are all blocked. */
  dim: readonly [number, number, number];
  /** From 0 to 1: whether they are spotlights that point to the wall, or bare lamps. */
  spot: number;
  /** From 0 to 1: how much of a shadow is seen on the wall. */
  shade: number;
  /** 1 while the lamps are still the soft orb of the last world. */
  soft: number;
}

const COMMON = `
const int LAMPS = ${LAMPS};
uniform float u_aspect;
uniform vec3 u_lamps[LAMPS];
uniform vec3 u_colours[LAMPS];
uniform vec3 u_dim;
/** How far from the wall something is, as a lamp sees it: 0 on the wall and 1 next to the lamp. */
float nearness(float z, float lamp) { float gap = z / max(lamp - z, 0.001); return gap / (gap + 2.0); }
`;

const TONE = `
/** The shoulder of a film: lights never burn flat. */
vec3 film(vec3 x) { x *= 0.92; return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
vec3 seen(vec3 c) { return pow(film(c), vec3(1.0 / 2.2)); }
float dither() { return (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5) / 200.0; }
`;

/** A shadow is an ellipse that stretches away from the foot of its lamp. */
const SHADOW_AT = `#version 300 es
layout(location = 0) in vec4 a_ball;
uniform float u_aspect;
uniform vec3 u_lamp;
uniform float u_pixel;
out vec2 v_at;
flat out vec2 v_edge;
flat out float v_near;
/** Size of the light: the farther a ball is from the wall, the softer its edge. */
const float SOURCE = 0.0016;
void main() {
  float reach = max(u_lamp.z - a_ball.z, 0.01), grow = u_lamp.z / reach;
  vec2 centre = u_lamp.xy + (a_ball.xy - u_lamp.xy) * grow;
  float size = a_ball.w * grow;
  float soft = max(SOURCE * a_ball.z / reach, u_pixel);
  vec2 corner = vec2(gl_VertexID % 2, gl_VertexID / 2) * 2.0 - 1.0;
  vec2 away = centre - u_lamp.xy;
  float far = length(away);
  vec2 way = far > 0.0001 ? away / far : vec2(1.0, 0.0);
  float stretch = sqrt(1.0 + far * far / (u_lamp.z * u_lamp.z));
  v_at = corner * (size + soft);
  v_edge = vec2(size, soft);
  v_near = (a_ball.z / reach) / (a_ball.z / reach + 2.0);
  vec2 at = centre + way * dot(v_at, way) * stretch + vec2(-way.y, way.x) * dot(v_at, vec2(-way.y, way.x));
  gl_Position = size > 0.0002 && a_ball.z + a_ball.w < u_lamp.z ? vec4(at.x / u_aspect, at.y, 0.0, 1.0) : vec4(9.0);
}`;

const SHADOW = `#version 300 es
precision highp float;
in vec2 v_at;
flat in vec2 v_edge;
flat in float v_near;
uniform bool u_depth;
out vec4 o_light;
void main() {
  float d = length(v_at);
  if (u_depth) {
    if (d > v_edge.x) discard;
    o_light = vec4(v_near);
  } else o_light = vec4(smoothstep(v_edge.x - v_edge.y, v_edge.x + v_edge.y, d));
}`;

const WALL = `#version 300 es
precision highp float;
${COMMON}${TONE}
uniform vec2 u_size;
uniform sampler2D u_shadows;
/** What the concrete says of each point: see Concrete. */
uniform sampler2D u_stone;
uniform sampler2D u_slope;
uniform float u_spot;
uniform float u_shade;
out vec4 o_colour;
void main() {
  vec2 uv = gl_FragCoord.xy / u_size;
  vec3 p = vec3((uv * 2.0 - 1.0) * vec2(u_aspect, 1.0), 0.0);
  vec2 stone = texture(u_stone, uv).rg;
  vec3 n = normalize(vec3(texture(u_slope, uv).xy * vec2(1.0, -1.0), 1.0));
  vec3 through = mix(vec3(1.0), texture(u_shadows, uv).rgb, u_shade);
  vec3 light = u_dim * stone.y;
  for (int i = 0; i < LAMPS; i++) {
    vec3 to = u_lamps[i] - p;
    float far = length(to);
    float straight = to.z / far;
    // A spotlight looks at the middle of the wall, and its edge is soft.
    float beam = smoothstep(1.36, 0.42, length((p.xy - vec2(-u_lamps[i].x * 0.30, -0.10)) / vec2(max(u_aspect, 1.0), 1.0)));
    light += u_colours[i] * through[i] * max(dot(n, to / far), 0.0) * straight * straight * mix(1.0, mix(0.13, 1.0, beam), u_spot);
  }
  // The lamps hang next to the upper corners: without what they leave there, the header could not be read.
  light *= 1.0 + 1.2 * u_spot * smoothstep(0.40, 0.95, p.y) * smoothstep(0.35, 0.95, abs(p.x) / max(u_aspect, 1.0));
  vec3 albedo = pow(vec3(stone.x) * vec3(1.0, 0.988, 0.966), vec3(2.2));
  o_colour = vec4(seen(albedo * light) + dither(), 1.0);
}`;

const BALL_AT = `#version 300 es
layout(location = 0) in vec4 a_ball;
layout(location = 1) in float a_glow;
uniform vec3 u_eye;
uniform vec2 u_size;
uniform float u_aspect;
out vec2 v_at;
flat out vec4 v_ball;
flat out float v_pixel;
flat out float v_glow;
void main() {
  float grow = u_eye.z / max(u_eye.z - a_ball.z, 0.05);
  vec2 centre = u_eye.xy + (a_ball.xy - u_eye.xy) * grow;
  float size = a_ball.w * grow;
  v_pixel = 2.0 / u_size.y / max(size, 0.0001);
  v_at = (vec2(gl_VertexID % 2, gl_VertexID / 2) * 2.0 - 1.0) * (1.0 + v_pixel);
  v_ball = a_ball;
  v_glow = a_glow;
  vec2 at = centre + v_at * size;
  gl_Position = size > 0.0002 ? vec4(at.x / u_aspect, at.y, 0.0, 1.0) : vec4(9.0);
}`;

const BALL = `#version 300 es
precision highp float;
${COMMON}${TONE}
in vec2 v_at;
flat in vec4 v_ball;
flat in float v_pixel;
flat in float v_glow;
uniform vec3 u_eye;
uniform sampler2D u_shadows;
uniform sampler2D u_depths;
uniform vec3 u_sparks[LAMPS];
out vec4 o_colour;

/** Part of the light of each lamp that no other ball stops on its way here. */
vec3 reached(vec3 p) {
  vec3 open;
  for (int i = 0; i < LAMPS; i++) {
    vec2 at = u_lamps[i].xy + (p.xy - u_lamps[i].xy) * u_lamps[i].z / max(u_lamps[i].z - p.z, 0.001);
    vec2 uv = at / vec2(u_aspect, 1.0) * 0.5 + 0.5;
    float first = any(greaterThan(abs(uv - 0.5), vec2(0.5))) ? 0.0 : texture(u_depths, uv)[i];
    open[i] = 1.0 - smoothstep(0.004, 0.016, first - nearness(p.z, u_lamps[i].z));
  }
  return open;
}

void main() {
  float d = length(v_at);
  float cover = 1.0 - smoothstep(1.0 - v_pixel, 1.0 + v_pixel, d);
  if (cover <= 0.0) discard;
  vec2 q = v_at / max(d, 1.0);
  vec3 to = normalize(u_eye - v_ball.xyz), right = normalize(cross(vec3(0.0, 1.0, 0.0), to)), up = cross(to, right);
  vec3 n = normalize(right * q.x + up * q.y + to * sqrt(max(1.0 - dot(q, q), 0.0)));
  vec3 p = v_ball.xyz + n * v_ball.w;
  vec3 mirrored = reflect(-to, n);
  vec3 open = reached(p);
  float facing = max(dot(n, to), 0.0), glance = pow(1.0 - facing, 5.0);

  vec3 colour = vec3(0.0);
  for (int i = 0; i < LAMPS; i++) {
    vec3 way = u_lamps[i] - p;
    float far = max(length(way), 0.01);
    vec3 lamp = way / far;
    float lit = max(dot(n, lamp) + 0.10, 0.0) / 1.10;
    vec3 light = u_colours[i] * open[i] * min(u_lamps[i].z * u_lamps[i].z / (far * far), 1.9);
    colour += light * lit * lit * (1.6 - 0.6 * lit) * 0.62;
    float shine = max(dot(mirrored, lamp), 0.0);
    colour += light * (pow(shine, 520.0) * 7.0 + pow(shine, 36.0) * 0.16);
  }
  // The wall behind gives back its light around the edge, with the colours of what is drawn on it.
  vec2 behind = (v_ball.xy + n.xy * 0.3) / vec2(u_aspect, 1.0) * 0.5 + 0.5;
  vec3 wall = vec3(0.0), through = textureLod(u_shadows, behind, 0.0).rgb;
  for (int i = 0; i < LAMPS; i++) {
    vec3 way = u_lamps[i] - vec3(v_ball.xy, 0.0);
    wall += u_colours[i] * mix(0.35, 1.0, through[i]) * u_lamps[i].z * u_lamps[i].z / max(dot(way, way), 0.0001);
  }
  colour += wall * 0.34 * (0.05 + 0.42 * glance + 0.12 * (1.0 - facing));
  colour += u_dim * (0.6 + 0.4 * n.y);
  // A spark is hotter in the middle.
  colour += u_sparks[clamp(int(v_glow), 0, LAMPS - 1)] * fract(v_glow) * (0.35 + 0.65 * facing);
  o_colour = vec4(seen(colour) * cover, cover);
}`;

/** The lamps, when they are in sight. */
const BULB_AT = `#version 300 es
uniform float u_aspect;
/** Across, up, size, and how lit it is. */
uniform vec4 u_bulb;
out vec2 v_at;
void main() {
  v_at = (vec2(gl_VertexID % 2, gl_VertexID / 2) * 2.0 - 1.0) * 6.0;
  vec2 at = u_bulb.xy + v_at * u_bulb.z;
  gl_Position = u_bulb.z > 0.0 ? vec4(at.x / u_aspect, at.y, 0.0, 1.0) : vec4(9.0);
}`;

const BULB = `#version 300 es
precision highp float;
${TONE}
in vec2 v_at;
uniform float u_aspect;
uniform vec4 u_bulb;
uniform vec3 u_tint;
/** 0 when it is a lamp and 1 when it is as soft as the orb it comes from. */
uniform float u_soft;
/** Size of a pixel. */
uniform float u_pixel;
out vec4 o_colour;
void main() {
  float d = length(v_at), edge = u_pixel / u_bulb.z;
  float body = 1.0 - smoothstep(mix(1.0 - edge, 0.45, u_soft), mix(1.0 + edge, 1.25, u_soft), d);
  float round = sqrt(max(1.0 - d * d, 0.0));
  vec3 tint = pow(u_tint, vec3(1.0 / 2.2));
  // Lit, the middle is so bright that it has no colour. Off, it is dark glass with the window of the room on it.
  vec3 lit = mix(tint, vec3(1.0), 0.88 * smoothstep(0.30, 1.0, round));
  float shine = max(dot(normalize(vec3(v_at, round + 0.001)), normalize(vec3(-0.45, 0.6, 0.66))), 0.0);
  vec3 off = tint * (0.10 + 0.30 * pow(1.0 - round, 2.0)) + 0.55 * pow(shine, 38.0);
  vec3 glass = mix(mix(off, lit, u_bulb.w), tint, u_soft);
  float cover = body * mix(1.0, 0.62, u_soft);
  float halo = 0.62 * u_bulb.w * (1.0 - u_soft) * exp(-max(d - 1.0, 0.0) * 1.15) * smoothstep(6.0, 1.0, d) * (1.0 - cover);
  o_colour = vec4(glass * cover + tint * halo + dither() * cover, cover + halo);
}`;

/** The wall, the shadows, the lamps and the balls. What is where, and when, is not its business. */
export class Room {
  private readonly gl: WebGL2RenderingContext;
  private readonly shadowShader: Shader;
  private readonly wallShader: Shader;
  private readonly ballShader: Shader;
  private readonly bulbShader: Shader;
  private readonly balls: WebGLBuffer;
  private readonly instances: WebGLVertexArrayObject;
  private readonly nothing: WebGLVertexArrayObject;
  /** What light goes through, and which ball each lamp meets first. */
  private readonly shadows: WebGLFramebuffer;
  private readonly depths: WebGLFramebuffer;
  private shadowMap: WebGLTexture | null = null;
  private depthMap: WebGLTexture | null = null;
  private size = { width: 0, height: 0 };

  constructor(gl: WebGL2RenderingContext) {
    this.gl = gl;
    this.shadowShader = new Shader(gl, SHADOW_AT, SHADOW);
    this.wallShader = new Shader(gl, WHOLE_CANVAS, WALL);
    this.ballShader = new Shader(gl, BALL_AT, BALL);
    this.bulbShader = new Shader(gl, BULB_AT, BULB);
    this.balls = gl.createBuffer()!;
    this.shadows = gl.createFramebuffer()!;
    this.depths = gl.createFramebuffer()!;
    this.nothing = gl.createVertexArray()!;
    this.instances = gl.createVertexArray()!;
    gl.bindVertexArray(this.instances);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.balls);
    const stride = BODY * Float32Array.BYTES_PER_ELEMENT;
    for (const [place, numbers, from] of [[0, 4, 0], [1, 1, 4]]) {
      gl.enableVertexAttribArray(place);
      gl.vertexAttribPointer(place, numbers, gl.FLOAT, false, stride, from * Float32Array.BYTES_PER_ELEMENT);
      gl.vertexAttribDivisor(place, 1);
    }
  }

  get ready() {
    return this.shadowShader.ready && this.wallShader.ready && this.ballShader.ready && this.bulbShader.ready;
  }

  /** Room for the shadows: half of the pixels are enough to know what is in front of what. */
  private fit(width: number, height: number) {
    const { gl } = this;
    if (gl.canvas.width !== width || gl.canvas.height !== height) Object.assign(gl.canvas, { width, height });
    if (width === this.size.width && height === this.size.height) return;
    this.size = { width, height };
    gl.deleteTexture(this.shadowMap);
    gl.deleteTexture(this.depthMap);
    this.shadowMap = plate(gl, gl.LINEAR, this.size);
    this.depthMap = plate(gl, gl.LINEAR, { width: Math.ceil(width / 2), height: Math.ceil(height / 2) });
    attach(gl, this.shadows, this.shadowMap);
    attach(gl, this.depths, this.depthMap);
  }

  /** Draws the balls, that come in order from the closest to the wall to the farthest, with a `share` of the pixels of the wall. */
  draw({ stone, slope, size }: Concrete, bodies: Float32Array, count: number, lights: Lights, eye: readonly [number, number, number], sparks: Float32Array, share = 1) {
    this.fit(Math.round(size.width * share), Math.round(size.height * share));
    const { gl, size: { width, height } } = this;
    const aspect = width / height;
    gl.bindVertexArray(this.instances);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.balls);
    gl.bufferData(gl.ARRAY_BUFFER, bodies.subarray(0, count * BODY), gl.DYNAMIC_DRAW);

    this.shadowShader.use();
    gl.uniform1f(this.shadowShader.at("u_aspect"), aspect);
    gl.uniform1f(this.shadowShader.at("u_pixel"), 1.4 / height);
    gl.enable(gl.BLEND);
    // Of two shadows, what is left is what goes through both.
    gl.blendFunc(gl.ZERO, gl.SRC_COLOR);
    this.cast(this.shadows, width, height, 1, false, count, lights);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.blendEquation(gl.MAX);
    this.cast(this.depths, Math.ceil(width / 2), Math.ceil(height / 2), 0, true, count, lights);
    gl.blendEquation(gl.FUNC_ADD);
    gl.disable(gl.BLEND);

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, width, height);
    gl.bindVertexArray(this.nothing);
    this.wallShader.use();
    this.light(this.wallShader, lights, aspect);
    bind(gl, this.wallShader, "u_stone", stone, 2);
    bind(gl, this.wallShader, "u_slope", slope, 3);
    gl.uniform1f(this.wallShader.at("u_spot"), lights.spot);
    gl.uniform1f(this.wallShader.at("u_shade"), lights.shade);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.bindVertexArray(this.instances);
    this.ballShader.use();
    this.light(this.ballShader, lights, aspect);
    gl.uniform3fv(this.ballShader.at("u_eye"), eye);
    gl.uniform3fv(this.ballShader.at("u_sparks"), sparks);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);

    gl.bindVertexArray(this.nothing);
    this.bulbShader.use();
    gl.uniform1f(this.bulbShader.at("u_aspect"), aspect);
    gl.uniform1f(this.bulbShader.at("u_soft"), lights.soft);
    gl.uniform1f(this.bulbShader.at("u_pixel"), 2 / height);
    for (let lamp = 0; lamp < LAMPS; lamp++) {
      gl.uniform4fv(this.bulbShader.at("u_bulb"), lights.bulbs.subarray(lamp * 4, lamp * 4 + 4));
      gl.uniform3fv(this.bulbShader.at("u_tint"), lights.tints.subarray(lamp * 3, lamp * 3 + 3));
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    gl.disable(gl.BLEND);
  }

  private cast(target: WebGLFramebuffer, width: number, height: number, clear: number, depth: boolean, count: number, { places, colours }: Lights) {
    const { gl, shadowShader: shader } = this;
    gl.bindFramebuffer(gl.FRAMEBUFFER, target);
    gl.viewport(0, 0, width, height);
    gl.clearColor(clear, clear, clear, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.uniform1i(shader.at("u_depth"), Number(depth));
    for (let lamp = 0; lamp < LAMPS; lamp++) {
      // A lamp that is off has nothing to cast.
      if (colours[lamp * 3] + colours[lamp * 3 + 1] + colours[lamp * 3 + 2] < 0.002) continue;
      gl.colorMask(lamp === 0, lamp === 1, lamp === 2, false);
      gl.uniform3fv(shader.at("u_lamp"), places.subarray(lamp * 3, lamp * 3 + 3));
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
    }
    gl.colorMask(true, true, true, true);
  }

  private light(shader: Shader, { places, colours, dim }: Lights, aspect: number) {
    const { gl, size } = this;
    gl.uniform1f(shader.at("u_aspect"), aspect);
    gl.uniform2f(shader.at("u_size"), size.width, size.height);
    gl.uniform3fv(shader.at("u_lamps"), places);
    gl.uniform3fv(shader.at("u_colours"), colours);
    gl.uniform3fv(shader.at("u_dim"), dim);
    bind(gl, shader, "u_shadows", this.shadowMap, 0);
    bind(gl, shader, "u_depths", this.depthMap, 1);
  }
}
