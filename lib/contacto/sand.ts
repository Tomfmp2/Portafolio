import { Shader, WHOLE_CANVAS, chanceTexture } from "@/lib/gl";
import { coverageOf, measureField } from "@/lib/measure-field";
import { FINGER, FINGER_BOX, RELIEF, SAND, WIND } from "./glsl";

export interface Rect { left: number; top: number; width: number; height: number }
export interface Point { x: number; y: number }

export interface Ground {
  width: number;
  height: number;
  /** Canvas pixels for each pixel of the stage. */
  ratio: number;
  /** Where the word goes and where the page writes over the sand. */
  word: Rect;
  text: Rect;
}

export interface Look {
  /** Direction to the sun over the ground, in radians, and its height as a tangent. */
  from: number;
  tall: number;
  /** How large the dunes are seen: 1 from where the visitor writes, and less from above. */
  near: number;
}

/** Furrows are kept in two channels: the ones that stay, and the ones that the wind fills in. */
export const STAY = 0;
export const PASS = 1;

/** Out of any furrow. */
const FAR = -60;
/** Beyond the edge of a furrow, the pixels where its heap can reach. */
const HEAP = 34;
const MAX_RELIEF = 1_500_000;
/** The word is measured in a drawing at most this wide. */
const MAX_WORD = 1100;
/** Room around the word for its heaps, in pixels. */
const ROOM = 40;
/** Width of the finger, in ems of the word. */
const FINGER_WIDTH = 0.085;

export class Sand {
  private readonly gl: WebGL2RenderingContext;
  private readonly shaders: { finger: Shader; wind: Shader; relief: Shader; sand: Shader };
  private readonly chance: WebGLTexture;
  private readonly frame: WebGLFramebuffer;
  private readonly family: string;
  private furrows: WebGLTexture | null = null;
  private relief: WebGLTexture | null = null;
  private written: WebGLTexture | null = null;
  private ground: Ground | null = null;
  private fine = 1;
  /** The word on the sand, with its place and the pixels of each unit of its texture. */
  private word: { box: Rect; unit: number } | null = null;
  private order = 0;
  private disposed = false;

  static create(canvas: HTMLCanvasElement, family: string) {
    const gl = canvas.getContext("webgl2", { alpha: false, antialias: false, depth: false });
    // Without these, a furrow could not be drawn over another.
    if (!gl || !gl.getExtension("EXT_color_buffer_float") && !gl.getExtension("EXT_color_buffer_half_float")) return null;
    return new Sand(gl, family);
  }

  private constructor(gl: WebGL2RenderingContext, family: string) {
    this.gl = gl;
    this.family = family;
    this.shaders = {
      finger: new Shader(gl, FINGER_BOX, FINGER),
      wind: new Shader(gl, WHOLE_CANVAS, WIND),
      relief: new Shader(gl, WHOLE_CANVAS, RELIEF),
      sand: new Shader(gl, WHOLE_CANVAS, SAND),
    };
    gl.bindVertexArray(gl.createVertexArray());
    this.chance = chanceTexture(gl);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    this.frame = gl.createFramebuffer()!;
  }

  get ready() {
    return Object.values(this.shaders).every((shader) => shader.ready);
  }

  private texture(format: number, width: number, height: number) {
    const { gl } = this;
    const texture = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texStorage2D(gl.TEXTURE_2D, 1, format, width, height);
    for (const [name, value] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, name, value);
    return texture;
  }

  /** Smooth sand of a new size. Whatever was drawn on it is gone. */
  spread(ground: Ground) {
    const { gl } = this;
    this.ground = ground;
    this.fine = Math.min(1, Math.sqrt(MAX_RELIEF / (ground.width * ground.height)));
    const width = Math.round(ground.width * this.fine);
    const height = Math.round(ground.height * this.fine);
    gl.deleteTexture(this.furrows);
    gl.deleteTexture(this.relief);
    this.furrows = this.texture(gl.RG16F, width, height);
    this.relief = this.texture(gl.R16F, width, height);
    Object.assign(gl.canvas, { width: Math.round(ground.width * ground.ratio), height: Math.round(ground.height * ground.ratio) });
    this.into(this.furrows);
    gl.clearColor(FAR, FAR, FAR, FAR);
    gl.clear(gl.COLOR_BUFFER_BIT);
  }

  private into(texture: WebGLTexture | null) {
    const { gl, ground, fine } = this;
    gl.bindFramebuffer(gl.FRAMEBUFFER, texture && this.frame);
    if (texture) gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    const scale = texture ? fine : ground!.ratio;
    gl.viewport(0, 0, Math.round(ground!.width * scale), Math.round(ground!.height * scale));
  }

  /** Prepares a word, away from the page. It says when it is ready to be written. */
  async prepare(word: string) {
    const { gl, ground } = this;
    if (!ground) return false;
    const order = ++this.order;
    const { word: place } = ground;
    const sheet = document.createElement("canvas");
    let pen = sheet.getContext("2d", { willReadFrequently: true })!;
    const font = (size: number) => `400 ${size}px ${this.family}`;
    pen.font = font(100);
    const shape = pen.measureText(word);
    const wide = (shape.actualBoundingBoxLeft + shape.actualBoundingBoxRight) / 100;
    const tall = (shape.actualBoundingBoxAscent + shape.actualBoundingBoxDescent) / 100;
    // As big as it fits in its place.
    const em = Math.min(place.width / (wide + FINGER_WIDTH), place.height / (tall + FINGER_WIDTH));
    const box = { width: em * wide + ROOM * 2, height: em * tall + ROOM * 2, left: 0, top: 0 };
    box.left = place.left + (place.width - box.width) / 2;
    box.top = place.top + (place.height - box.height) / 2;
    const scale = Math.min(1, MAX_WORD / box.width);
    sheet.width = Math.ceil(box.width * scale);
    sheet.height = Math.ceil(box.height * scale);
    pen = sheet.getContext("2d", { willReadFrequently: true })!;
    pen.font = font(em * scale);
    pen.lineWidth = FINGER_WIDTH * em * scale;
    pen.lineJoin = pen.lineCap = "round";
    const at = [(ROOM + (shape.actualBoundingBoxLeft / 100) * em) * scale, (ROOM + (shape.actualBoundingBoxAscent / 100) * em) * scale] as const;
    pen.strokeText(word, ...at);
    pen.fillText(word, ...at);
    const { width, height } = sheet;
    const field = await measureField({ ...coverageOf(pen), smooth: 1 });
    if (this.disposed || order !== this.order) return false;
    gl.deleteTexture(this.written);
    this.written = this.texture(gl.R16F, width, height);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, width, height, gl.RED, gl.FLOAT, field);
    this.word = { box, unit: height / scale };
    return true;
  }

  /** Where the word on the sand starts and ends. */
  get span(): { from: number; to: number } | null {
    return this.word && { from: this.word.box.left, to: this.word.box.left + this.word.box.width };
  }

  /** Runs a finger over the sand. */
  furrow(from: Point, to: Point, half: number, channel: typeof STAY | typeof PASS) {
    const { gl, shaders: { finger }, ground } = this;
    if (!ground) return;
    this.into(this.furrows);
    finger.use();
    gl.uniform2f(finger.at("u_size"), ground.width, ground.height);
    gl.uniform4f(finger.at("u_path"), from.x, from.y, to.x, to.y);
    gl.uniform2f(finger.at("u_finger"), half, HEAP);
    gl.enable(gl.BLEND);
    gl.blendEquation(gl.MAX);
    gl.colorMask(channel === STAY, channel === PASS, false, false);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.colorMask(true, true, true, true);
    gl.disable(gl.BLEND);
  }

  /** Smooths a whole channel at once. */
  smooth(channel: typeof STAY | typeof PASS) {
    const { gl } = this;
    this.into(this.furrows);
    gl.colorMask(channel === STAY, channel === PASS, false, false);
    gl.clearColor(FAR, FAR, FAR, FAR);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.colorMask(true, true, true, true);
  }

  /** The wind narrows every furrow that does not stay, by some pixels. */
  blow(pixels: number) {
    const { gl, shaders: { wind }, ground } = this;
    if (!ground) return;
    this.into(this.furrows);
    wind.use();
    gl.uniform1f(wind.at("u_taken"), pixels);
    gl.enable(gl.BLEND);
    gl.blendEquation(gl.FUNC_REVERSE_SUBTRACT);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.colorMask(false, true, false, false);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.colorMask(true, true, true, true);
    gl.disable(gl.BLEND);
  }

  /** `written` and `erased` are how far the finger that writes the word and the gust that takes it have come, in pixels of the stage. */
  draw({ from, tall, near }: Look, written: number, erased: number) {
    const { gl, ground, word, fine, shaders: { relief, sand } } = this;
    if (!ground) return;
    const { width, height, ratio, text } = ground;
    const read = (shader: Shader, names: Record<string, WebGLTexture | null>) => Object.entries(names).forEach(([name, texture], unit) => {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.uniform1i(shader.at(name), unit);
    });

    this.into(this.relief);
    relief.use();
    read(relief, { u_chance: this.chance, u_furrows: this.furrows, u_word: this.written });
    gl.uniform2f(relief.at("u_size"), width, height);
    gl.uniform1f(relief.at("u_fine"), fine);
    const { left, top, width: wide, height: high } = word?.box ?? { left: -9, top: -9, width: 1, height: 1 };
    gl.uniform4f(relief.at("u_box"), left, top, wide, high);
    gl.uniform1f(relief.at("u_unit"), word?.unit ?? 0);
    gl.uniform2f(relief.at("u_fronts"), written, erased);
    gl.uniform1f(relief.at("u_near"), near);
    gl.uniform4f(relief.at("u_calm"), text.left, text.top, text.left + text.width, text.top + text.height);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    this.into(null);
    sand.use();
    read(sand, { u_chance: this.chance, u_height: this.relief });
    gl.uniform2f(sand.at("u_size"), width, height);
    gl.uniform1f(sand.at("u_ratio"), ratio);
    gl.uniform3f(sand.at("u_sun"), Math.cos(from), Math.sin(from), tall);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  dispose() {
    this.disposed = true;
  }
}
