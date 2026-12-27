import { Shader, WHOLE_CANVAS } from "@/lib/gl";
import { LIGHT } from "./light";

/**
 * A ball of crystal resting on a poster. What is under it is seen through a real
 * refraction, one per colour, and the glass reflects the window that lights it.
 * The canvas is transparent: around the ball it only paints its shadow and the
 * light that crosses the glass, which come from tools/vidrio/luz.mjs.
 *
 * Lengths are pixels of the stage; y grows downwards.
 */

/**
 * What bends the picture is a dome and not a whole ball, which would turn it upside
 * down: its height for a radius of 1, and the two powers of its profile.
 */
const SHAPE = { height: 0.6, a: 2.3, b: 2.1 };
export interface Dome {
  x: number;
  y: number;
  radius: number;
  /** 1 is the whole dome and 0 a sheet of glass, which does not bend anything. */
  height: number;
}

export interface Frame { left: number; top: number; width: number; height: number }

const SHARED = `
uniform vec2 u_canvas;
uniform float u_ratio;
uniform vec4 u_dome;
uniform sampler2D u_light;
/** Light that lands on the paper around the ball, where 1 is paper with nothing on it. */
vec3 landed(vec2 q) {
  vec3 e = texture(u_light, q / ${LIGHT.reach.toFixed(1)} * 0.5 + 0.5).rgb;
  float far = max(abs(q.x), abs(q.y));
  return mix(e * e * ${LIGHT.top.toFixed(1)}, vec3(1.0), smoothstep(2.6, 2.95, far));
}
/** Light that the ball gathers on what is under it: more on the side away from the window. */
float gathered(vec2 q) {
  float along = dot(q, vec2(${(0.53 / Math.hypot(0.53, 0.61)).toFixed(3)}, ${(0.61 / Math.hypot(0.53, 0.61)).toFixed(3)}));
  return 0.62 + 0.75 * smoothstep(-0.75, 0.85, along);
}`;

const GLASS = `#version 300 es
precision highp float;
uniform vec4 u_photo;
uniform sampler2D u_site;
uniform vec3 u_paper;
out vec4 o_colour;
${SHARED}

const vec3 WINDOW = normalize(vec3(${LIGHT.window.join(", ")}));

vec3 site(vec2 px) { return pow(texture(u_site, (px - u_photo.xy) / u_photo.zw).rgb, vec3(2.2)); }

float pane(vec2 at, vec2 half_, float soft) {
  vec2 d = smoothstep(half_ + soft, half_ - soft, abs(at));
  return d.x * d.y;
}

/** What the glass reflects: a room with one large window, a narrow one behind, and the paper itself. */
vec3 room(vec3 m) {
  vec3 paper = pow(u_paper, vec3(2.2));
  vec3 colour = mix(paper * 0.85, vec3(0.62, 0.55, 0.56), smoothstep(-0.15, 0.5, m.z)) * (0.55 + 0.45 * smoothstep(0.6, -0.8, m.y));
  vec3 u = normalize(cross(vec3(0.0, -1.0, 0.0), WINDOW)), v = cross(WINDOW, u);
  float ahead = dot(m, WINDOW);
  if (ahead > 0.0) {
    vec2 at = vec2(dot(m, u), dot(m, v)) / ahead;
    // Two by two panes.
    vec2 cell = abs(at) - vec2(0.225, 0.275);
    colour += vec3(1.0, 0.985, 0.96) * 17.0 * pane(cell, vec2(0.195, 0.245), 0.014);
  }
  vec3 back = normalize(vec3(0.80, 0.34, 0.30));
  float other = dot(m, back);
  if (other > 0.0) {
    vec3 s = normalize(cross(vec3(0.0, -1.0, 0.0), back)), t = cross(back, s);
    colour += vec3(1.0, 0.95, 0.96) * 5.0 * pane(vec2(dot(m, s), dot(m, t)) / other, vec2(0.11, 0.8), 0.05);
  }
  return colour;
}

void main() {
  vec2 px = vec2(gl_FragCoord.x, u_canvas.y - gl_FragCoord.y) / u_ratio;
  vec2 q = (px - u_dome.xy) / u_dome.z;
  float r = length(q), tall = u_dome.w;
  float dot_ = 0.75 / (u_dome.z * u_ratio);
  float inside = 1.0 - smoothstep(1.0 - dot_, 1.0 + dot_, r);

  // Around it: what the dome takes from the light and what it gives back.
  vec4 around = vec4(0.0);
  if (inside < 1.0) {
    // On coloured paper a shadow keeps the colour, and the focus does not burn it.
    vec3 k = mix(vec3(0.58, 0.40, 0.46), vec3(1.0), landed(q));
    k /= 1.0 + 0.56 * max(k - 1.0, 0.0);
    k *= mix(vec3(1.0), vec3(0.72, 0.55, 0.60), exp(-(r - 1.0) * 10.0));
    k = pow(mix(vec3(1.0), k, tall), vec3(1.0 / 2.2));
    float least = min(1.0, min(k.r, min(k.g, k.b)));
    around = vec4(u_paper * (k - least), 1.0 - least);
  }

  vec3 glass = vec3(0.0);
  if (inside > 0.0) {
    float s = clamp(r, 1e-4, 0.9992);
    float f = 1.0 - pow(s, ${SHAPE.a.toFixed(2)});
    float h = ${SHAPE.height.toFixed(2)} * pow(f, ${(1 / SHAPE.b).toFixed(5)}) * tall;
    float steep = ${((SHAPE.height * SHAPE.a) / SHAPE.b).toFixed(5)} * pow(f, ${(1 / SHAPE.b - 1).toFixed(5)}) * pow(s, ${(SHAPE.a - 1).toFixed(2)}) * tall;
    vec3 n = normalize(vec3(q / s * steep, 1.0));
    vec3 below;
    float shine;
    for (int c = 0; c < 3; c++) {
      vec3 t = refract(vec3(0.0, 0.0, -1.0), n, 1.0 / (1.475 + 0.028 * float(c)));
      vec2 base = q + t.xy * (h / -t.z);
      below[c] = site(u_dome.xy + base * u_dome.z)[c];
      if (c == 1) shine = gathered(base);
    }
    below *= mix(1.0, shine, tall);
    // The base shows as a darker line where the glass ends.
    below *= 1.0 - 0.5 * tall * smoothstep(0.962, 0.995, r);
    float bounce = 0.04 + 0.96 * pow(1.0 - n.z, 5.0);
    vec3 m = vec3(0.0, 0.0, -1.0) + 2.0 * n.z * n;
    glass = mix(below, room(m), bounce * smoothstep(0.1, 0.8, tall));
    glass = pow(glass / (1.0 + max(max(glass.r, glass.g), glass.b) * 0.05), vec3(1.0 / 2.2));
  }
  o_colour = mix(around, vec4(min(glass, vec3(1.0)), 1.0), inside);
}`;

const FLAKE_VERTEX = `#version 300 es
precision highp float;
layout(location = 0) in vec4 a_flake;
out float v_shade;
${SHARED}
void main() {
  // Glass makes what is deeper look larger and further from the centre.
  vec2 seen = a_flake.xy * mix(1.22, 1.04, a_flake.z);
  float r = length(seen);
  vec2 px = u_dome.xy + seen * u_dome.z;
  gl_Position = vec4(px * u_ratio / u_canvas * vec2(2.0, -2.0) + vec2(-1.0, 1.0), 0.0, 1.0);
  gl_PointSize = a_flake.w * u_dome.z * u_ratio * 2.0;
  v_shade = 0.75 * gathered(a_flake.xy) * (1.0 - smoothstep(0.78, 0.95, r)) * smoothstep(0.3, 0.9, u_dome.w);
}`;

const FLAKE = `#version 300 es
precision mediump float;
in float v_shade;
out vec4 o_colour;
void main() {
  vec2 at = gl_PointCoord * 2.0 - 1.0;
  float disc = smoothstep(1.0, 0.35, length(at)) * min(v_shade, 1.0);
  o_colour = vec4(vec3(1.0, 0.97, 0.96) * (0.90 - 0.14 * (at.x + at.y)), 1.0) * disc;
}`;

export class Glass {
  private readonly gl: WebGL2RenderingContext;
  private readonly paper: readonly [number, number, number];
  private readonly glass: Shader;
  private readonly flake: Shader;
  private readonly buffer: WebGLBuffer;
  private readonly none: WebGLVertexArrayObject;
  private readonly points: WebGLVertexArrayObject;
  private loaded = false;
  private size = { width: 1, height: 1 };
  private ratio = 1;
  private photo: Frame = { left: 0, top: 0, width: 1, height: 1 };

  static create(canvas: HTMLCanvasElement, paper: readonly [number, number, number]) {
    const gl = canvas.getContext("webgl2", { alpha: true, antialias: false, depth: false, premultipliedAlpha: true });
    return gl && new Glass(gl, paper);
  }

  private constructor(gl: WebGL2RenderingContext, paper: readonly [number, number, number]) {
    this.gl = gl;
    this.paper = paper;
    this.glass = new Shader(gl, WHOLE_CANVAS, GLASS);
    this.flake = new Shader(gl, FLAKE_VERTEX, FLAKE);
    this.none = gl.createVertexArray()!;
    this.points = gl.createVertexArray()!;
    this.buffer = gl.createBuffer()!;
    gl.bindVertexArray(this.points);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  }

  get ready() {
    return this.loaded && this.glass.ready && this.flake.ready;
  }

  /** The picture of the site, and the one with the light. */
  load(site: ImageBitmap, light: ImageBitmap) {
    const { gl } = this;
    ([[site, gl.LINEAR_MIPMAP_LINEAR], [light, gl.LINEAR]] as const).forEach(([picture, filter], unit) => {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.deleteTexture(gl.getParameter(gl.TEXTURE_BINDING_2D));
      gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, picture);
      for (const [name, value] of [[gl.TEXTURE_MIN_FILTER, filter], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, name, value);
      if (filter === gl.LINEAR_MIPMAP_LINEAR) gl.generateMipmap(gl.TEXTURE_2D);
    });
    this.loaded = true;
  }

  /** Size of the stage, canvas pixels for each of its pixels, and where the picture of the site falls on it. */
  resize(width: number, height: number, ratio: number, photo: Frame) {
    this.ratio = ratio;
    this.photo = photo;
    this.size = { width: Math.round(width * ratio), height: Math.round(height * ratio) };
  }

  /** `flakes` holds x, y and depth inside the dome, from 0 to 1, and size, four numbers for each one. */
  draw(dome: Dome, flakes: Float32Array | null) {
    const { gl, ratio, photo, size: { width, height } } = this;
    // Not before: while the programs compile, changing the size would make the page wait for them.
    if (gl.canvas.width !== width || gl.canvas.height !== height) Object.assign(gl.canvas, { width, height });
    gl.viewport(0, 0, width, height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);

    const reach = dome.radius * LIGHT.reach * ratio;
    const left = Math.max(0, Math.floor(dome.x * ratio - reach));
    const right = Math.min(width, Math.ceil(dome.x * ratio + reach));
    const low = Math.max(0, Math.floor(height - dome.y * ratio - reach));
    const high = Math.min(height, Math.ceil(height - dome.y * ratio + reach));
    if (right <= left || high <= low) return;
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(left, low, right - left, high - low);

    this.begin(this.glass, dome);
    gl.bindVertexArray(this.none);
    gl.uniform1i(this.glass.at("u_site"), 0);
    gl.uniform3fv(this.glass.at("u_paper"), this.paper);
    gl.uniform4f(this.glass.at("u_photo"), photo.left, photo.top, photo.width, photo.height);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    if (flakes && dome.height > 0.3) {
      this.begin(this.flake, dome);
      gl.bindVertexArray(this.points);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
      gl.bufferData(gl.ARRAY_BUFFER, flakes, gl.DYNAMIC_DRAW);
      gl.drawArrays(gl.POINTS, 0, flakes.length / 4);
    }
    gl.disable(gl.SCISSOR_TEST);
  }

  private begin(shader: Shader, dome: Dome) {
    const { gl } = this;
    shader.use();
    gl.uniform1i(shader.at("u_light"), 1);
    gl.uniform2f(shader.at("u_canvas"), gl.canvas.width, gl.canvas.height);
    gl.uniform1f(shader.at("u_ratio"), this.ratio);
    gl.uniform4f(shader.at("u_dome"), dome.x, dome.y, dome.radius, dome.height);
  }
}
