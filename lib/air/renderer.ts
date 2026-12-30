import type { Skin } from "./inflate";
import type { Scrap } from "./tear";

/**
 * Draws glossy balloons in front of a coloured wall with plain WebGL2: one pass
 * for the soft shadow, one for the wall and one draw call per letter. The light
 * is a photo studio written in the shader (two soft boxes and the wall itself),
 * so there are no textures to download either.
 */

export interface LetterLook {
  glyph: GlyphBuffers;
  /** Centre in px, measured from the top left corner of the canvas, and how far in front of the rest it is. */
  x: number;
  y: number;
  z?: number;
  angle: number;
  tilt: { x: number; y: number };
  stretch: { x: number; y: number };
  /** Size of an em in px. */
  em: number;
  /** 0 is the flat printed letter, 1 is full of air. */
  air: number;
  /** Extra thickness, in em, when it is pumped past its size. */
  puff: number;
  poke: { x: number; y: number; depth: number };
  colour: Colour;
  /** Only a piece of the letter, that turns around its own middle and can be seen from behind. */
  scrap?: Scrap;
}

export type Colour = readonly [number, number, number];

export interface GlyphBuffers {
  vertexArray: WebGLVertexArrayObject;
  buffers: WebGLBuffer[];
  count: number;
}

const LETTER_VERTEX = `#version 300 es
layout(location = 0) in vec4 a_position;
layout(location = 1) in vec3 a_normal;
uniform vec2 u_size;
uniform float u_camera;
uniform vec3 u_centre;
uniform mat3 u_turn;
uniform vec2 u_stretch;
uniform float u_em;
uniform float u_air;
uniform float u_puff;
uniform vec3 u_poke;
uniform vec3 u_middle;
uniform vec2 u_cast;
out vec3 v_normal;
out vec3 v_point;
out float v_inside;

void main() {
  vec3 p = a_position.xyz;
  vec3 n = a_normal;
  p.z *= u_air;
  n = normalize(vec3(n.xy * u_air, n.z + sign(n.z + 1e-4) * (1.0 - u_air) * 0.6));
  p += a_normal * u_puff;

  // A fingertip: the skin sinks under the pointer and the reflections bend with it.
  vec2 d = p.xy - u_poke.xy;
  float dent = u_poke.z * exp(-dot(d, d) / 0.012);
  if (p.z > 0.0) {
    p.z -= dent * smoothstep(0.0, 0.05, p.z);
    n = normalize(n + vec3(-d * dent / 0.006 * n.z, 0.0));
  }

  p -= u_middle * vec3(1.0, 1.0, u_air);
  p.xy *= u_stretch;
  n = normalize(vec3(n.xy / u_stretch, n.z));
  vec3 world = u_centre + u_turn * p * u_em;
  world.xy += u_cast * (0.55 + 0.45 * world.z / u_em);
  v_normal = u_turn * n;
  v_point = world;
  v_inside = a_position.w;
  gl_Position = vec4(world.xy * 2.0 / u_size * u_camera, -world.z / 1600.0 * (u_camera - world.z), u_camera - world.z);
}`;

const LETTER_FRAGMENT = `#version 300 es
precision highp float;
in vec3 v_normal;
in vec3 v_point;
in float v_inside;
uniform vec2 u_size;
uniform float u_camera;
uniform vec3 u_colour;
uniform vec3 u_wall;
uniform vec2 u_light;
uniform sampler2D u_shadow;
out vec4 colour;

float softBox(vec2 p, vec2 centre, vec2 half_, float edge) {
  vec2 d = abs(p - centre) - half_;
  return smoothstep(edge, -edge, max(d.x, d.y));
}

vec3 studio(vec3 r) {
  float behind = smoothstep(0.18, -0.35, r.z);
  vec2 seen = (v_point.xy + r.xy * 90.0) / u_size + 0.5;
  float shade = texture(u_shadow, seen).r;
  vec3 wall = u_wall * (1.05 + 0.4 * r.y) * (1.0 - 0.72 * shade);
  vec3 front = vec3(0.004) + vec3(0.62, 0.6, 0.66) * smoothstep(-0.15, 1.05, r.y);
  if (r.z > 0.0) {
    vec2 p = r.xy / max(r.z, 0.04);
    front += vec3(1.0, 0.975, 0.94) * 24.0 * softBox(p, vec2(-0.66, 1.06) + u_light * 0.5, vec2(0.70, 0.30), 0.045);
    front += vec3(1.0, 0.975, 0.94) * 10.0 * softBox(p, vec2(0.42, 1.06) + u_light * 0.5, vec2(0.20, 0.30), 0.045);
    front += vec3(1.0, 0.16, 0.42) * 4.4 * softBox(p, vec2(1.75, -0.2) + u_light * 0.45, vec2(0.62, 1.5), 0.3);
    front += vec3(0.13, 0.30, 1.0) * 4.2 * softBox(p, vec2(-2.0, -0.95) + u_light * 0.45, vec2(0.75, 0.95), 0.35);
  }
  return mix(front, wall, behind);
}

void main() {
  vec3 view = normalize(vec3(v_point.xy, v_point.z - u_camera));
  vec3 n = normalize(gl_FrontFacing ? v_normal : -v_normal);
  float facing = clamp(dot(n, -view), 0.0, 1.0);
  vec3 reflected = studio(reflect(view, n));
  float fresnel = 0.05 + 0.9 * pow(1.0 - facing, 3.6);
  vec3 key = normalize(vec3(-0.45 + u_light.x * 0.3, 0.75 + u_light.y * 0.3, 0.62));
  float diffuse = pow(clamp(dot(n, key) * 0.55 + 0.45, 0.0, 1.0), 1.6);
  vec3 body = u_colour * (0.10 + 0.95 * diffuse);
  body += u_colour * u_wall * 0.55 * pow(1.0 - facing, 2.0);
  vec3 light = body + reflected * fresnel;
  light = light / (1.0 + light * 0.1);
  // Only the pieces of a torn letter have an outside. Their edge is as smooth as the samples of a pixel allow.
  float cover = clamp(v_inside / max(fwidth(v_inside), 1e-6) + 0.5, 0.0, 1.0);
  if (cover == 0.0) discard;
  colour = vec4(pow(light, vec3(1.0 / 2.2)), cover);
}`;

const SCREEN_VERTEX = `#version 300 es
out vec2 v_uv;
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  v_uv = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.9999, 1.0);
}`;

const SOLID_FRAGMENT = `#version 300 es
precision mediump float;
out vec4 colour;
void main() { colour = vec4(1.0); }`;

const BLUR_FRAGMENT = `#version 300 es
precision highp float;
in vec2 v_uv;
uniform sampler2D u_source;
uniform vec2 u_step;
out vec4 colour;
void main() {
  float sum = texture(u_source, v_uv).r * 0.1964;
  sum += (texture(u_source, v_uv + u_step * 1.41).r + texture(u_source, v_uv - u_step * 1.41).r) * 0.2969;
  sum += (texture(u_source, v_uv + u_step * 3.29).r + texture(u_source, v_uv - u_step * 3.29).r) * 0.0945;
  sum += (texture(u_source, v_uv + u_step * 5.18).r + texture(u_source, v_uv - u_step * 5.18).r) * 0.0104;
  colour = vec4(sum);
}`;

const WALL_FRAGMENT = `#version 300 es
precision highp float;
in vec2 v_uv;
uniform sampler2D u_shadow;
uniform vec3 u_paint;
uniform vec2 u_light;
uniform vec2 u_size;
out vec4 colour;
void main() {
  vec2 p = (v_uv - 0.5) * u_size / max(u_size.x, u_size.y);
  float glow = exp(-dot(p - vec2(-0.16, 0.12) - u_light * 0.10, p - vec2(-0.16, 0.12) - u_light * 0.10) * 5.0);
  vec3 paint = u_paint * (0.965 + 0.05 * glow) + vec3(0.02, 0.035, 0.02) * glow;
  float shade = texture(u_shadow, v_uv).r;
  paint *= mix(vec3(1.0), vec3(0.62, 0.34, 0.26), shade * 0.92);
  float grain = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
  colour = vec4(paint + grain / 255.0, 1.0);
}`;

const SHADOW_SCALE = 1 / 5;
/** A whole letter turns around its centre. */
const WHOLE = [0, 0, 0] as const;

/** Sends a program to be compiled. The page stops if it asks for anything of it before it is `done`. */
function compile(gl: WebGL2RenderingContext, vertex: string, fragment: string) {
  const program = gl.createProgram();
  const shaders = ([[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const).map(([type, source]) => {
    const shader = gl.createShader(type);
    if (!shader) throw new Error("WebGL2 no pudo crear un shader");
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    return shader;
  });
  gl.linkProgram(program);
  const parallel = gl.getExtension("KHR_parallel_shader_compile");
  /** Whether it can be used. A device that does not say how it goes is asked when everything else is ready. */
  const done = () => {
    if (parallel && !gl.isContextLost() && !gl.getProgramParameter(program, parallel.COMPLETION_STATUS_KHR)) return false;
    if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(shaders.map((shader) => gl.getShaderInfoLog(shader)).join(" ") || (gl.getProgramInfoLog(program) ?? "program"));
    return true;
  };
  const locations = new Map<string, WebGLUniformLocation | null>();
  const at = (name: string) => {
    if (!locations.has(name)) locations.set(name, gl.getUniformLocation(program, name));
    return locations.get(name) ?? null;
  };
  return { program, at, done };
}

interface Target {
  frame: WebGLFramebuffer;
  texture: WebGLTexture;
}

export class BalloonRenderer {
  private gl: WebGL2RenderingContext;
  private letter;
  private caster;
  private blur;
  private wall;
  private targets: Target[] = [];
  private empty: WebGLVertexArrayObject;
  private width = 1;
  private height = 1;
  private shadowWidth = 1;
  private shadowHeight = 1;

  constructor(private canvas: HTMLCanvasElement) {
    const gl = canvas.getContext("webgl2", { antialias: true, alpha: false, powerPreference: "high-performance" });
    if (!gl) throw new Error("Este navegador no tiene WebGL2");
    this.gl = gl;
    this.letter = compile(gl, LETTER_VERTEX, LETTER_FRAGMENT);
    this.caster = compile(gl, LETTER_VERTEX, SOLID_FRAGMENT);
    this.blur = compile(gl, SCREEN_VERTEX, BLUR_FRAGMENT);
    this.wall = compile(gl, SCREEN_VERTEX, WALL_FRAGMENT);
    this.empty = gl.createVertexArray();
  }

  /** Resolves when it can draw. The four programs are compiled at the same time, while the page does something else. */
  async compiled() {
    const programs = [this.letter, this.caster, this.blur, this.wall];
    while (!programs.every(({ done }) => done())) await new Promise(requestAnimationFrame);
  }

  upload(skin: Skin): GlyphBuffers {
    const { gl } = this;
    const vertexArray = gl.createVertexArray();
    gl.bindVertexArray(vertexArray);
    const buffers = [skin.positions, skin.normals].map((data, location) => {
      const buffer = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(location);
      gl.vertexAttribPointer(location, location === 0 ? 4 : 3, gl.FLOAT, false, 0, 0);
      return buffer;
    });
    const index = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, index);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, skin.indices, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    return { vertexArray, buffers: [...buffers, index], count: skin.indices.length };
  }

  forget({ vertexArray, buffers }: GlyphBuffers) {
    this.gl.deleteVertexArray(vertexArray);
    buffers.forEach((buffer) => this.gl.deleteBuffer(buffer));
  }

  resize(width: number, height: number, ratio: number) {
    const { gl, canvas } = this;
    // A canvas that is given its own size again is left blank.
    if (width === this.width && height === this.height && canvas.width === Math.round(width * ratio)) return;
    this.width = width;
    this.height = height;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    this.shadowWidth = Math.max(2, Math.round(width * SHADOW_SCALE));
    this.shadowHeight = Math.max(2, Math.round(height * SHADOW_SCALE));
    this.targets.forEach(({ frame, texture }) => { gl.deleteFramebuffer(frame); gl.deleteTexture(texture); });
    this.targets = [0, 1].map(() => {
      const texture = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, this.shadowWidth, this.shadowHeight, 0, gl.RED, gl.UNSIGNED_BYTE, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      const frame = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
      return { frame, texture };
    });
  }

  draw(letters: LetterLook[], wall: Colour, light: { x: number; y: number }) {
    const { gl, width, height } = this;
    const camera = Math.max(width, height) * 1.5;

    gl.disable(gl.DEPTH_TEST);
    gl.enable(gl.CULL_FACE);
    gl.viewport(0, 0, this.shadowWidth, this.shadowHeight);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.targets[0].frame);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    this.drawLetters(this.caster, letters, camera, { x: 0.05 - light.x * 0.05, y: -0.1 - light.y * 0.05 });

    gl.useProgram(this.blur.program);
    gl.bindVertexArray(this.empty);
    gl.activeTexture(gl.TEXTURE0);
    gl.uniform1i(this.blur.at("u_source"), 0);
    for (const spread of [1, 1.9]) {
      [[spread / this.shadowWidth, 0], [0, spread / this.shadowHeight]].forEach(([x, y], pass) => {
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.targets[1 - pass].frame);
        gl.bindTexture(gl.TEXTURE_2D, this.targets[pass].texture);
        gl.uniform2f(this.blur.at("u_step"), x, y);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      });
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.bindTexture(gl.TEXTURE_2D, this.targets[0].texture);
    gl.useProgram(this.wall.program);
    gl.uniform1i(this.wall.at("u_shadow"), 0);
    gl.uniform3fv(this.wall.at("u_paint"), wall);
    gl.uniform2f(this.wall.at("u_light"), light.x, light.y);
    gl.uniform2f(this.wall.at("u_size"), width, height);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    gl.enable(gl.DEPTH_TEST);
    gl.useProgram(this.letter.program);
    gl.uniform1i(this.letter.at("u_shadow"), 0);
    gl.uniform3f(this.letter.at("u_wall"), wall[0] ** 2.2, wall[1] ** 2.2, wall[2] ** 2.2);
    gl.uniform2f(this.letter.at("u_light"), light.x, light.y);
    this.drawLetters(this.letter, letters, camera, { x: 0, y: 0 });
    gl.bindVertexArray(null);
  }

  private drawLetters({ program, at }: ReturnType<typeof compile>, letters: LetterLook[], camera: number, cast: { x: number; y: number }) {
    const { gl, width, height } = this;
    gl.useProgram(program);
    gl.uniform2f(at("u_size"), width, height);
    gl.uniform1f(at("u_camera"), camera);
    for (const letter of letters) {
      const ca = Math.cos(-letter.angle);
      const sa = Math.sin(-letter.angle);
      const cx = Math.cos(letter.tilt.x);
      const sx = Math.sin(letter.tilt.x);
      const cy = Math.cos(letter.tilt.y);
      const sy = Math.sin(letter.tilt.y);
      // Tilt towards the camera first, then roll on the wall.
      const turn = [cy, sx * sy, -cx * sy, 0, cx, sx, sy, -sx * cy, cx * cy];
      const rolled = [0, 1, 2].flatMap((c) => {
        const [x, y, z] = turn.slice(c * 3, c * 3 + 3);
        return [ca * x - sa * y, sa * x + ca * y, z];
      });
      gl.uniform3f(at("u_centre"), letter.x - width / 2, height / 2 - letter.y, letter.z ?? 0);
      gl.uniformMatrix3fv(at("u_turn"), false, rolled);
      gl.uniform2f(at("u_stretch"), letter.stretch.x, letter.stretch.y);
      gl.uniform1f(at("u_em"), letter.em);
      gl.uniform1f(at("u_air"), letter.air);
      gl.uniform1f(at("u_puff"), letter.puff);
      gl.uniform3f(at("u_poke"), letter.poke.x, letter.poke.y, letter.poke.depth);
      gl.uniform3fv(at("u_middle"), letter.scrap?.middle ?? WHOLE);
      gl.uniform2f(at("u_cast"), cast.x * letter.em, cast.y * letter.em);
      gl.uniform3f(at("u_colour"), letter.colour[0] ** 2.2, letter.colour[1] ** 2.2, letter.colour[2] ** 2.2);
      gl.bindVertexArray(letter.glyph.vertexArray);
      const { from, count } = letter.scrap ?? { from: 0, count: letter.glyph.count };
      if (letter.scrap) {
        gl.disable(gl.CULL_FACE);
        gl.enable(gl.SAMPLE_ALPHA_TO_COVERAGE);
      }
      gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_INT, from * Uint32Array.BYTES_PER_ELEMENT);
      if (letter.scrap) {
        gl.enable(gl.CULL_FACE);
        gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE);
      }
    }
  }

  dispose() {
    this.gl.getExtension("WEBGL_lose_context")?.loseContext();
  }
}
