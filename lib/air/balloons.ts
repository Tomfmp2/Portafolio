import { stir } from "@/lib/calm";
import { Helper } from "@/lib/helper";
import { Bodies, type Body } from "./bodies";
import { Burst } from "./burst";
import type { GlyphMask, InflatedGlyph, Skin } from "./inflate";
import { BalloonRenderer, type Colour, type GlyphBuffers, type LetterLook } from "./renderer";
import type { Point, Torn } from "./tear";
import { work, type Answer, type Order } from "./work";

/**
 * Turns the letters of a real heading into balloons. The DOM keeps deciding the
 * layout: every letter is measured where CSS put it and its balloon starts there,
 * flat and in the same ink, so the swap cannot be seen. Then the air comes in.
 */

export interface InflationReport {
  letters: number;
  triangles: number;
  milliseconds: number;
}

interface Glyph {
  buffers: GlyphBuffers;
  skin: Skin;
  discs: Float32Array;
  /** From the pen position on the baseline to the centre of the mesh, in em (y down). */
  centre: { x: number; y: number };
  triangles: number;
}

interface Letter {
  char: string;
  glyph: Glyph;
  body: Body;
  em: number;
  goalEm: number;
  air: { value: number; speed: number; goal: number };
  /** Seconds to wait before the air comes in. */
  delay: number;
  puff: number;
  /** From 0 to 1, how close its skin is to giving way. */
  strain: number;
  /** Seconds until another one is blown where it burst. */
  missing: number;
  poke: { x: number; y: number; depth: number };
  tilt: { x: number; y: number };
  stretch: { x: number; y: number };
  colour: [number, number, number];
  paint: Colour;
  rest: { x: number; y: number };
  phase: number;
  leaving: boolean;
  escape: number;
  /** Seconds that it has been away from its place, with nobody keeping it there. */
  astray: number;
}

interface Press {
  letter: Letter;
  at: { x: number; y: number };
  since: number;
  dragging: boolean;
  /** Seconds that the skin of this letter can take being pumped. */
  patience: number;
  /** The pieces it would leave, which are asked for as soon as the air goes in. */
  asked: boolean;
  torn: Torn | null;
}

/** A push that is still on its way to a letter. */
interface Gust {
  body: Body;
  after: number;
  vx: number;
  vy: number;
  spin: number;
}

export interface BalloonOptions {
  /** Weight and family of the printed letters, as in the CSS font shorthand. */
  weight: string;
  family: string;
  ink: Colour;
  wall: Colour;
  /** Colours a letter goes through every time it is tapped. */
  paints: Colour[];
  still: boolean;
  onReport: (report: InflationReport) => void;
}

const MAX_HELPERS = 3;
const PUMP_AFTER = 0.26;
const PUMP_RATE = 0.075;
const PUMP_LIMIT = 0.1;
/**
 * No balloon bursts before `safe` seconds of pumping, and from then on any of them can: half of them
 * hold for more than `half` seconds. The air that comes out pushes the rest, in em and radians per
 * second, less the further they are, and takes `delay` seconds to cross each em.
 */
const BURST = { safe: 0.9, half: 1.2, missing: 1, push: 6, spin: 3, delay: 0.022 };
/** What a letter does when it cannot take much more air: how far it shakes, and how fast, for each millisecond. */
const TREMBLE = { pixels: 1.6, angle: 0.012, pace: 0.11 };
/** A letter that is further than `far` from its place for `patience` seconds goes through the others until it is `near`, in em. */
const ASTRAY = { far: 0.3, near: 0.06, patience: 0.9 };
const DRAG_SLOP = 9;
const REST_AFTER = 14;
const COLLISION_FIT = 0.97;
/** What a letter does each second when it is being inflated, and when it falls or is thrown. */
const LIVELY = { air: 0.1, pixels: 40 };

/** How much taller than its font a letter is printed: the style sheet decides it, for the screens that are tall. */
const stretchOf = (span?: HTMLElement) => (span && parseFloat(getComputedStyle(span).getPropertyValue("--estira"))) || 1;

/** Those who inflate the letters. */
function hire(): Helper<Order, Answer>[] {
  const crew = Math.max(1, Math.min(MAX_HELPERS, (navigator.hardwareConcurrency || 2) - 1));
  return Array.from({ length: crew }, () => new Helper(new Worker(new URL("./inflate.worker.ts", import.meta.url), { type: "module" }), work));
}

/** The first ones are called as soon as there is a page: their code is one more download, and it can come while the rest gets ready. */
let early = typeof window === "undefined" ? null : hire();

export class Balloons {
  readonly bodies = new Bodies();
  private renderer: BalloonRenderer;
  private helpers: Helper<Order, Answer>[];
  private glyphs = new Map<string, Promise<Glyph>>();
  private letters: Letter[] = [];
  private requests = 0;
  private writes = 0;
  private stretch = 1;
  private frame = 0;
  private last = 0;
  private lastTouched = 0;
  private visible = true;
  private width = 1;
  private height = 1;
  private light = { x: 0, y: 0 };
  private pointer = { x: 0, y: 0, vx: 0, vy: 0, inside: false, time: 0 };
  private press: Press | null = null;
  private bursts: Burst[] = [];
  private gusts: Gust[] = [];
  /** Whether the letter that was held has burst before it was let go. */
  private burst = false;
  /** 0 while the cover fills the screen, 1 when the next world has taken over. */
  private gone = 0;

  constructor(private canvas: HTMLCanvasElement, private options: BalloonOptions) {
    this.renderer = new BalloonRenderer(canvas);
    this.helpers = early ?? hire();
    early = null;
  }

  /** Replaces the text. Letters that were already there travel to their new place. */
  async write(spans: HTMLElement[]) {
    const turn = ++this.writes;
    const start = performance.now();
    const chars = spans.map((span) => span.textContent ?? "");
    this.stretch = stretchOf(spans[0]);
    const [glyphs] = await Promise.all([Promise.all(chars.map((char) => this.glyph(char))), this.renderer.compiled()]);
    if (turn !== this.writes) return;
    const spare = this.letters.filter((letter) => !letter.leaving);
    const first = this.letters.length === 0;
    const next = spans.map((span, i) => {
      const { x, y, em } = this.place(span, glyphs[i]);
      const known = spare.findIndex((letter) => letter.glyph === glyphs[i]);
      const letter = known >= 0 ? spare.splice(known, 1)[0] : this.create(chars[i], glyphs[i], x, y, em);
      letter.rest = { x, y };
      letter.goalEm = em;
      letter.phase = i;
      if (known < 0) letter.delay = first ? 0.12 + i * 0.07 : 0.05 + i * 0.05;
      else letter.astray = ASTRAY.patience;
      return letter;
    });
    spare.forEach((letter) => { letter.leaving = true; letter.air.goal = 0.1; });
    this.letters = [...next, ...this.letters.filter((letter) => letter.leaving && !letter.missing)];
    this.enlist();
    if (this.options.still) this.settle();
    this.options.onReport({
      letters: next.length,
      triangles: next.reduce((sum, letter) => sum + letter.glyph.triangles, 0),
      milliseconds: performance.now() - start,
    });
    this.wake();
  }

  /** Only the letters that are there can be touched, or touch each other. */
  private enlist() {
    this.bodies.list = this.letters.filter(({ leaving, missing }) => !leaving && !missing).map(({ body }) => body);
  }

  /** The layout moved: put every letter where its span is now. The ones that are let go fall down to `floor`. */
  resize(spans: HTMLElement[], width: number, height: number, ratio: number, floor: number) {
    this.width = width;
    this.height = height;
    this.renderer.resize(width, height, ratio);
    this.bodies.bounds = { left: 0, right: width, top: -height, bottom: floor };
    // A phone that is turned round wants letters of another shape.
    if (this.letters.length && stretchOf(spans[0]) !== this.stretch) return void this.write(spans);
    spans.forEach((span, i) => {
      const letter = this.letters[i];
      if (!letter || letter.leaving) return;
      const { x, y, em } = this.place(span, letter.glyph);
      letter.rest = { x, y };
      letter.goalEm = em;
    });
    if (this.options.still) this.settle();
    this.wake();
  }

  show(visible: boolean) {
    this.visible = visible;
    if (visible) this.wake();
    else cancelAnimationFrame(this.frame);
    if (!visible) this.frame = 0;
  }

  /** The visitor scrolls: the letters let go and float away. */
  leave(progress: number) {
    if (progress === this.gone) return;
    this.gone = progress;
    this.wake();
  }

  /** A push for everyone, such as the page being scrolled quickly. */
  shake(x: number, y: number) {
    this.letters.forEach(({ body, phase }) => {
      body.vx += x * (0.7 + ((phase * 37) % 7) / 10);
      body.vy += y * (0.7 + ((phase * 53) % 7) / 10);
      body.spin += (x - y) * 0.0006 * (phase % 2 ? 1 : -1);
    });
    this.wake();
  }

  set loose(loose: boolean) {
    this.bodies.loose = loose;
    if (loose) this.letters.forEach(({ body, phase }) => { body.spin += phase % 2 ? 0.8 : -0.8; });
    this.wake();
  }

  get loose() {
    return this.bodies.loose;
  }

  tiltGravity(x: number, y: number) {
    this.bodies.gravity = { x, y };
    if (this.bodies.loose) this.wake();
  }

  move(x: number, y: number) {
    const now = performance.now();
    const dt = Math.max(8, now - this.pointer.time) / 1000;
    const fresh = this.pointer.inside && dt < 0.12;
    this.pointer = { x, y, vx: fresh ? (x - this.pointer.x) / dt : 0, vy: fresh ? (y - this.pointer.y) / dt : 0, inside: true, time: now };
    if (this.press) {
      const { press } = this;
      if (!press.dragging && Math.hypot(x - press.at.x, y - press.at.y) > DRAG_SLOP) press.dragging = true;
      const hold = this.bodies.holds.get(0);
      if (hold) hold.target = { x, y };
    } else if (fresh) {
      const hit = this.bodies.at(x, y);
      if (hit) {
        const { body, local } = hit;
        body.vx += (this.pointer.vx - body.vx) * 0.1;
        body.vy += (this.pointer.vy - body.vy) * 0.1;
        body.spin += (local.x * this.pointer.vy - local.y * this.pointer.vx) * 0.000012;
      }
    }
    this.wake();
  }

  /** Returns whether a letter was grabbed. */
  grab(x: number, y: number) {
    this.move(x, y);
    const hit = this.bodies.at(x, y);
    const letter = hit && this.letters.find((one) => one.body === hit.body);
    if (!hit || !letter) return false;
    this.press = { letter, at: { x, y }, since: performance.now(), dragging: false, patience: BURST.safe - Math.log2(1 - Math.random()) * BURST.half, asked: false, torn: null };
    this.bodies.holds.set(0, { body: hit.body, local: hit.local, target: { x, y } });
    return true;
  }

  /** Whether there is a letter there. */
  over(x: number, y: number) {
    return this.bodies.at(x, y) !== null;
  }

  /** Returns what has been done with the letter that was held. */
  release(): "dragged" | "pumped" | "tapped" | null {
    const { press, burst } = this;
    this.letGo();
    this.burst = false;
    if (!press) return burst ? "pumped" : null;
    const { letter } = press;
    const pumped = letter.puff > PUMP_LIMIT * 0.3 && !press.dragging;
    if (pumped) {
      letter.escape = 1.5;
      letter.body.spin += letter.phase % 2 ? 5 : -5;
    } else if (!press.dragging) {
      const { paints, ink } = this.options;
      const wheel = [ink, ...paints];
      letter.paint = wheel[(wheel.indexOf(letter.paint) + 1) % wheel.length];
      letter.air.speed -= 5;
    }
    this.wake();
    return press.dragging ? "dragged" : pumped ? "pumped" : "tapped";
  }

  private letGo() {
    this.bodies.holds.clear();
    this.press = null;
  }

  private ask(order: { mask: GlyphMask }, transfer: Transferable[]): Promise<{ glyph: InflatedGlyph }>;
  private ask(order: { skin: Skin; hole: Point }): Promise<{ torn: Torn }>;
  private ask(order: Order, transfer?: Transferable[]) {
    return this.helpers[++this.requests % this.helpers.length].ask(order, transfer);
  }

  /** Tearing a skin takes longer than a frame, so its pieces are ready before it can burst. */
  private weaken(press: Press) {
    const { letter: { body, em, glyph }, at } = press;
    const across = { x: (at.x - body.x) / em, y: (body.y - at.y) / em };
    const hole = { x: across.x * Math.cos(body.angle) - across.y * Math.sin(body.angle), y: across.x * Math.sin(body.angle) + across.y * Math.cos(body.angle) };
    press.asked = true;
    void this.ask({ skin: glyph.skin, hole }).then(({ torn }) => { press.torn = torn; });
  }

  /** The skin of a letter gives way where it was held: it flies off in pieces, and its air pushes the rest. */
  private pop({ letter, at }: Press, { skin, scraps }: Torn) {
    const { body, em, colour, puff, air } = letter;
    this.bursts.push(new Burst(this.renderer.upload(skin), scraps, { x: body.x, y: body.y, angle: body.angle, em, air: air.value, puff, colour: [...colour] }, at));

    for (const { body: other, phase } of this.letters) {
      if (other === body) continue;
      const far = Math.hypot(other.x - body.x, other.y - body.y) || 1;
      const share = 1 / (1 + 0.4 * (far / em) ** 2);
      const push = (BURST.push * em * share) / far;
      this.gusts.push({ body: other, after: (far / em) * BURST.delay, vx: (other.x - body.x) * push, vy: (other.y - body.y) * push, spin: BURST.spin * share * (phase % 2 ? 1 : -1) });
    }

    Object.assign(letter, { missing: BURST.missing, puff: 0, strain: 0, em: 0, air: { value: 0, speed: 0, goal: 1 } });
    this.enlist();
    this.letGo();
    this.burst = true;
    this.wake();
  }

  /** Another balloon starts to be blown where the last one burst. */
  private blow(letter: Letter) {
    const { body, rest } = letter;
    Object.assign(body, { ...rest, angle: 0, vx: 0, vy: 0, spin: 0, thrust: 0 });
    letter.missing = 0;
    this.enlist();
  }

  leavePointer() {
    this.pointer.inside = false;
    this.wake();
  }

  dispose() {
    cancelAnimationFrame(this.frame);
    this.helpers.forEach((helper) => helper.dispose());
    this.renderer.dispose();
  }

  private font(px: number) {
    return `${this.options.weight} ${px}px ${this.options.family}`;
  }

  private glyph(char: string) {
    const key = `${char}${this.stretch}`;
    const known = this.glyphs.get(key);
    if (known) return known;
    const made = this.make(char);
    this.glyphs.set(key, made);
    return made;
  }

  private async make(char: string): Promise<Glyph> {
    const small = this.width < 700;
    const { stretch } = this;
    const em = small ? 170 : 230;
    const pad = 8;
    const surface = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
    if (!surface) throw new Error("Sin lienzo 2D");
    surface.font = this.font(em);
    const box = surface.measureText(char);
    const left = Math.ceil(box.actualBoundingBoxLeft) + pad;
    const top = Math.ceil(box.actualBoundingBoxAscent * stretch) + pad;
    const width = Math.max(4, left + Math.ceil(box.actualBoundingBoxRight) + pad);
    const height = Math.max(4, top + Math.ceil(box.actualBoundingBoxDescent * stretch) + pad);
    surface.canvas.width = width;
    surface.canvas.height = height;
    surface.font = this.font(em);
    surface.setTransform(1, 0, 0, stretch, left, top);
    surface.fillText(char, 0, 0);
    const pixels = surface.getImageData(0, 0, width, height).data;
    const alpha = new Uint8Array(width * height);
    for (let i = 0; i < alpha.length; i++) alpha[i] = pixels[i * 4 + 3];
    const { glyph } = await this.ask({ mask: { alpha, width, height, em, step: small ? 4.6 : 4.2 } }, [alpha.buffer]);
    return {
      buffers: this.renderer.upload(glyph),
      skin: { positions: glyph.positions, normals: glyph.normals, indices: glyph.indices },
      discs: glyph.discs,
      centre: { x: (width / 2 - left) / em, y: (height / 2 - top) / em },
      triangles: glyph.indices.length / 3,
    };
  }

  /** Centre of the balloon that covers a printed letter, in canvas px. */
  private place(span: HTMLElement, glyph: Glyph) {
    const box = span.getBoundingClientRect();
    const frame = this.canvas.getBoundingClientRect();
    const em = parseFloat(getComputedStyle(span).fontSize);
    const ruler = document.createElement("canvas").getContext("2d");
    let ascent = 0.8;
    let descent = 0.2;
    if (ruler) {
      ruler.font = this.font(100);
      const metrics = ruler.measureText("M");
      ascent = metrics.fontBoundingBoxAscent / 100;
      descent = metrics.fontBoundingBoxDescent / 100;
    }
    // An inline box is as tall as the font says, so its top gives the baseline whatever the line height is.
    const baseline = box.top + (box.height * ascent) / (ascent + descent);
    return { x: box.left - frame.left + glyph.centre.x * em, y: baseline - frame.top + glyph.centre.y * em, em };
  }

  private create(char: string, glyph: Glyph, x: number, y: number, em: number): Letter {
    const discs = [];
    let bound = 0;
    for (let i = 0; i < glyph.discs.length; i += 3) {
      const disc = { x: glyph.discs[i] * em, y: -glyph.discs[i + 1] * em, r: glyph.discs[i + 2] * em * COLLISION_FIT };
      discs.push(disc);
      bound = Math.max(bound, Math.hypot(disc.x, disc.y) + disc.r);
    }
    const { ink } = this.options;
    return {
      char,
      glyph,
      em,
      goalEm: em,
      body: { x, y, angle: 0, vx: 0, vy: 0, spin: 0, home: { x, y, angle: 0 }, discs, bound, scale: 1, mass: Math.max(1, discs.length / 4), thrust: 0, passing: false, squeeze: { x: 0, y: 0 } },
      air: { value: 0, speed: 0, goal: 1 },
      delay: 0,
      puff: 0,
      strain: 0,
      missing: 0,
      poke: { x: 0, y: 0, depth: 0 },
      tilt: { x: 0, y: 0 },
      stretch: { x: 1, y: 1 },
      colour: [...ink],
      paint: ink,
      rest: { x, y },
      phase: 0,
      leaving: false,
      escape: 0,
      astray: 0,
    };
  }

  /** Final pose with no animation, for visitors who asked for less motion. */
  private settle() {
    this.letters = this.letters.filter((letter) => !letter.leaving);
    this.letters.forEach((letter) => {
      Object.assign(letter.body, { x: letter.rest.x, y: letter.rest.y, angle: 0, vx: 0, vy: 0, spin: 0 });
      letter.em = letter.goalEm;
      letter.air = { value: 1, speed: 0, goal: 1 };
      letter.delay = 0;
    });
  }

  private wake() {
    this.lastTouched = performance.now();
    if (this.frame || !this.visible) return;
    this.last = performance.now();
    this.frame = requestAnimationFrame(this.tick);
  }

  private tick = (now: number) => {
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    if (this.options.still) {
      this.frame = 0;
      this.draw();
      return;
    }
    const idle = (now - this.lastTouched) / 1000;
    this.animate(dt, now / 1000, Math.max(0, 1 - idle / REST_AFTER));
    this.draw();
    if (this.lively) stir();
    const busy = idle < REST_AFTER || !this.bodies.still;
    this.frame = busy && this.visible ? requestAnimationFrame(this.tick) : 0;
  };

  /** Whether a letter is doing something more than swaying. */
  private get lively() {
    return this.press !== null || this.bursts.length > 0 || this.letters.some(({ delay, air, body }) => delay > 0 || Math.abs(air.speed) > LIVELY.air || Math.hypot(body.vx, body.vy) > LIVELY.pixels);
  }

  /** The pieces fly on, and the air of each burst gets to the letters that are further away. */
  private scatter(dt: number) {
    this.bursts.forEach((burst) => burst.advance(dt));
    this.bursts.filter(({ over }) => over).forEach(({ buffers }) => this.renderer.forget(buffers));
    this.bursts = this.bursts.filter(({ over }) => !over);

    this.gusts.forEach((gust) => { gust.after -= dt; });
    this.gusts.filter(({ after }) => after <= 0).forEach(({ body, vx, vy, spin }) => {
      body.vx += vx;
      body.vy += vy;
      body.spin += spin;
    });
    this.gusts = this.gusts.filter(({ after }) => after > 0);
  }

  private animate(dt: number, time: number, sway: number) {
    const { pointer, width, height } = this;
    const ease = 1 - Math.exp(-dt * 7);
    const aim = pointer.inside ? { x: (pointer.x / width) * 2 - 1, y: 1 - (pointer.y / height) * 2 } : { x: 0, y: 0 };
    this.light.x += (aim.x - this.light.x) * ease;
    this.light.y += (aim.y - this.light.y) * ease;
    this.scatter(dt);
    const { press } = this;
    const pumped = press && !press.dragging ? (performance.now() - press.since) / 1000 - PUMP_AFTER : 0;
    if (press && pumped > 0) {
      press.letter.puff = Math.min(PUMP_LIMIT, press.letter.puff + PUMP_RATE * dt);
      if (!press.asked) this.weaken(press);
      if (pumped > press.patience && press.torn) this.pop(press, press.torn);
    }

    const touched = pointer.inside ? this.bodies.at(pointer.x, pointer.y) : null;
    for (const letter of this.letters) {
      const { body, air, phase } = letter;
      if (letter.missing) {
        letter.missing = Math.max(0, letter.missing - dt);
        if (letter.missing) continue;
        this.blow(letter);
      }
      letter.strain = press?.letter === letter ? Math.min(1, Math.max(0, pumped / BURST.safe - 0.5)) : 0;
      const lift = Math.max(0, this.gone * 1.35 - (phase % 5) * 0.07);
      body.home.x = letter.rest.x + Math.sin(time * 0.8 + phase * 1.7) * 3 * sway + Math.sin(phase * 2.4) * lift * 90;
      body.home.y = letter.rest.y + Math.sin(time * 1.1 + phase * 2.3) * 4 * sway - lift * lift * height * 1.3;
      body.home.angle = Math.sin(time * 0.9 + phase * 1.3) * 0.022 * sway + Math.sin(phase * 3.1) * lift * 0.9;
      this.guide(letter, dt);
      if (letter.leaving) {
        body.y -= dt * height * (0.35 + (phase % 4) * 0.1);
        body.angle += dt * (phase % 2 ? 1.2 : -1.2);
      }

      if (letter.escape > 0) {
        letter.escape -= dt;
        letter.puff = Math.max(0, letter.puff - dt * 0.07);
        air.goal = letter.escape > 0 ? 0.32 : 1;
        body.thrust = letter.escape > 0 ? 5200 : 0;
        body.spin += Math.sin(time * 9 + phase) * dt * 26;
      } else if (press?.letter !== letter) letter.puff *= Math.exp(-dt * 3);

      if (letter.delay > 0) letter.delay -= dt;
      else {
        air.speed += ((air.goal - air.value) * 150 - air.speed * 9) * dt;
        air.value = Math.max(0, air.value + air.speed * dt);
      }
      letter.em += (letter.goalEm - letter.em) * (1 - Math.exp(-dt * 9));
      const grown = letter.em / (body.bound ? this.boundEm(letter) : 1);
      body.scale = grown * (0.94 + 0.06 * Math.min(1.3, air.value) + letter.puff * 1.6);

      const poked = touched?.body === body;
      const depth = poked ? (press?.letter === letter ? 0.075 : 0.045) : 0;
      if (poked && touched) {
        const em = this.boundEm(letter);
        const follow = letter.poke.depth < 0.004 ? 1 : 1 - Math.exp(-dt * 22);
        letter.poke.x += (touched.local.x / em - letter.poke.x) * follow;
        letter.poke.y += (-touched.local.y / em - letter.poke.y) * follow;
      }
      letter.poke.depth += (depth - letter.poke.depth) * (1 - Math.exp(-dt * 11));

      const limit = (value: number, most: number) => Math.max(-most, Math.min(most, value));
      const soft = 1 - Math.exp(-dt * 10);
      letter.tilt.x += (limit(body.vy * 0.0007, 0.6) + limit(-letter.poke.y * letter.poke.depth * 9, 0.3) - letter.tilt.x) * soft;
      letter.tilt.y += (limit(body.vx * 0.0007, 0.6) + limit(letter.poke.x * letter.poke.depth * 9, 0.3) - letter.tilt.y) * soft;
      const squash = { x: limit(body.squeeze.x * 0.012, 0.16), y: limit(body.squeeze.y * 0.012, 0.16) };
      letter.stretch.x += (1 - squash.x + squash.y * 0.5 - letter.stretch.x) * soft;
      letter.stretch.y += (1 - squash.y + squash.x * 0.5 - letter.stretch.y) * soft;
      for (let c = 0; c < 3; c++) letter.colour[c] += (letter.paint[c] - letter.colour[c]) * (1 - Math.exp(-dt * 6));
    }
    if (this.letters.some((letter) => letter.leaving && letter.body.y < -letter.em)) this.letters = this.letters.filter((letter) => !letter.leaving || letter.body.y >= -letter.em);
    this.bodies.step(dt);
  }

  /** A letter that cannot get back to its place, because others are in the way, goes through them. */
  private guide(letter: Letter, dt: number) {
    const { body } = letter;
    const away = Math.hypot(body.home.x - body.x, body.home.y - body.y) / letter.goalEm;
    const kept = this.bodies.loose || letter.escape > 0 || this.press?.letter === letter;
    if (kept || away < ASTRAY.near) letter.astray = 0;
    else if (away > ASTRAY.far) letter.astray += dt;
    body.passing = letter.astray >= ASTRAY.patience;
  }

  /** Em the collision discs were measured at. */
  private boundEm(letter: Letter) {
    const { discs } = letter.body;
    return discs.length ? discs[0].r / (letter.glyph.discs[2] * COLLISION_FIT) : letter.em;
  }

  private draw() {
    const looks: LetterLook[] = this.letters.filter(({ missing }) => !missing).map((letter) => ({
      glyph: letter.glyph.buffers,
      x: letter.body.x + letter.strain * TREMBLE.pixels * Math.sin(this.last * TREMBLE.pace),
      y: letter.body.y + letter.strain * TREMBLE.pixels * Math.cos(this.last * TREMBLE.pace * 1.3),
      angle: letter.body.angle + letter.strain * TREMBLE.angle * Math.sin(this.last * TREMBLE.pace * 0.8),
      tilt: letter.tilt,
      stretch: letter.stretch,
      em: letter.em,
      air: letter.air.value,
      puff: letter.puff,
      poke: letter.poke,
      colour: letter.colour,
    }));
    this.renderer.draw([...looks, ...this.bursts.flatMap(({ looks: pieces }) => pieces)], this.options.wall, this.light);
  }
}
