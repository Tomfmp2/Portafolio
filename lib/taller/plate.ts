import { CHANCE, Shader, WHOLE_CANVAS, chanceTexture } from "@/lib/gl";
import { coverageOf, measureField } from "@/lib/measure-field";
import { BLOWS, PLACES, type Press } from "./press";

/**
 * A number plate: a sheet of metal with a yellow film, and letters raised by a die and
 * inked in black. Every pixel is lit as in a photo studio, with a large lamp that is
 * mirrored by the film. Lengths are pixels of the stage; y grows downwards.
 */

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Layout {
  width: number;
  height: number;
  /** Canvas pixels for each pixel of the stage. */
  ratio: number;
  /** Where each letter goes: its cell is as wide as asked, and keeps its shape. */
  places: Box[];
  /** The line of text under them is as large as it fits. */
  line: Box;
  bolts: { x: number; y: number }[];
}

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
const ROW = 6;
/** Cell of a letter in the texture: `pitch` is the part that takes up a place, and the rest overlaps the next one. */
const CELL = { width: 128, height: 232, pitch: 96, capital: 184, widest: 86, smooth: 3 };
/** Each of the lines that can go under them is a row of another texture. */
const LINE = { height: 84, capital: 45, spacing: 0.05, smooth: 1 };
/** A blow on the line is lighter than one on a letter. */
const STRENGTH = { letter: 1, line: 0.7 };
/** Distance from the edge of the sheet to the raised frame. */
const FRAME = 13;

const PLATE = `#version 300 es
precision highp float;
precision highp int;
const int PLACES = ${PLACES}, BLOWS = ${BLOWS};
uniform vec2 u_size;
uniform float u_ratio;
uniform vec4 u_place[PLACES];
/** Letter in the texture, how far it stands out and how much ink it has. */
uniform vec3 u_die[PLACES];
uniform vec4 u_lineBox;
/** Where its row starts and how much of the texture it takes, across and down. */
uniform vec3 u_lineRow;
uniform vec2 u_lineDie;
uniform vec4 u_bolts;
uniform vec2 u_tilt;
uniform vec4 u_blow[BLOWS];
uniform sampler2D u_letters;
uniform sampler2D u_text;
uniform sampler2D u_chance;
out vec4 o_colour;

const vec3 FILM = vec3(1.0, 0.560, 0.0), INK = vec3(0.0075), ZINC = vec3(0.60, 0.61, 0.64);
const float BOLT = 14.0, SLOT = 1.7;

float chance(ivec2 cell) { return texelFetch(u_chance, cell & ${CHANCE - 1}, 0).x; }
float noise(vec2 p) {
  ivec2 i = ivec2(floor(p));
  vec2 f = fract(p);
  f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  return mix(mix(chance(i), chance(i + ivec2(1, 0)), f.x), mix(chance(i + ivec2(0, 1)), chance(i + ivec2(1, 1)), f.x), f.y);
}

/** The field read with a smooth curve between its samples: with straight lines the light would show each one. */
float field(sampler2D map, vec2 uv) {
  vec2 size = vec2(textureSize(map, 0));
  vec2 at = uv * size - 0.5, f = fract(at), i = floor(at) + 0.5, g = 1.0 - f;
  vec2 w0 = g * g * g / 6.0, w1 = (4.0 - 6.0 * f * f + 3.0 * f * f * f) / 6.0, w3 = f * f * f / 6.0;
  vec2 near = w0 + w1, far = 1.0 - near;
  vec4 p = vec4(i - 1.0 + w1 / near, i + 1.0 + w3 / far) / size.xyxy;
  return near.y * (near.x * textureLod(map, p.xy, 0.0).r + far.x * textureLod(map, p.zy, 0.0).r)
    + far.y * (near.x * textureLod(map, p.xw, 0.0).r + far.x * textureLod(map, p.zw, 0.0).r);
}

/** Raised by a die: flat on top, with soft shoulders, and the sheet around it pulled down a little. */
float raised(float d, float soft) {
  return smoothstep(-soft, soft, d) - 0.06 * smoothstep(-soft * 3.6, -soft * 1.4, d) * smoothstep(soft * 0.4, -soft * 1.4, d);
}

/** Ink is rolled over the top: it does not reach down the sides. */
float inked(float d, float soft) { return smoothstep(-0.65, 0.65, d - soft * 0.55); }

/** Height of the sheet and ink on it. */
vec2 sheet(vec2 p) {
  float height = 0.0, ink = 0.0;
  for (int i = 0; i < PLACES; i++) {
    vec4 place = u_place[i];
    vec2 q = (p - place.xy) / place.zw + 0.5;
    if (u_die[i].x < 0.0 || q.x < 0.0 || q.y < 0.0 || q.x > 1.0 || q.y > 1.0) continue;
    float d = field(u_letters, (vec2(mod(u_die[i].x, ${ROW}.0), floor(u_die[i].x / ${ROW}.0)) + q) / ${ROW}.0) * place.w * ${ROW}.0;
    float soft = place.w * 0.016;
    height += raised(d, soft) * u_die[i].y * place.w * 0.022;
    ink = max(ink, inked(d, soft) * u_die[i].z);
  }
  vec2 q = (p - u_lineBox.xy) / u_lineBox.zw + 0.5;
  if (u_lineDie.x > 0.0 && q.x > 0.0 && q.y > 0.0 && q.x < 1.0 && q.y < 1.0) {
    float d = field(u_text, vec2(q.x * u_lineRow.y, u_lineRow.x + q.y * u_lineRow.z)) * u_lineBox.w / u_lineRow.z;
    float soft = u_lineBox.w * 0.019;
    height += raised(d, soft) * u_lineDie.x * u_lineBox.w * 0.028;
    ink = max(ink, inked(d, soft) * u_lineDie.y);
  }
  // The frame, near the edge.
  vec2 half_ = u_size * 0.5 - ${FRAME}.0 - 26.0;
  vec2 corner = abs(p - u_size * 0.5) - half_;
  float edge = 2.6 - abs(length(max(corner, 0.0)) + min(max(corner.x, corner.y), 0.0) - 26.0);
  height += raised(edge, 2.4) * 3.6;
  ink = max(ink, smoothstep(-0.4, 0.8, edge));
  // No sheet of metal is really flat, and it rings when it is hit.
  height += 5.0 * noise(p / 330.0 + 3.0) + 1.1 * noise(p / 96.0 + 40.0);
  for (int i = 0; i < BLOWS; i++) {
    if (u_blow[i].w == 0.0) break;
    float reach = distance(p, u_blow[i].xy);
    height += u_blow[i].w * 9.0 * sin(reach * 0.040 - u_blow[i].z * 46.0) * exp(-reach * 0.0055 - u_blow[i].z * 8.5);
  }
  return vec2(height, ink);
}

float panel(vec2 at, vec2 centre, vec2 size, float soft) {
  vec2 q = smoothstep(size + soft, size - soft, abs(at - centre));
  return q.x * q.y;
}

/** The studio that is mirrored: a large lamp above, a narrow one on the right and a dark floor. */
vec3 studio(vec3 ray) {
  vec2 at = ray.xy / max(ray.z, 0.18);
  // Where the metal bends within a pixel, that pixel mirrors a wide piece of the studio: without this it would sparkle.
  float spread = min(length(fwidth(at)), 1.5);
  return vec3(1.0, 0.985, 0.95) * panel(at, vec2(-0.26, -0.44), vec2(0.62, 0.17), 0.13 + spread) / (1.0 + spread * 2.0)
    + vec3(0.92, 0.96, 1.0) * panel(at, vec2(1.35, 0.05), vec2(0.17, 0.8), 0.07 + spread) / (1.0 + spread * 2.0) * 0.55
    + vec3(0.10) * smoothstep(0.9, -1.4, at.y);
}

/** The slotted head of a bolt, and how much of the pixel it covers. */
vec4 bolt(vec2 away, float turn, vec3 lamp) {
  float reach = length(away) / BOLT;
  vec2 across = vec2(sin(turn), cos(turn));
  float side = dot(away, across);
  float groove = smoothstep(SLOT + 0.7, SLOT - 0.7, abs(side));
  vec3 n = normalize(vec3(away / BOLT * (0.35 + 1.5 * smoothstep(0.62, 1.0, reach)), 1.0));
  float lit = 0.30 + 0.75 * max(dot(n, lamp), 0.0);
  vec3 colour = ZINC * (0.55 * lit + 1.1 * studio(vec3(n.xy * 1.4 + u_tilt, 1.0)).g);
  colour = mix(colour, ZINC * 0.04, groove);
  // The edge of the groove that looks at the lamp.
  colour += ZINC * 0.5 * smoothstep(0.9, 0.0, abs(side + sign(across.y) * -(SLOT + 0.9)));
  return vec4(colour, smoothstep(1.0 + 0.7 / BOLT, 1.0 - 0.7 / BOLT, reach));
}

void main() {
  vec2 p = vec2(gl_FragCoord.x, u_size.y * u_ratio - gl_FragCoord.y) / u_ratio;
  float e = 1.1;
  vec2 here = sheet(p);
  vec2 slope = (vec2(sheet(p + vec2(e, 0.0)).x, sheet(p + vec2(0.0, e)).x) - here.x) / e;
  float film = 1.0 - here.y;
  vec3 albedo = mix(INK, FILM, film);
  // The tiny glass beads that make the film shine at night.
  float bead = chance(ivec2(p * 1.7));
  albedo *= 1.0 + film * (bead - 0.5) * 0.07;
  vec3 lamp = normalize(vec3(-0.38, -0.62, 0.78));

  vec3 n = normalize(vec3(-slope, 1.0));
  vec3 eye = normalize(vec3((u_size * 0.5 - p) / u_size.y * 0.62, 1.0));
  vec3 ray = reflect(-eye, n);
  ray.xy += u_tilt;
  float facing = max(dot(n, lamp), 0.0);
  // What stands out casts a short shadow on the sheet.
  float shadow = smoothstep(0.0, 7.0, sheet(p + lamp.xy * 11.0).x - here.x);
  // The lamp is close: its light falls off across the sheet.
  float near = 1.16 - 0.34 * length((p / u_size - vec2(0.3, 0.12)) * vec2(0.8, 1.0));
  vec3 colour = albedo * (0.42 + 0.86 * facing * (1.0 - 0.55 * shadow)) * near;
  float mirror = 0.045 + 0.955 * pow(1.0 - max(dot(n, eye), 0.0), 5.0);
  colour += studio(ray) * mirror * 6.4 * (1.0 + film * (bead - 0.5) * 0.5);

  for (int i = 0; i < 2; i++) {
    vec2 away = p - (i == 0 ? u_bolts.xy : u_bolts.zw);
    if (length(away) > BOLT * 2.4) continue;
    colour *= 1.0 - 0.6 * smoothstep(BOLT * 1.55, BOLT * 0.8, length(away + lamp.xy * 7.0));
    vec4 head = bolt(away, i == 0 ? 0.6 : -0.95, lamp);
    colour = mix(colour, head.rgb, head.a);
  }

  colour = colour / (1.0 + max(max(colour.r, colour.g), colour.b) * 0.10);
  float dither = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  o_colour = vec4(pow(colour, vec3(1.0 / 2.2)) + (dither - 0.5) / 220.0, 1.0);
}`;

export class Plate {
  private readonly gl: WebGL2RenderingContext;
  private readonly shader: Shader;
  private readonly calls = new AbortController();
  private readonly textures: { letters: WebGLTexture | null; lines: WebGLTexture | null; chance: WebGLTexture };
  private readonly lines: { text: string; width: number }[];
  private linesWidth = 1;
  private layout: Layout | null = null;

  /** `lines` are the ones that will be stamped under the letters. */
  static create(canvas: HTMLCanvasElement, family: string, lines: string[]) {
    const gl = canvas.getContext("webgl2", { alpha: false, antialias: false, depth: false });
    return gl && new Plate(gl, family, lines);
  }

  private constructor(gl: WebGL2RenderingContext, family: string, lines: string[]) {
    this.gl = gl;
    this.shader = new Shader(gl, WHOLE_CANVAS, PLATE);
    gl.bindVertexArray(gl.createVertexArray());
    this.textures = { letters: null, lines: null, chance: chanceTexture(gl) };
    this.cutLetters(family);
    this.lines = lines.map((text) => ({ text, width: 0 }));
    this.cutLines(family);
  }

  private cutLetters(family: string) {
    const sheet = document.createElement("canvas");
    sheet.width = CELL.width * ROW;
    sheet.height = CELL.height * Math.ceil(ALPHABET.length / ROW);
    const pen = sheet.getContext("2d", { willReadFrequently: true })!;
    pen.font = `700 200px ${family}`;
    const capital = pen.measureText("H").actualBoundingBoxAscent;
    const tall = CELL.capital / capital;
    Array.from(ALPHABET).forEach((letter, i) => {
      const { actualBoundingBoxLeft: left, actualBoundingBoxRight: right } = pen.measureText(letter);
      const wide = Math.min(tall * 0.8, CELL.widest / (left + right));
      pen.setTransform(wide, 0, 0, tall, ((i % ROW) + 0.5) * CELL.width, Math.floor(i / ROW) * CELL.height + (CELL.height + CELL.capital) / 2);
      pen.fillText(letter, (left - right) / 2, 0);
    });
    measureField({ ...coverageOf(pen), smooth: CELL.smooth }, this.calls.signal, (field) => {
      this.textures.letters = this.field(sheet, field);
    });
  }

  get ready() {
    return this.shader.ready && !!this.textures.letters && !!this.textures.lines;
  }

  private cutLines(family: string) {
    const sheet = document.createElement("canvas");
    const pen = sheet.getContext("2d", { willReadFrequently: true })!;
    const style = () => {
      pen.font = `700 100px ${family}`;
      pen.letterSpacing = `${LINE.spacing * 100}px`;
    };
    style();
    const scale = LINE.capital / pen.measureText("H").actualBoundingBoxAscent;
    this.lines.forEach((line) => {
      line.width = Math.ceil(pen.measureText(line.text).width * scale + LINE.height * 0.4);
    });
    sheet.width = this.linesWidth = Math.max(...this.lines.map(({ width }) => width));
    sheet.height = LINE.height * this.lines.length;
    // A canvas forgets everything when its size changes.
    style();
    this.lines.forEach(({ text }, row) => {
      pen.setTransform(scale, 0, 0, scale, LINE.height * 0.2, row * LINE.height + (LINE.height + LINE.capital) / 2 + 4);
      pen.fillText(text, 0, 0);
    });
    measureField({ ...coverageOf(pen), smooth: LINE.smooth }, this.calls.signal, (field) => {
      this.textures.lines = this.field(sheet, field);
    });
  }

  arrange(layout: Layout) {
    this.layout = layout;
  }

  draw({ dies, blows }: Press, tilt: { x: number; y: number }) {
    const { gl, shader, layout, textures } = this;
    if (!layout) return;
    const width = Math.round(layout.width * layout.ratio);
    const height = Math.round(layout.height * layout.ratio);
    if (gl.canvas.width !== width || gl.canvas.height !== height) Object.assign(gl.canvas, { width, height });
    gl.viewport(0, 0, width, height);
    shader.use();
    [textures.letters, textures.lines, textures.chance].forEach((texture, unit) => {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, texture);
    });
    gl.uniform1i(shader.at("u_letters"), 0);
    gl.uniform1i(shader.at("u_text"), 1);
    gl.uniform1i(shader.at("u_chance"), 2);
    gl.uniform2f(shader.at("u_size"), layout.width, layout.height);
    gl.uniform1f(shader.at("u_ratio"), layout.ratio);
    gl.uniform4fv(shader.at("u_place"), layout.places.flatMap(({ x, y, width }) => [x, y, (width * CELL.width) / CELL.pitch, (width * CELL.height) / CELL.pitch]));
    gl.uniform3fv(shader.at("u_die"), dies.slice(0, PLACES).flatMap(({ mark, height, ink }) => [mark ? ALPHABET.indexOf(mark) : -1, height, ink]));
    // The text keeps its shape: it is as large as it fits in its box.
    const line = dies[PLACES];
    const row = Math.max(0, this.lines.findIndex(({ text }) => text === line.mark));
    const long = this.lines[row].width;
    const fit = Math.min(layout.line.width / long, layout.line.height / LINE.height);
    gl.uniform4f(shader.at("u_lineBox"), layout.line.x, layout.line.y, long * fit, LINE.height * fit);
    gl.uniform3f(shader.at("u_lineRow"), row / this.lines.length, long / this.linesWidth, 1 / this.lines.length);
    gl.uniform2f(shader.at("u_lineDie"), line.mark ? line.height : 0, line.ink);
    gl.uniform4fv(shader.at("u_bolts"), layout.bolts.flatMap(({ x, y }) => [x, y]));
    gl.uniform2f(shader.at("u_tilt"), tilt.x, tilt.y);
    gl.uniform4fv(shader.at("u_blow"), Array.from({ length: BLOWS }, (_, i) => blows[i]).flatMap((blow) => {
      if (!blow) return [0, 0, 0, 0];
      const { x, y } = layout.places[blow.place] ?? layout.line;
      return [x, y, blow.age, layout.places[blow.place] ? STRENGTH.letter : STRENGTH.line];
    }));
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  dispose() {
    this.calls.abort();
  }

  private field({ width, height }: HTMLCanvasElement, field: Float32Array) {
    const { gl } = this;
    const texture = gl.createTexture()!;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16F, width, height, 0, gl.RED, gl.FLOAT, field);
    for (const [name, value] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, name, value);
    return texture;
  }
}
