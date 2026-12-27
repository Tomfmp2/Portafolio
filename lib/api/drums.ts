import { Shader, WHOLE_CANVAS } from "@/lib/gl";
import type { Reel } from "./reel";

export const DRUMS = 3;
/** Faces of each drum that the card knows about: more than the ones that are ever in sight. */
const FACES = 6;
const DIGITS = 10;
/** Digits in each row of the texture. */
const ROW = 5;
/** Share of its column that a digit takes, here and on the plate, and empty room around it in the texture. */
const FILL = 0.93;
const FILL_ON_PLATE = 0.72;
const ROOM = 0.03;
/** Length of a face, in digits, and height of the digits when a face holds two. */
const FACE = 1.34;
const HALF = 0.47;
/** Part of a frame that the shutter stays open. */
const SHUTTER = 0.9 / 60;
/** Widths that a variable font can be asked for in a canvas. */
const STRETCHES = ["ultra-condensed", "extra-condensed", "condensed", "semi-condensed", "normal", "semi-expanded", "expanded", "extra-expanded"];

export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** The digits leave for the plate of the next world: where they go, and how far they are, from 0 to 1. */
export interface Leaving {
  to: Box;
  progress: number;
}

const DRUM = `#version 300 es
precision highp float;
precision highp int;
const int DRUMS = ${DRUMS}, FACES = ${FACES}, SAMPLES = 14;
uniform vec2 u_size;
/** Left, top, width and height of the three digits. */
uniform vec4 u_box;
/** Where the joints between the drums start and end. */
uniform vec2 u_joints;
/** How much of the joints is left: a plate has none. */
uniform float u_seams;
/** Height of the axis, radius and length of a face. */
uniform vec3 u_drum;
/** Size of a digit in the texture, with one digit in the face and with two. */
uniform vec4 u_cell;
uniform float u_position[DRUMS];
uniform float u_travel[DRUMS];
uniform int u_first[DRUMS];
uniform vec2 u_digit[DRUMS * FACES];
uniform vec3 u_paper[DRUMS * FACES];
uniform vec3 u_under[DRUMS * FACES];
uniform sampler2D u_digits;
out vec4 o_colour;

const vec3 INK = vec3(0.0070);

/** What is painted on a drum. \`along\` counts faces upwards, and \`across\` goes from 0 to 1 over the digit. */
vec3 painted(int drum, float across, float along, float squeeze) {
  float front = floor(along + 0.5);
  float down = 0.5 - (along - front);
  int face = drum * FACES + clamp(int(front) - u_first[drum], 0, FACES - 1);
  vec2 digits = u_digit[face];
  bool two = digits.y >= 0.0;
  bool low = two && down > 0.5;
  vec3 paper = low ? u_under[face] : u_paper[face];
  float digit = low ? digits.y : digits.x;
  float tall = (two ? u_cell.w : u_cell.y) / u_drum.z;
  float y = (two ? (fract(down * 2.0) - 0.5) * 0.5 : down - 0.5) / tall + 0.5;
  if (digit < 0.0 || y < 0.0 || y > 1.0 || across < 0.0 || across > 1.0) return paper;
  vec2 sheet = vec2(float(${ROW}), 2.0) * vec2(u_cell.x, u_cell.y + u_cell.w);
  vec2 at = vec2((mod(digit, float(${ROW})) + across) * u_cell.x, (floor(digit / float(${ROW})) + y) * (two ? u_cell.w : u_cell.y) + (two ? 2.0 * u_cell.y : 0.0));
  return mix(paper, INK, textureLod(u_digits, at / sheet, squeeze).r);
}

void main() {
  vec2 p = vec2(gl_FragCoord.x, u_size.y - gl_FragCoord.y);
  float column = u_box.z / float(DRUMS);
  float at = (p.x - u_box.x) / column;
  int drum = clamp(int(floor(at)), 0, DRUMS - 1);
  float across = ((at - float(drum) - 0.5) * column) / u_cell.x + 0.5;

  float lift = clamp((p.y - u_drum.x) / u_drum.y, -0.995, 0.995);
  float along = u_position[drum] - asin(lift) * u_drum.y / u_drum.z;
  float facing = sqrt(1.0 - lift * lift);
  float squeeze = log2(1.0 / facing) * 0.5;

  vec3 colour = vec3(0.0);
  float travel = u_travel[drum];
  int samples = abs(travel) * u_drum.z < 1.0 ? 1 : SAMPLES;
  float noise = samples == 1 ? 0.5 : fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  for (int i = 0; i < samples; i++) colour += painted(drum, across, along - travel * (float(i) + noise) / float(samples), squeeze);
  colour /= float(samples);

  // Enamel under a lamp that hangs in front and a little above.
  vec3 lamp = normalize(vec3(0.0, -0.42, 1.0));
  float lit = max(dot(vec3(0.0, lift, facing), lamp), 0.0);
  float shine = pow(max(dot(vec3(0.0, lift, facing), normalize(lamp + vec3(0.0, 0.0, 1.0))), 0.0), 26.0);
  colour = colour * mix(0.72, 1.0, smoothstep(0.0, 0.94, lit)) + shine * 0.020;

  float joint = min(abs(p.x - u_box.x - column), abs(p.x - u_box.x - column * 2.0));
  float unit = u_size.y / 900.0;
  float open = smoothstep(u_joints.x - 40.0 * unit, u_joints.x, p.y) * smoothstep(u_joints.y + 40.0 * unit, u_joints.y, p.y) * u_seams;
  colour *= 1.0 - open * (0.34 * exp(-joint / (5.0 * unit)) + 0.10 * exp(-joint / (26.0 * unit)));
  colour = mix(colour, INK, open * smoothstep(1.6 * unit, 0.6 * unit, joint));

  o_colour = vec4(pow(colour, vec3(1.0 / 2.2)), 1.0);
}`;

const linear = (colour: string) => [1, 3, 5].map((at) => (parseInt(colour.slice(at, at + 2), 16) / 255) ** 2.2);

/** Three giant drums that fill the stage, each with a digit of the answer. */
export class Drums {
  private readonly gl: WebGL2RenderingContext;
  private readonly shader: Shader;
  private readonly sheet = document.createElement("canvas");
  private size = { width: 1, height: 1 };
  private box: Box = { left: 0, top: 0, width: 1, height: 1 };
  private cell = { width: 1, single: 1, double: 1 };
  private joints = { from: 0, to: 1 };
  private stale = true;

  static create(canvas: HTMLCanvasElement) {
    const gl = canvas.getContext("webgl2", { alpha: false, antialias: false, depth: false });
    return gl && new Drums(gl);
  }

  private constructor(gl: WebGL2RenderingContext) {
    this.gl = gl;
    this.shader = new Shader(gl, WHOLE_CANVAS, DRUM);
    gl.bindVertexArray(gl.createVertexArray());
  }

  get ready() {
    return this.shader.ready;
  }

  /** Length of a face on the stage: what a label moves when its drum turns one. */
  get face() {
    return this.box.height * FACE;
  }

  /**
   * Size of the stage, canvas pixels for each of its pixels, and where the digits go.
   * The joints reach the edges only when `whole`: elsewhere there is text across them.
   */
  resize(width: number, height: number, ratio: number, box: Box, family: string, whole: boolean) {
    this.joints = whole ? { from: 0, to: height } : { from: box.top, to: box.top + box.height };
    this.size = { width: Math.round(width * ratio), height: Math.round(height * ratio) };
    this.box = box;
    const digit = (box.width / DRUMS) * FILL * ratio;
    const room = 1 + ROOM * 2;
    this.cell = { width: Math.ceil(digit * room), single: Math.ceil(box.height * ratio * room), double: Math.ceil(box.height * HALF * ratio * room) };
    const { sheet, cell } = this;
    sheet.width = cell.width * ROW;
    sheet.height = (cell.single + cell.double) * 2;
    const pen = sheet.getContext("2d", { alpha: false })!;
    pen.fillRect(0, 0, sheet.width, sheet.height);
    pen.fillStyle = "#fff";
    for (const [tall, from] of [[cell.single, 0], [cell.double, cell.single * 2]]) {
      const type = this.fit(pen, family, digit / (tall / room));
      for (let value = 0; value < DIGITS; value++) {
        const bounds = pen.measureText(String(value));
        const scale = tall / room / type.height;
        pen.save();
        pen.translate((value % ROW) * cell.width + cell.width / 2, from + Math.floor(value / ROW) * tall + tall / 2 + (type.height * scale) / 2);
        pen.scale(digit / type.width, scale);
        pen.fillText(String(value), (bounds.actualBoundingBoxLeft - bounds.actualBoundingBoxRight) / 2, 0);
        pen.restore();
      }
    }
    this.stale = true;
  }

  /** Picks the width of the font that is closest to the shape of the digits, and says how much one measures at that size. */
  private fit(pen: CanvasRenderingContext2D, family: string, shape: number) {
    const sizes = STRETCHES.map((stretch) => {
      const font = `900 ${stretch} 200px ${family}`;
      pen.font = font;
      const zero = pen.measureText("0");
      const one = pen.measureText("1");
      return { font, width: zero.actualBoundingBoxLeft + zero.actualBoundingBoxRight, height: one.actualBoundingBoxAscent + one.actualBoundingBoxDescent };
    });
    const best = sizes.reduce((a, b) => (Math.abs(b.width / b.height - shape) < Math.abs(a.width / a.height - shape) ? b : a));
    pen.font = best.font;
    return best;
  }

  draw(reels: readonly Reel[], { to, progress }: Leaving) {
    const { gl, shader, size, cell } = this;
    const blend = (from: number, end: number) => from + (end - from) * progress;
    const box = { left: blend(this.box.left, to.left), top: blend(this.box.top, to.top), width: blend(this.box.width, to.width), height: blend(this.box.height, to.height) };
    // The digits of the texture are stretched to whatever they are asked to be.
    const wide = cell.width * (box.width / this.box.width) * blend(1, FILL_ON_PLATE / FILL), tall = box.height / this.box.height;
    if (gl.canvas.width !== size.width || gl.canvas.height !== size.height) Object.assign(gl.canvas, size);
    shader.use();
    if (this.stale) this.upload();
    const scale = cell.single / (1 + ROOM * 2) / this.box.height;
    const axis = (box.top + box.height / 2) * scale;
    gl.viewport(0, 0, size.width, size.height);
    gl.uniform2f(shader.at("u_size"), size.width, size.height);
    gl.uniform4f(shader.at("u_box"), box.left * scale, box.top * scale, box.width * scale, box.height * scale);
    gl.uniform2f(shader.at("u_joints"), this.joints.from * scale, this.joints.to * scale);
    // A plate is a drum with no end to its radius.
    gl.uniform3f(shader.at("u_drum"), axis, Math.max(axis, size.height - axis) * (1.1 + progress * 6), box.height * FACE * scale);
    gl.uniform1f(shader.at("u_seams"), 1 - progress);
    gl.uniform4f(shader.at("u_cell"), wide, cell.single * tall, wide, cell.double * tall);
    gl.uniform1fv(shader.at("u_position"), reels.map(({ position }) => position));
    gl.uniform1fv(shader.at("u_travel"), reels.map(({ pace }) => pace * SHUTTER));
    const first = reels.map(({ position }) => Math.floor(position) - 2);
    gl.uniform1iv(shader.at("u_first"), first);
    const faces = reels.flatMap((reel, i) => Array.from({ length: FACES }, (_, at) => reel.face(first[i] + at)));
    gl.uniform2fv(shader.at("u_digit"), faces.flatMap(({ digit, below }) => [digit ?? -1, below?.digit ?? -1]));
    gl.uniform3fv(shader.at("u_paper"), faces.flatMap(({ paper }) => linear(paper)));
    gl.uniform3fv(shader.at("u_under"), faces.flatMap(({ paper, below }) => linear(below?.paper ?? paper)));
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  private upload() {
    const { gl } = this;
    gl.deleteTexture(gl.getParameter(gl.TEXTURE_BINDING_2D));
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, gl.RED, gl.UNSIGNED_BYTE, this.sheet);
    gl.generateMipmap(gl.TEXTURE_2D);
    for (const [name, value] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, name, value);
    this.stale = false;
  }
}
