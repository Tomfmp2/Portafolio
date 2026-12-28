import { CHANCE, Shader, WHOLE_CANVAS, chanceTexture } from "@/lib/gl";
import { coverageOf, measureField } from "@/lib/measure-field";
import { BLOWS, PLACES, type Press } from "./press";

/**
 * A number plate: a sheet of metal with a yellow film, and letters raised by a die and
 * inked in black. Every pixel is lit as in a photo studio, with a large lamp that is
 * mirrored by the film. Lengths are pixels of the stage; y grows downwards.
 */

/** Something on the stage, by its centre. */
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
  /** Where each letter goes: its die is as wide as asked, and keeps its shape. */
  places: Box[];
  /** The line of text under them is as large as it fits. */
  line: Box;
  bolts: Box[];
}

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
const ROW = 6;
/** Cell of a letter in the texture: `pitch` is the part that takes up a place, and the rest overlaps the next one. */
const LETTER = { width: 128, height: 232, pitch: 96, capital: 184, widest: 86, smooth: 2 };
/** Every line that can go under them has a cell of its own below the letters. */
const LINE = { height: 84, capital: 45, spacing: 0.05, margin: 17, smooth: 1 };
/** How each one bends the metal, as shares of the height of its cell, and how hard it is hit. */
const DIE = { letter: { shoulder: 0.016, depth: 0.022, blow: 1 }, line: { shoulder: 0.019, depth: 0.028, blow: 0.7 } };
/** For the metal, the line is one more letter. */
const DIES = PLACES + 1;
/** Points of the sheet that are measured for each pixel: itself, two beside it to know its slope and one towards the lamp. */
const SAMPLES = 4;
/** Distance from the edge of the sheet to the raised frame, in pixels and at most as a share of its width: on a phone the header goes inside. */
const FRAME = { most: 13, share: 0.021 };

const PLATE = `#version 300 es
precision highp float;
precision highp int;
uniform vec2 u_size;
uniform float u_ratio;
/** Dies, samples and blows. If the driver knew them it would write out every turn of the loops, and take half a second to compile. */
uniform ivec3 u_turns;
/** Centre and size of each die on the stage, its cell in the texture, and how far it stands out, its ink and the width of its shoulder. */
uniform vec4 u_place[${DIES}];
uniform vec4 u_cell[${DIES}];
uniform vec3 u_die[${DIES}];
uniform vec4 u_bolts;
uniform vec2 u_tilt;
/** Where each blow fell, the seconds since then and its strength. */
uniform vec4 u_blow[${BLOWS}];
uniform sampler2D u_dies;
uniform sampler2D u_chance;
out vec4 o_colour;

const vec3 FILM = vec3(1.0, 0.560, 0.0), INK = vec3(0.0075), ZINC = vec3(0.60, 0.61, 0.64);
const vec3 LAMP = vec3(-0.3563, -0.5813, 0.7313);
const float BOLT = 14.0, SLOT = 1.7, NEXT = 1.1;

float chance(ivec2 cell) { return texelFetch(u_chance, cell & ${CHANCE - 1}, 0).x; }
float noise(vec2 p) {
  ivec2 i = ivec2(floor(p));
  vec2 f = fract(p);
  f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  return mix(mix(chance(i), chance(i + ivec2(1, 0)), f.x), mix(chance(i + ivec2(0, 1)), chance(i + ivec2(1, 1)), f.x), f.y);
}

/** The field read with a smooth curve between its samples: with straight lines the light would show each one. */
float field(vec2 uv) {
  vec2 size = vec2(textureSize(u_dies, 0));
  vec2 at = uv * size - 0.5, f = fract(at), i = floor(at) + 0.5, g = 1.0 - f;
  vec2 w0 = g * g * g / 6.0, w1 = (4.0 - 6.0 * f * f + 3.0 * f * f * f) / 6.0, w3 = f * f * f / 6.0;
  vec2 near = w0 + w1, far = 1.0 - near;
  vec4 p = vec4(i - 1.0 + w1 / near, i + 1.0 + w3 / far) / size.xyxy;
  return near.y * (near.x * textureLod(u_dies, p.xy, 0.0).r + far.x * textureLod(u_dies, p.zy, 0.0).r)
    + far.y * (near.x * textureLod(u_dies, p.xw, 0.0).r + far.x * textureLod(u_dies, p.zw, 0.0).r);
}

/** Raised by a die: flat on top, with soft shoulders, and the sheet around it pulled down a little. */
float raised(float d, float shoulder) {
  return smoothstep(-shoulder, shoulder, d) - 0.06 * smoothstep(-shoulder * 3.6, -shoulder * 1.4, d) * (1.0 - smoothstep(-shoulder * 1.4, shoulder * 0.4, d));
}

/** Height of the sheet and ink on it. The ink is rolled over the top: it does not reach down the sides. */
vec2 sheet(vec2 p) {
  float height = 0.0, ink = 0.0;
  for (int i = 0; i < u_turns.x; i++) {
    vec2 q = (p - u_place[i].xy) / u_place[i].zw + 0.5;
    if (u_die[i].y == 0.0 || q != clamp(q, 0.0, 1.0)) continue;
    float d = field(u_cell[i].xy + q * u_cell[i].zw) * u_place[i].w;
    height += raised(d, u_die[i].z) * u_die[i].x;
    ink = max(ink, smoothstep(-0.65, 0.65, d - u_die[i].z * 0.55) * u_die[i].y);
  }
  // The frame, near the edge.
  vec2 corner = abs(p - u_size * 0.5) - u_size * 0.5 + min(${FRAME.most}.0, u_size.x * ${FRAME.share}) + 26.0;
  float edge = 2.6 - abs(length(max(corner, 0.0)) + min(max(corner.x, corner.y), 0.0) - 26.0);
  height += raised(edge, 2.4) * 3.6;
  ink = max(ink, smoothstep(-0.4, 0.8, edge));
  // No sheet of metal is really flat, and it rings when it is hit.
  height += 5.0 * noise(p / 330.0 + 3.0) + 1.1 * noise(p / 96.0 + 40.0);
  for (int i = 0; i < u_turns.z; i++) {
    float reach = distance(p, u_blow[i].xy);
    height += u_blow[i].w * 9.0 * sin(reach * 0.040 - u_blow[i].z * 46.0) * exp(-reach * 0.0055 - u_blow[i].z * 8.5);
  }
  return vec2(height, ink);
}

float panel(vec2 at, vec2 centre, vec2 size, float soft) {
  vec2 q = 1.0 - smoothstep(size - soft, size + soft, abs(at - centre));
  return q.x * q.y;
}

/**
 * The studio that is mirrored: a large lamp above, a narrow one on the right and a dark floor.
 * Where the metal bends sharply a wide spread of it fits in one pixel, and it would sparkle.
 */
vec3 studio(vec2 at, float spread) {
  return (vec3(1.0, 0.985, 0.95) * panel(at, vec2(-0.26, -0.44), vec2(0.62, 0.17), 0.13 + spread)
    + vec3(0.51, 0.53, 0.55) * panel(at, vec2(1.35, 0.05), vec2(0.17, 0.8), 0.07 + spread)) / (1.0 + spread * 2.0)
    + 0.10 * (1.0 - smoothstep(-1.4, 0.9, at.y));
}

/** The slotted head of a bolt, and how much of the pixel it covers. */
vec4 bolt(vec2 away, float turn) {
  float reach = length(away) / BOLT;
  float side = dot(away, vec2(sin(turn), cos(turn)));
  vec3 n = normalize(vec3(away / BOLT * (0.35 + 1.5 * smoothstep(0.62, 1.0, reach)), 1.0));
  vec3 colour = ZINC * (0.165 + 0.41 * max(dot(n, LAMP), 0.0) + 1.1 * studio(n.xy * 1.4 + u_tilt, 0.1).g);
  colour = mix(ZINC * 0.04, colour, smoothstep(SLOT - 0.7, SLOT + 0.7, abs(side)));
  // The edge of the groove that looks at the lamp.
  colour += ZINC * 0.5 * (1.0 - smoothstep(0.0, 0.9, abs(side - SLOT - 0.9)));
  return vec4(colour, 1.0 - smoothstep(1.0 - 0.7 / BOLT, 1.0 + 0.7 / BOLT, reach));
}

void main() {
  vec2 p = vec2(gl_FragCoord.x, u_size.y * u_ratio - gl_FragCoord.y) / u_ratio;
  vec4 heights = vec4(0.0);
  float ink = 0.0;
  for (int k = 0; k < u_turns.y; k++) {
    vec2 at = k == 0 ? p : k == 1 ? p + vec2(NEXT, 0.0) : k == 2 ? p + vec2(0.0, NEXT) : p + LAMP.xy * 11.0;
    vec2 found = sheet(at);
    heights += found.x * vec4(equal(ivec4(k), ivec4(0, 1, 2, 3)));
    if (k == 0) ink = found.y;
  }
  float film = 1.0 - ink;
  // The tiny glass beads that make the film shine at night.
  float bead = (chance(ivec2(p * 1.7)) - 0.5) * film;
  vec3 albedo = mix(INK, FILM, film) * (1.0 + bead * 0.07);

  vec3 n = normalize(vec3((heights.x - heights.yz) / NEXT, 1.0));
  vec3 eye = normalize(vec3((u_size * 0.5 - p) / u_size.y * 0.62, 1.0));
  vec3 ray = reflect(-eye, n);
  vec2 mirrored = (ray.xy + u_tilt) / max(ray.z, 0.18);
  // What stands out casts a short shadow on the sheet.
  float shadow = smoothstep(0.0, 7.0, heights.w - heights.x);
  // The lamp is close: its light falls off across the sheet.
  float near = 1.16 - 0.34 * length((p / u_size - vec2(0.3, 0.12)) * vec2(0.8, 1.0));
  vec3 colour = albedo * (0.42 + 0.86 * max(dot(n, LAMP), 0.0) * (1.0 - 0.55 * shadow)) * near;
  float mirror = 0.045 + 0.955 * pow(1.0 - max(dot(n, eye), 0.0), 5.0);
  colour += studio(mirrored, min(length(fwidth(mirrored)), 1.5)) * mirror * 6.4 * (1.0 + bead * 0.5);

  // The nearest bolt, over its shadow.
  bool first = distance(p, u_bolts.xy) < distance(p, u_bolts.zw);
  vec2 away = p - (first ? u_bolts.xy : u_bolts.zw);
  colour *= 0.4 + 0.6 * smoothstep(BOLT * 0.8, BOLT * 1.55, length(away + LAMP.xy * 7.0));
  vec4 head = bolt(away, first ? 0.6 : -0.95);
  colour = mix(colour, head.rgb, head.a);

  colour = colour / (1.0 + max(max(colour.r, colour.g), colour.b) * 0.10);
  float dither = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  o_colour = vec4(pow(colour, vec3(1.0 / 2.2)) + (dither - 0.5) / 220.0, 1.0);
}`;

/** Where a die is in the texture. */
interface Cell {
  left: number;
  top: number;
  width: number;
  height: number;
}

export class Plate {
  private readonly gl: WebGL2RenderingContext;
  private readonly shader: Shader;
  private readonly family: string;
  private readonly cells = new Map<string, Cell>();
  private readonly size: { width: number; height: number };
  private readonly dies: WebGLTexture;
  private readonly chance: WebGLTexture;
  /** Marks whose die is ready. */
  private readonly cut = new Set<string>();
  private disposed = false;
  /** Called each time that there is another die. */
  onCut: (mark: string) => void = () => {};
  private layout: Layout | null = null;

  /** `lines` are all the ones that can go under the letters, and `first`, the marks that will be stamped before any other. */
  static create(canvas: HTMLCanvasElement, family: string, lines: string[], first: string[]) {
    const gl = canvas.getContext("webgl2", { alpha: false, antialias: false, depth: false });
    return gl && new Plate(gl, family, lines, first);
  }

  private constructor(gl: WebGL2RenderingContext, family: string, lines: string[], first: string[]) {
    this.gl = gl;
    this.family = family;
    this.shader = new Shader(gl, WHOLE_CANVAS, PLATE);
    gl.bindVertexArray(gl.createVertexArray());

    Array.from(ALPHABET).forEach((letter, i) => {
      this.cells.set(letter, { left: (i % ROW) * LETTER.width, top: Math.floor(i / ROW) * LETTER.height, width: LETTER.width, height: LETTER.height });
    });
    const under = Math.ceil(ALPHABET.length / ROW) * LETTER.height;
    const pen = document.createElement("canvas").getContext("2d")!;
    const scale = this.lineStyle(pen);
    lines.forEach((line, i) => {
      const width = Math.ceil(pen.measureText(line).width * scale) + LINE.margin * 2;
      this.cells.set(line, { left: 0, top: under + i * LINE.height, width, height: LINE.height });
    });
    this.size = { width: LETTER.width * ROW, height: under + lines.length * LINE.height };

    this.chance = chanceTexture(gl);
    this.dies = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, this.dies);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.R16F, this.size.width, this.size.height);
    for (const [name, value] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, name, value);
    void this.cutDies([...new Set([...first, ...this.cells.keys()])]);
  }

  get ready() {
    return this.shader.ready;
  }

  /** Whether a mark can be stamped already. */
  readonly has = (mark: string) => this.cut.has(mark);

  /** One at a time, so that neither the page nor the first letters wait for the whole alphabet. */
  private async cutDies(marks: string[]) {
    const { gl } = this;
    for (const mark of marks) {
      const { left, top, width, height } = this.cells.get(mark)!;
      const field = await measureField(this.drawingOf(mark));
      if (this.disposed) return;
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.dies);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, left, top, width, height, gl.RED, gl.FLOAT, field);
      this.cut.add(mark);
      this.onCut(mark);
    }
  }

  private drawingOf(mark: string) {
    const { width, height } = this.cells.get(mark)!;
    const sheet = document.createElement("canvas");
    Object.assign(sheet, { width, height });
    const pen = sheet.getContext("2d", { willReadFrequently: true })!;
    if (mark.length > 1) {
      const scale = this.lineStyle(pen);
      // A little low: some capitals have an accent.
      pen.setTransform(scale, 0, 0, scale, LINE.margin, (height + LINE.capital) / 2 + 4);
      pen.fillText(mark, 0, 0);
      return { ...coverageOf(pen), smooth: LINE.smooth };
    }
    pen.font = `700 200px ${this.family}`;
    const capital = pen.measureText("H").actualBoundingBoxAscent;
    const { actualBoundingBoxLeft: left, actualBoundingBoxRight: right, actualBoundingBoxDescent: tail } = pen.measureText(mark);
    // The letters of a plate are narrow. The widest ones, and the tail of the Q, are squeezed into the same die.
    const below = tail > capital * 0.05 ? tail : 0;
    const tall = LETTER.capital / (capital + below);
    const narrow = Math.min((LETTER.capital / capital) * 0.8, LETTER.widest / (left + right));
    pen.setTransform(narrow, 0, 0, tall, width / 2, (height + LETTER.capital) / 2 - below * tall);
    pen.fillText(mark, (left - right) / 2, 0);
    return { ...coverageOf(pen), smooth: LETTER.smooth };
  }

  /** Gets a pen ready to write a line, and says how much it has to be scaled. */
  private lineStyle(pen: CanvasRenderingContext2D) {
    pen.font = `700 100px ${this.family}`;
    pen.letterSpacing = `${LINE.spacing * 100}px`;
    return LINE.capital / pen.measureText("H").actualBoundingBoxAscent;
  }

  arrange(layout: Layout) {
    this.layout = layout;
  }

  /** Says whether it could: until it is known where everything goes, there is nothing to draw. */
  draw({ dies, blows }: Press, tilt: { x: number; y: number }) {
    const { gl, shader, layout, size } = this;
    if (!layout) return false;
    const width = Math.round(layout.width * layout.ratio);
    const height = Math.round(layout.height * layout.ratio);
    if (gl.canvas.width !== width || gl.canvas.height !== height) Object.assign(gl.canvas, { width, height });
    gl.viewport(0, 0, width, height);
    shader.use();
    [this.dies, this.chance].forEach((texture, unit) => {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, texture);
    });

    const boxes = [...layout.places, layout.line];
    const stamped = dies.map(({ mark, height, ink }, place) => {
      // After losing the graphics card, the press has already hit marks whose die is being cut again.
      const cell = mark && this.cut.has(mark) && this.cells.get(mark);
      if (!cell) return { place: [0, 0, 1, 1], cell: [0, 0, 0, 0], die: [0, 0, 1] };
      const box = boxes[place];
      const letter = place < PLACES;
      const scale = letter ? box.width / LETTER.pitch : Math.min(box.width / cell.width, box.height / cell.height);
      const tall = cell.height * scale;
      const { shoulder, depth } = letter ? DIE.letter : DIE.line;
      return {
        place: [box.x, box.y, cell.width * scale, tall],
        cell: [cell.left / size.width, cell.top / size.height, cell.width / size.width, cell.height / size.height],
        die: [height * tall * depth, ink, tall * shoulder],
      };
    });
    gl.uniform4fv(shader.at("u_place"), stamped.flatMap(({ place }) => place));
    gl.uniform4fv(shader.at("u_cell"), stamped.flatMap(({ cell }) => cell));
    gl.uniform3fv(shader.at("u_die"), stamped.flatMap(({ die }) => die));
    if (blows.length) {
      gl.uniform4fv(shader.at("u_blow"), blows.flatMap(({ place, age }) => [boxes[place].x, boxes[place].y, age, (place < PLACES ? DIE.letter : DIE.line).blow]));
    }
    gl.uniform3i(shader.at("u_turns"), DIES, SAMPLES, blows.length);
    gl.uniform1i(shader.at("u_dies"), 0);
    gl.uniform1i(shader.at("u_chance"), 1);
    gl.uniform2f(shader.at("u_size"), layout.width, layout.height);
    gl.uniform1f(shader.at("u_ratio"), layout.ratio);
    gl.uniform4fv(shader.at("u_bolts"), layout.bolts.flatMap(({ x, y }) => [x, y]));
    gl.uniform2f(shader.at("u_tilt"), tilt.x, tilt.y);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    return true;
  }

  /** What is still being cut is thrown away. */
  dispose() {
    this.disposed = true;
  }
}
