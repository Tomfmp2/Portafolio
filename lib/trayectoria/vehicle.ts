import { Shader, WHOLE_CANVAS } from "@/lib/gl";
import { MIST, VEIL, VEIL_AT } from "./glsl/air";
import { HALO, HOLE, LAID, ON_CAR, PLATE, RENAULT, RENAULT_AT } from "./glsl/vehicle";
import { layOut, loadRenault } from "./renault";
import { CAR, dropAt, type Approach, type Posture } from "./view";

/** The stage, in pixels, and the canvas pixels for each one of them. */
export interface Stage {
  width: number;
  height: number;
  ratio: number;
}

/** What the car needs to know of the moment that is being drawn. */
export interface Seen {
  view: Approach;
  ahead: number;
  aside: number;
  bend: number;
  brake: number;
  /** Its plate: half its width and its height, in metres, and from 0 to 1, how round its corners are and how much of the one of the last world is seen in its place. */
  plate: { x: number; y: number; round: number; real: number };
  posture: Posture;
  /** From 0 to 1, how fast it goes. Its wheels throw the water of the road. */
  pace: number;
  /** Seconds: standing still, the exhaust goes on smoking. */
  time: number;
}

export interface Rectangle { x: number; y: number; width: number; height: number }

/** Samples of each pixel, and the sizes in which its buffers grow. */
const SAMPLES = 4;
const STEP = 128;
/** How far the glow of a lamp gets, for each metre that it is away. */
const HALO_REACH = 0.42;
/** Nothing is drawn closer to the eyes. */
const CLOSEST = 0.03;
/** The box of the air behind the car that its wheels fill with water, and its exhaust with smoke. */
const AIR = { side: 2.3, bottom: 0, top: 1.7, from: -2.1, to: 0.3 };
/** Closer than this, there is no room for it. */
const ROOM = 1.3;

/** From the road up to the bumper, between the middles of its wheels, in metres. */
const UNDER = { side: 0.63, top: 0.36 };

const smooth = (t: number) => { const k = Math.min(1, Math.max(0, t)); return k * k * (3 - 2 * k); };

/** The car ahead. It is drawn apart from the road, with clean edges, and laid on it afterwards. */
export class Vehicle {
  readonly shaders;
  private readonly gl: WebGL2RenderingContext;
  private readonly unit: number;
  private readonly empty: WebGLVertexArrayObject;
  private mesh: { array: WebGLVertexArrayObject; count: number; solid: number } | null = null;
  private readonly booth: { samples: WebGLFramebuffer; plain: WebGLFramebuffer; colour: WebGLRenderbuffer; depth: WebGLRenderbuffer; picture: WebGLTexture; width: number; height: number };

  /** `unit` is the place for the texture where the finished car is left, and `ground` the one for what it leaves on the road. */
  constructor(gl: WebGL2RenderingContext, unit: number, private readonly ground: number) {
    this.gl = gl;
    this.unit = unit;
    this.shaders = {
      renault: new Shader(gl, RENAULT_AT, RENAULT),
      laid: new Shader(gl, WHOLE_CANVAS, LAID),
      plate: new Shader(gl, ON_CAR, PLATE),
      hole: new Shader(gl, ON_CAR, HOLE),
      halo: new Shader(gl, ON_CAR, HALO),
      mist: new Shader(gl, VEIL_AT, MIST),
      veil: new Shader(gl, WHOLE_CANVAS, VEIL),
    };
    this.empty = gl.createVertexArray()!;
    this.booth = { samples: gl.createFramebuffer()!, plain: gl.createFramebuffer()!, colour: gl.createRenderbuffer()!, depth: gl.createRenderbuffer()!, picture: gl.createTexture()!, width: 0, height: 0 };
  }

  get ready() {
    return Boolean(this.mesh);
  }

  async load(url: string) {
    const { gl } = this;
    const { vertices, corners, solid, ground } = await loadRenault(url);
    if (gl.isContextLost()) return;
    const array = gl.createVertexArray()!;
    gl.bindVertexArray(array);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW);
    layOut(gl);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, corners, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    gl.activeTexture(gl.TEXTURE0 + this.ground);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG8, ground.width, ground.height, 0, gl.RG, gl.UNSIGNED_BYTE, ground.pixels);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.mesh = { array, count: corners.length, solid };
  }

  /** Where a box around the car is on the canvas, in its pixels and from its bottom left corner. */
  private rectangle(stage: Stage, { view, ahead, aside, bend, posture }: Seen, { side, bottom, top, from, to } = CAR.box): Rectangle {
    let [left, right, up, down] = [Infinity, -Infinity, Infinity, -Infinity];
    for (const z of [from, to]) {
      const away = Math.max(ahead + z, CLOSEST);
      const middle = posture.drift + posture.yaw * z - aside + bend * away * away;
      for (const x of [-side, side]) {
        left = Math.min(left, ((middle + x) / away) * view.focal);
        right = Math.max(right, ((middle + x) / away) * view.focal);
      }
      for (const y of [bottom, top]) {
        const at = view.horizon + ((view.eyes - y + dropAt(away, view.crest)) / away) * view.focal;
        up = Math.min(up, at);
        down = Math.max(down, at);
      }
    }
    const pixels = (value: number, most: number) => Math.min(Math.round(most * stage.ratio), Math.max(0, Math.round(value * stage.ratio)));
    const x = pixels(stage.width / 2 + left, stage.width), y = pixels(stage.height - down, stage.height);
    return { x, y, width: pixels(stage.width / 2 + right, stage.width) - x, height: pixels(stage.height - up, stage.height) - y };
  }

  /** The part of the canvas that its bodywork is sure to hide: nothing has to be drawn there. */
  hides(stage: Stage, seen: Seen) {
    return this.rectangle(stage, seen, CAR.solid);
  }

  /** The buffers grow with the car, and shrink only when most of them would go to waste. */
  private enter({ width, height }: Rectangle) {
    const { gl, booth } = this;
    const fits = width <= booth.width && height <= booth.height;
    if (fits && width * height * 6 > booth.width * booth.height) return;
    booth.width = Math.ceil(width / STEP) * STEP;
    booth.height = Math.ceil(height / STEP) * STEP;
    const samples = Math.min(SAMPLES, gl.getParameter(gl.MAX_SAMPLES) as number);
    gl.bindFramebuffer(gl.FRAMEBUFFER, booth.samples);
    for (const [buffer, format, place] of [[booth.colour, gl.RGBA8, gl.COLOR_ATTACHMENT0], [booth.depth, gl.DEPTH_COMPONENT24, gl.DEPTH_ATTACHMENT]] as const) {
      gl.bindRenderbuffer(gl.RENDERBUFFER, buffer);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, format, booth.width, booth.height);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, place, gl.RENDERBUFFER, buffer);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, booth.plain);
    gl.activeTexture(gl.TEXTURE0 + this.unit);
    gl.bindTexture(gl.TEXTURE_2D, booth.picture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, booth.width, booth.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, booth.picture, 0);
  }

  private card(shader: Shader, left: number, bottom: number, right: number, top: number) {
    const { gl } = this;
    gl.uniform4f(shader.at("u_frame"), left, bottom, right, top);
    gl.bindVertexArray(this.empty);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  private aroundPlate(shader: Shader, { x, y, round }: Seen["plate"], margin: number) {
    shader.use();
    this.gl.uniform4f(shader.at("u_plate"), x, y, CAR.plateAt, round * 0.06 * x * 2);
    this.card(shader, -x - margin, CAR.plateAt - y - margin, x + margin, CAR.plateAt + y + margin);
  }

  /** The car itself, on a target that has depth: first what is solid, then the glass and the plate. */
  private body(plate: Seen["plate"]) {
    const { gl, mesh, shaders } = this;
    if (!mesh) return;
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    shaders.renault.use();
    gl.bindVertexArray(mesh.array);
    gl.drawElements(gl.TRIANGLES, mesh.solid, gl.UNSIGNED_SHORT, 0);
    gl.enable(gl.BLEND);
    gl.depthMask(false);
    gl.drawElements(gl.TRIANGLES, mesh.count - mesh.solid, gl.UNSIGNED_SHORT, mesh.solid * 2);
    this.aroundPlate(shaders.plate, plate, 0.04);
    gl.depthMask(true);
    gl.disable(gl.DEPTH_TEST);
  }

  /** The glow that the eye adds to a lamp: it takes the same part of the sight however far it is. */
  private glow({ ahead, brake }: Seen) {
    const { gl, shaders: { halo } } = this;
    const reach = HALO_REACH * ahead;
    halo.use();
    gl.uniform2f(halo.at("u_shine"), 1 / (1 + (ahead * ahead) / 260), Math.max(brake, 0) * 3);
    for (const x of [-CAR.lamp.x, CAR.lamp.x]) {
      gl.uniform2f(halo.at("u_centre"), x, CAR.lamp.y);
      this.card(halo, x - reach, CAR.lamp.y - reach, x + reach, CAR.lamp.y + reach);
    }
  }

  /** The damp air that its lamps light, past the car. */
  private mist() {
    const { gl, shaders: { mist } } = this;
    mist.use();
    gl.uniform1f(mist.at("u_away"), -3.6);
    this.card(mist, -5.2, 0, 5.2, 3.4);
  }

  /** What there is in the air between the car and the eyes: water from its wheels, and smoke when it waits. */
  private veil(stage: Stage, seen: Seen) {
    const { gl, shaders: { veil } } = this;
    const { pace, time, brake, ahead } = seen;
    const near = smooth((ahead - ROOM) / 1.5);
    const water = smooth((Math.abs(pace) - 0.04) / 0.5) * near;
    const smoke = smooth(1 - Math.abs(pace) * 6) * Math.min(1, Math.max(brake, 0)) * near;
    if (water + smoke < 0.01) return;
    const place = this.rectangle(stage, seen, AIR);
    veil.use();
    gl.uniform1f(veil.at("u_time"), time % 1000);
    gl.uniform2f(veil.at("u_force"), water, smoke);
    gl.scissor(place.x, place.y, place.width, place.height);
    gl.bindVertexArray(this.empty);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  /** Between its wheels there is only shade: without it the water would see the sun through the car. */
  private shade() {
    const { hole } = this.shaders;
    const { side, top } = UNDER;
    hole.use();
    this.gl.uniform4f(hole.at("u_plate"), side, top / 2, top / 2, 0);
    this.gl.uniform1f(hole.at("u_force"), 1);
    this.card(hole, -side, 0, side, top);
  }

  /** Upside down, in the water that is being drawn. */
  mirror(seen: Seen) {
    this.shade();
    this.body(seen.plate);
    this.glow(seen);
  }

  /** On the canvas. */
  draw(stage: Stage, seen: Seen) {
    const { gl, booth, shaders } = this;
    const { laid, hole } = shaders;
    const { plate, ahead } = seen;
    const place = this.rectangle(stage, seen);
    if (!place.width || !place.height) return;
    const { width, height } = gl.canvas;
    this.enter(place);
    gl.bindFramebuffer(gl.FRAMEBUFFER, booth.samples);
    gl.viewport(-place.x, -place.y, width, height);
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(0, 0, place.width, place.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    this.body(plate);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, booth.samples);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, booth.plain);
    gl.blitFramebuffer(0, 0, place.width, place.height, 0, 0, place.width, place.height, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.invalidateFramebuffer(gl.READ_FRAMEBUFFER, [gl.COLOR_ATTACHMENT0, gl.DEPTH_ATTACHMENT]);

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, width, height);
    gl.disable(gl.SCISSOR_TEST);
    if (ahead > ROOM) this.mist();
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(place.x, place.y, place.width, place.height);
    laid.use();
    gl.uniform2i(laid.at("u_from"), place.x, place.y);
    gl.bindVertexArray(this.empty);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    this.veil(stage, seen);
    gl.disable(gl.SCISSOR_TEST);

    if (plate.real > 0) {
      hole.use();
      gl.uniform1f(hole.at("u_force"), plate.real);
      gl.blendFunc(gl.ZERO, gl.ONE_MINUS_SRC_ALPHA);
      this.aroundPlate(hole, plate, 0.01);
      // The further the real plate goes, the less light it gets.
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.uniform1f(hole.at("u_force"), plate.real * 0.42 * smooth((ahead - 0.2) / 1.6));
      this.aroundPlate(hole, plate, 0.01);
    }
    this.glow(seen);
  }
}
