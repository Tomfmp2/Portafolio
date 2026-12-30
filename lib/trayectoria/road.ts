import { download } from "@/lib/download";
import { Shader, WHOLE_CANVAS, chanceTexture } from "@/lib/gl";
import { FILES } from "./files";
import { BACKDROP, LAMP, TOWN } from "./glsl/backdrop";
import { ALONG, BANK, BAND, GROUND, IN_SIGHT, LAYING, RAIL, ROAD, TILE, WORD } from "./glsl/ground";
import { PLANT, PLANT_AT } from "./glsl/plants";
import { SCENE_FLOATS } from "./glsl/scene";
import { PLANT_FLOATS, plantsBetween, strip } from "./landscape";
import { paintSign, paintWord, type Sign } from "./lettering";
import type { Mark } from "./route";
import { Vehicle, type Rectangle, type Seen, type Stage } from "./vehicle";
import { CAR, SUN } from "./view";

export interface Moment extends Seen {
  /** Metres driven, and the ones driven during this frame. */
  travelled: number;
  advance: number;
  /** How much the road has turned, as a tangent. */
  heading: number;
  /** From 0 to 1. */
  high: number;
  dawn: number;
}

/** The place of each texture never changes, so each program is told only once. */
const UNITS = {
  chance: 0, words: 1, tile: 2, verge: 3, water: 4, mountains: 5, clouds: 6, plants: 7, layer: 8, footprint: 9, sign: 10,
};
type Texture = keyof typeof UNITS;

/** The world in the water is seen blurred: a third of the pixels are enough. */
const WATER = 3;
/**
 * Metres of the car that nothing can be seen through: to each side, where its bodywork is, that much further than its plate, and
 * over the road. While there is nothing else in sight, it takes up the whole screen.
 */
const HIDES_ALL = { side: 0.41, further: 0.15, top: 0.88 };
/** Dawn at which the last lamp of the town goes out, and how far down the horizon has to be for the trees to be out of sight. */
const TOWN_ASLEEP = 0.86;
const OUT_OF_SIGHT = 1.5;

interface Mesh {
  array: WebGLVertexArrayObject;
  count: number;
}

const smooth = (t: number) => { const k = Math.min(1, Math.max(0, t)); return k * k * (3 - 2 * k); };

export class Road {
  private readonly gl: WebGL2RenderingContext;
  private readonly words: string[];
  private readonly shaders;
  private readonly textures = new Map<Texture, WebGLTexture>();
  private readonly painted = new Set<string>();
  private readonly numbers = new Float32Array(SCENE_FLOATS);
  private readonly scenes: { sight: WebGLBuffer; water: WebGLBuffer };
  private readonly pool: { frame: WebGLFramebuffer; depth: WebGLRenderbuffer; format: number; size: string };
  private readonly vehicle: Vehicle;
  private readonly meshes: { none: Mesh; bank: Mesh; rail: Mesh; town?: Mesh; valley?: Mesh; hill?: Mesh };
  private photo: ImageBitmap | null = null;
  private told = false;
  /** Why it will never be ready, if something that it needs did not arrive. */
  private failure: unknown = null;
  private disposed = false;
  /** Called each time that there is something new to draw. */
  onPainted = () => {};

  /** `words` are all the ones painted on the road, in the order in which they will be seen; `far` is how many metres it has. */
  static create(canvas: HTMLCanvasElement, family: string, words: string[], far: number) {
    const gl = canvas.getContext("webgl2", { antialias: false, depth: false });
    return gl && new Road(gl, family, words, far);
  }

  private constructor(gl: WebGL2RenderingContext, family: string, words: string[], far: number) {
    this.gl = gl;
    this.words = [...new Set(words)];
    this.shaders = {
      laying: new Shader(gl, WHOLE_CANVAS, LAYING),
      backdrop: new Shader(gl, BAND, BACKDROP),
      town: new Shader(gl, TOWN, LAMP),
      ground: new Shader(gl, BAND, GROUND),
      bank: new Shader(gl, ALONG, BANK),
      rail: new Shader(gl, ALONG, RAIL),
      plants: new Shader(gl, PLANT_AT, PLANT),
    };
    this.vehicle = new Vehicle(gl, UNITS.layer, UNITS.footprint);
    this.scenes = { sight: this.sceneBuffer(), water: this.sceneBuffer() };
    // Light brighter than the paper only fits in floating point numbers.
    const bright = gl.getExtension("EXT_color_buffer_float");
    this.pool = { frame: gl.createFramebuffer()!, depth: gl.createRenderbuffer()!, format: bright ? gl.R11F_G11F_B10F : gl.RGBA8, size: "" };
    this.meshes = {
      none: { array: gl.createVertexArray()!, count: 0 },
      bank: this.stripMesh(strip(1.1, ROAD.end, 44, 7)),
      rail: this.stripMesh(strip(1.1, ROAD.end, 30, 1)),
    };
    this.keep("chance", chanceTexture(gl), gl.LINEAR, gl.REPEAT);
    this.keep("words", gl.createTexture()!, gl.LINEAR);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.R16F, WORD.width, WORD.height * this.words.length);
    void this.paintWords(family);
    this.load(far).catch((reason) => { this.failure = reason; });
  }

  get ready() {
    if (this.failure) throw this.failure;
    // The programs come first: they can be compiled while the photographs are on their way.
    return this.programs.every((shader) => shader.ready) && Boolean(this.meshes.hill) && this.vehicle.ready && this.painted.size > 0;
  }

  private get programs() {
    return [...Object.values(this.shaders), ...Object.values(this.vehicle.shaders)];
  }

  private sceneBuffer() {
    const { gl } = this;
    const buffer = gl.createBuffer()!;
    gl.bindBuffer(gl.UNIFORM_BUFFER, buffer);
    gl.bufferData(gl.UNIFORM_BUFFER, SCENE_FLOATS * 4, gl.DYNAMIC_DRAW);
    return buffer;
  }

  /** Leaves a texture in its place, where it will stay, instead of the one that was there. */
  private keep(name: Texture, texture: WebGLTexture, filter: number, wrap: number = this.gl.CLAMP_TO_EDGE) {
    const { gl } = this;
    const old = this.textures.get(name);
    if (old) gl.deleteTexture(old);
    gl.activeTexture(gl.TEXTURE0 + UNITS[name]);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
    this.textures.set(name, texture);
  }

  /** A picture whose reductions are kept as well, for when it is seen from far away. */
  private keepPicture(name: Texture, picture: TexImageSource) {
    const { gl } = this;
    this.keep(name, gl.createTexture()!, gl.LINEAR_MIPMAP_LINEAR);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, picture);
    gl.generateMipmap(gl.TEXTURE_2D);
  }

  private mesh(count: number, fill: () => void): Mesh {
    const { gl } = this;
    const array = gl.createVertexArray()!;
    gl.bindVertexArray(array);
    fill();
    gl.bindVertexArray(null);
    return { array, count };
  }

  private numbersFor(place: number, size: number, stride = 0, offset = 0) {
    const { gl } = this;
    gl.enableVertexAttribArray(place);
    gl.vertexAttribPointer(place, size, gl.FLOAT, false, stride * 4, offset * 4);
  }

  private store(target: number, data: ArrayBufferView<ArrayBuffer>) {
    const { gl } = this;
    gl.bindBuffer(target, gl.createBuffer());
    gl.bufferData(target, data, gl.STATIC_DRAW);
  }

  private stripMesh({ spots, corners }: ReturnType<typeof strip>) {
    const { gl } = this;
    return this.mesh(corners.length, () => {
      this.store(gl.ARRAY_BUFFER, spots);
      this.numbersFor(0, 2);
      this.store(gl.ELEMENT_ARRAY_BUFFER, corners);
    });
  }

  private plantMesh(plants: Float32Array<ArrayBuffer>) {
    const { gl } = this;
    return this.mesh(plants.length / PLANT_FLOATS, () => {
      this.store(gl.ARRAY_BUFFER, plants);
      for (const [place, size, offset] of [[0, 4, 0], [1, 3, 4], [2, 4, 7]]) {
        this.numbersFor(place, size, PLANT_FLOATS, offset);
        gl.vertexAttribDivisor(place, 1);
      }
    });
  }

  private async load(far: number) {
    // Numbers, not colours: nobody may correct them on the way.
    const picture = async (file: string) => createImageBitmap(await download(file), { premultiplyAlpha: "none", colorSpaceConversion: "none" });
    const [ground, town] = await Promise.all([
      picture(FILES.ground),
      download(FILES.town).then((file) => file.arrayBuffer()),
      download(FILES.car).then((file) => this.vehicle.load(file)),
      ...(["mountains", "clouds", "plants"] as const).map(async (name) => {
        const bitmap = await picture(FILES[name]);
        if (!this.disposed) this.keepPicture(name, bitmap);
        bitmap.close();
      }),
    ]);
    if (this.disposed) return;
    this.photo = ground;
    // Each lamp of the town is four numbers of two bytes: where it is, how bright and its chance.
    const lamps = Float32Array.from(new Uint16Array(town), (n, i) => (n / 65535) * [4, 4, 3, 1][i % 4] - [2, 2, 0, 0][i % 4]);
    this.meshes.town = this.mesh(lamps.length / 4, () => {
      this.store(this.gl.ARRAY_BUFFER, lamps);
      this.numbersFor(0, 4);
    });
    const plants = plantsBetween(-4, far);
    this.meshes.valley = this.plantMesh(plants.valley);
    this.meshes.hill = this.plantMesh(plants.hill);
    this.onPainted();
  }

  /** One at a time and away from the page: the first one is ready long before the rest. */
  private async paintWords(family: string) {
    const { gl } = this;
    for (const [row, word] of this.words.entries()) {
      const field = await paintWord(word, family);
      if (this.disposed) return;
      gl.activeTexture(gl.TEXTURE0 + UNITS.words);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, row * WORD.height, WORD.width, WORD.height, gl.RED, gl.FLOAT, field);
      this.painted.add(word);
      this.onPainted();
    }
  }

  /** What the plate of the car says. */
  stamp(sign: Sign) {
    this.keepPicture("sign", paintSign(sign));
  }

  /** The photographs of the ground, turned into what the road needs to know of it. */
  private layGround(photo: ImageBitmap) {
    const { gl, shaders: { laying } } = this;
    const { pixels } = TILE;
    const source = gl.createTexture()!;
    const oblique = gl.getExtension("EXT_texture_filter_anisotropic");
    const frame = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
    gl.viewport(0, 0, pixels, pixels);
    gl.disable(gl.BLEND);
    laying.use();
    gl.uniform1i(laying.at("u_photo"), UNITS.sign + 1);
    gl.activeTexture(gl.TEXTURE0 + UNITS.sign + 1);
    gl.bindTexture(gl.TEXTURE_2D, source);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, photo);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.bindVertexArray(this.meshes.none.array);
    for (const [sheet, name] of (["tile", "verge"] as const).entries()) {
      const texture = gl.createTexture()!;
      this.keep(name, texture, gl.LINEAR_MIPMAP_LINEAR, gl.REPEAT);
      gl.texStorage2D(gl.TEXTURE_2D, Math.log2(pixels) + 1, gl.RGBA8, pixels, pixels);
      if (oblique) gl.texParameterf(gl.TEXTURE_2D, oblique.TEXTURE_MAX_ANISOTROPY_EXT, 8);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
      gl.uniform1i(laying.at("u_sheet"), sheet);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.generateMipmap(gl.TEXTURE_2D);
    }
    gl.deleteFramebuffer(frame);
    gl.deleteTexture(source);
    photo.close();
  }

  /** Every program learns where its textures are. */
  private tell() {
    const { gl } = this;
    for (const shader of this.programs) {
      shader.use();
      for (const [name, unit] of Object.entries(UNITS)) {
        const place = shader.at(`u_${name}`);
        if (place) gl.uniform1i(place, unit);
      }
    }
    this.told = true;
  }

  /** The water that mirrors the world: as wide as the stage, and as tall as the road. */
  private fillPool(width: number, height: number) {
    const { gl, pool } = this;
    gl.bindFramebuffer(gl.FRAMEBUFFER, pool.frame);
    if (pool.size === `${width} ${height}`) return;
    pool.size = `${width} ${height}`;
    const texture = gl.createTexture()!;
    this.keep("water", texture, gl.LINEAR_MIPMAP_LINEAR);
    gl.texStorage2D(gl.TEXTURE_2D, Math.floor(Math.log2(Math.max(width, height))) + 1, pool.format, width, height);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    gl.bindRenderbuffer(gl.RENDERBUFFER, pool.depth);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, width, height);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, pool.depth);
  }

  private band(shader: Shader, from: number, to: number) {
    const { gl } = this;
    gl.uniform2f(shader.at("u_band"), from, to);
    gl.bindVertexArray(this.meshes.none.array);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  /** Paints everywhere but in a part of the canvas that something else is going to hide. */
  private except({ x, y, width, height }: Rectangle, paint: () => void) {
    const { gl } = this;
    const { width: wide, height: tall } = gl.canvas;
    gl.enable(gl.SCISSOR_TEST);
    for (const [left, bottom, right, top] of [[0, 0, wide, y], [0, y + height, wide, tall], [0, y, x, y + height], [x + width, y, wide, y + height]]) {
      if (right <= left || top <= bottom) continue;
      gl.scissor(left, bottom, right - left, top - bottom);
      paint();
    }
    gl.disable(gl.SCISSOR_TEST);
  }

  private along(shader: Shader, mesh: Mesh, kind: number) {
    const { gl } = this;
    shader.use();
    gl.uniform1i(shader.at("u_kind"), kind);
    gl.bindVertexArray(mesh.array);
    gl.drawElements(gl.TRIANGLES, mesh.count, gl.UNSIGNED_SHORT, 0);
  }

  private grow({ array, count }: Mesh) {
    const { gl, shaders: { plants } } = this;
    plants.use();
    gl.bindVertexArray(array);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
  }

  /** Everything but the car, from the furthest thing to the closest one. In the water, only what is over the road. */
  private paintWorld(stage: Stage, moment: Moment, marks: Float32Array | null) {
    const { height } = stage, { view: { horizon, zoom }, dawn } = moment;
    const { gl, shaders: { backdrop, town, ground, rail, bank }, meshes } = this;
    backdrop.use();
    // Under the horizon there is still valley, until the road hides it.
    this.band(backdrop, marks ? 0 : horizon, marks && zoom === 1 ? horizon + (height - horizon) * 0.5 : height);
    if (dawn < TOWN_ASLEEP) {
      town.use();
      gl.bindVertexArray(meshes.town!.array);
      gl.drawArrays(gl.POINTS, 0, meshes.town!.count);
    }
    if (horizon > height * OUT_OF_SIGHT) return;
    if (marks) {
      // What grows down the slope goes first: the edge of the ground hides its foot.
      this.grow(meshes.valley!);
      if (horizon < height) {
        ground.use();
        gl.uniform4fv(ground.at("u_mark"), marks);
        gl.uniform1f(ground.at("u_rows"), this.words.length);
        this.except(this.vehicle.hides(stage, moment), () => this.band(ground, horizon, height));
      }
    }
    this.along(rail, meshes.rail, 0);
    this.along(bank, meshes.bank, 1);
    this.grow(meshes.hill!);
  }

  draw(stage: Stage, marks: Mark[], moment: Moment) {
    const { gl, scenes, numbers, pool } = this;
    const { view, travelled, advance, aside, bend, heading, high, dawn, ahead, brake, posture } = moment;
    if (this.photo) {
      this.layGround(this.photo);
      this.photo = null;
    }
    if (!this.told) this.tell();
    const width = Math.round(stage.width * stage.ratio);
    const height = Math.round(stage.height * stage.ratio);
    if (gl.canvas.width !== width || gl.canvas.height !== height) Object.assign(gl.canvas, { width, height });
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

    numbers.set([
      stage.width, stage.height, 0, stage.height,
      view.focal, view.horizon, view.eyes, stage.ratio,
      travelled, aside, Math.abs(advance), bend,
      high, dawn, Math.max(brake, 0), Math.max(-brake, 0),
      ahead, CAR.lamp.x, CAR.lamp.y, 0,
      // On a phone the mountains are seen closer: there, less of them fits.
      Math.max(view.focal, stage.height * 0.8 * view.zoom), heading, (-0.06 + (SUN.up + 0.06) * smooth((dawn - 0.55) / 0.45)) * view.zoom, SUN.wide * view.zoom,
      view.used, view.crest, posture.yaw, posture.turned,
      posture.up, posture.pitch, posture.roll, posture.drift,
    ]);
    gl.bindBuffer(gl.UNIFORM_BUFFER, scenes.sight);
    gl.bufferSubData(gl.UNIFORM_BUFFER, 0, numbers);

    // Against the plate there is nothing else to be seen; and on the way to the sun the road ends up out of sight.
    const beside = ((stage.width / 2) * (ahead + HIDES_ALL.further)) / view.focal + Math.abs(aside);
    const above = view.eyes + (view.horizon * ahead) / view.focal;
    const alone = beside < HIDES_ALL.side && above < HIDES_ALL.top;
    const flying = view.horizon > stage.height;
    if (!alone && !flying) {
      const below = stage.height - view.horizon;
      const mirror = { width: Math.max(8, Math.round(width / WATER)), height: Math.max(8, Math.round((below * stage.ratio) / WATER)) };
      this.fillPool(mirror.width, mirror.height);
      numbers[2] = view.horizon;
      numbers[3] = below;
      numbers[7] = mirror.width / stage.width;
      numbers[19] = 1;
      gl.bindBuffer(gl.UNIFORM_BUFFER, scenes.water);
      gl.bufferSubData(gl.UNIFORM_BUFFER, 0, numbers);
      gl.bindBufferBase(gl.UNIFORM_BUFFER, 0, scenes.water);
      gl.viewport(0, 0, mirror.width, mirror.height);
      gl.invalidateFramebuffer(gl.FRAMEBUFFER, [gl.COLOR_ATTACHMENT0, gl.DEPTH_ATTACHMENT]);
      this.paintWorld(stage, moment, null);
      this.vehicle.mirror(moment);
      gl.activeTexture(gl.TEXTURE0 + UNITS.water);
      gl.generateMipmap(gl.TEXTURE_2D);
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, width, height);
    gl.bindBufferBase(gl.UNIFORM_BUFFER, 0, scenes.sight);
    if (!alone) {
      const near = marks.filter(({ at, long, word }) => at + long > travelled && this.painted.has(word)).slice(0, IN_SIGHT);
      this.paintWorld(stage, moment, Float32Array.from(Array.from({ length: IN_SIGHT }, (_, i) => near[i]).flatMap((mark) =>
        mark ? [mark.at - travelled, mark.long, this.words.indexOf(mark.word), mark.wear] : [-1, 0.5, 0, 0])));
    }
    if (!flying) this.vehicle.draw(stage, moment);
  }

  dispose() {
    this.disposed = true;
  }
}
