import { tieHoles } from "../concrete";
import { PACE } from "../pace";
import { TRACE } from "./cloud";
import { Fireworks } from "./fireworks";
import { LAMP, Lamps } from "./lamps";
import { BALLS, chimneyOf, lampGap, type Picture, type Stage } from "./pictures";
import { BODY, LAMPS } from "./room";
import { clamp, ease, mix, span } from "./steps";

/**
 * What happens in the room, and when. It counts in screens of scroll from the moment the world
 * starts to open, so everything that the scroll moves can also be undone.
 */

type Act = Picture["act"];
/** The balls come out of the wall, and after that every scene is a drawing or the sky. */
type Scene = "wall" | Act | "sky";

/** A scene that takes the place of the one `before`, and how much of the change is done, from 0 to 1. */
export interface Moment {
  scene: Scene;
  before: Scene;
  k: number;
  screens: number;
  /** Whether the balls of the raffle are going to another number. */
  dealing: boolean;
}

/** Screens between which each scene takes the place of the one before. */
export const CUES: Record<Exclude<Scene, "wall">, { from: number; to: number }> = {
  title: { from: 0.6, to: 1.16 },
  ride: { from: 2.25, to: 2.8 },
  sky: { from: 3.7, to: 4.15 },
  raffle: { from: 5.3, to: 5.9 },
  answer: { from: PACE.feria.stays, to: PACE.feria.stays + PACE.api.opens * 0.72 },
};
const SCENES: Scene[] = ["wall", "title", "ride", "sky", "raffle", "answer"];
/** Where the visitor looks from. */
const EYE = 7;
/** How far the visitor moves with the pointer: the balls slide over their shadows. */
const LEAN = { x: 0.55, y: 0.3 };

/** Balls of the smoke of the locomotive, how many go together in each puff, and how many times they go up in a second. */
const SMOKE = { balls: 42, puff: 7, pace: 0.15 };
/** Part of a change that some balls wait before they move. */
const LAG = 0.36;
/** The cloud goes back to its place like something heavy that hangs: how hard it is pulled and what it loses. */
const SPRING = { pull: 26, loss: 4.4 };
/** Seconds that the balls of the raffle take to be another number. */
const DEAL = 1.1;

/** Numbers of a ball in space, before it is told apart from the rest: across, up, away and radius. */
const SPOT = 4;

/**
 * All of this happens in what is always in sight of the stage, in half heights of it from its middle. The room goes on below,
 * for when a phone hides the bars of its browser, and it is drawn from the middle of the whole stage, where that is only a
 * `share` of the height. This takes three numbers from one to the other: across, up, and a length.
 */
function lay(numbers: Float32Array | number[], at: number, share: number) {
  numbers[at] *= share;
  numbers[at + 1] = 1 - (1 - numbers[at + 1]) * share;
  numbers[at + 2] *= share;
}

export interface Hand {
  /** Turn around the vertical axis and around the horizontal one, in radians. */
  yaw: number;
  pitch: number;
}

export class Show {
  readonly bodies = new Float32Array((BALLS + SMOKE.balls) * BODY);
  readonly count = BALLS + SMOKE.balls;
  readonly lamps = new Lamps();
  readonly sparks = new Float32Array(LAMPS * 3);
  /** Where the visitor looks from. */
  readonly eye: [number, number, number] = [0, 0, EYE];
  readonly sky = new Fireworks();
  /** Where the visitor is holding the cloud. */
  hand: Hand | null = null;
  /** Where the pointer is, from -1 to 1. */
  pointer = { x: 0, y: 0 };

  private stage: Stage = { aspect: 1, floor: 0.6, family: "" };
  private share = 1;
  /** The same as `eye`, before it is laid on the stage. */
  private readonly seat: [number, number, number] = [0, 0, EYE];
  private lampGap = 0.5;
  private holes: { x: number; y: number }[] = [];
  private readonly clouds = new Map<Act, Float32Array>();
  /** The number that was there before, while the balls go to the new one. */
  private dealt: { before: Float32Array; at: number } | null = null;
  /** Whether a new number has been asked for, and it is still being worked out. */
  private asked = false;
  private readonly turn = { yaw: 0, pitch: 0, yawing: 0, pitching: 0 };
  private readonly odds = Float32Array.from({ length: (BALLS + SMOKE.balls) * 3 }, () => Math.random());
  private readonly here = new Float32Array(BALLS * SPOT);
  private readonly there = new Float32Array(BALLS * SPOT);
  private readonly other = new Float32Array(BALLS * SPOT);
  private readonly spots = new Float32Array((BALLS + SMOKE.balls) * SPOT);
  private readonly glow = new Float32Array(BALLS + SMOKE.balls);
  private readonly order = Array.from({ length: BALLS + SMOKE.balls }, (_, i) => i);
  private shown = "";

  /** `share` is the part of the whole stage that is always in sight. The orb that the last world leaves waiting, and where the lamps are going to be seen: see Lamps. */
  fit(stage: Stage, share: number, orb: Parameters<Lamps["fit"]>[2], seen: Parameters<Lamps["fit"]>[3]) {
    const bottom = 1 - 2 / share;
    this.stage = stage;
    this.share = share;
    this.lampGap = lampGap(stage.aspect);
    this.lamps.fit(this.lampGap, bottom, orb, seen);
    this.sky.bottom = bottom;
    this.holes = tieHoles(stage.aspect).map(({ x, y }) => ({ x: x * 2 - stage.aspect, y: 1 - y * 2 }));
    this.clouds.clear();
    this.dealt = null;
    this.asked = false;
    this.sky.aspect = stage.aspect;
    this.shown = "";
  }

  has(act: Act) {
    return this.clouds.has(act);
  }

  /** Whether the balls of the raffle are going to another number. */
  get dealing() {
    return this.asked || this.dealt !== null;
  }

  /** The lamps go down while the next number is worked out. */
  ask() {
    this.asked = true;
  }

  /** Takes the balls of a drawing, as the solver gives them. With `at` they go to it on their own. */
  learn(act: Act, cloud: Float32Array, width: number, height: number, at?: number) {
    const before = this.clouds.get(act);
    const own = new Float32Array(BALLS * TRACE);
    const half = height / 2;
    for (let i = 0; i < own.length; i += TRACE) {
      own[i] = (cloud[i] - width / 2 + 0.5) / half;
      own[i + 1] = (cloud[i + 1] - half + 0.5) / half;
      own[i + 2] = cloud[i + 2] / half;
      own[i + 3] = cloud[i + 3] / half;
    }
    this.clouds.set(act, own);
    if (at !== undefined && before) this.dealt = { before, at };
    this.asked = false;
    this.shown = "";
  }

  get yaw() {
    return this.turn.yaw;
  }

  /** Gives the cloud a push, in radians per second. */
  push(yaw: number, pitch = 0) {
    this.turn.yawing += yaw;
    this.turn.pitching += pitch;
  }

  /** Works out where everything is. False when nothing has changed since the last time. */
  advance(screens: number, now: number, seconds: number, still = false): boolean {
    const at = SCENES.findLastIndex((scene) => scene === "wall" || screens > CUES[scene].from);
    const scene = SCENES[at], before = SCENES[Math.max(0, at - 1)];
    const k = scene === "wall" ? 1 : still ? 1 : span(screens, CUES[scene]);
    const nights = scene === "sky" ? k : before === "sky" ? 1 - k : 0;
    this.sky.advance(now, scene === "sky" && k > 0.75 && !still);
    this.swing(seconds, still);
    const { turn, seat, pointer } = this;
    seat[0] += (pointer.x * LEAN.x - seat[0]) * Math.min(1, seconds * 5);
    seat[1] += (pointer.y * LEAN.y - seat[1]) * Math.min(1, seconds * 5);
    if (this.dealt && now - this.dealt.at > DEAL * 1000) {
      this.dealt = null;
      this.shown = "";
    }
    const moment: Moment = { scene, before, k, screens, dealing: this.dealing };
    const changing = this.lamps.change(moment, now, seconds, still);
    const alive = changing || (!still && (nights > 0 || this.dealt || scene === "ride" || (before === "ride" && k < 1)));
    const state = `${screens.toFixed(4)} ${turn.yaw.toFixed(4)} ${turn.pitch.toFixed(4)} ${seat[0].toFixed(3)} ${seat[1].toFixed(3)} ${alive ? now : ""}`;
    if (state === this.shown) return false;
    this.shown = state;

    this.glow.fill(0);
    this.put(scene, this.there, screens, now);
    if (k < 1) {
      this.put(before, this.here, screens, now);
      if (before === "wall") this.pour(this.here, this.there, k);
      else this.whirl(this.here, this.there, k);
    }
    this.spots.set(this.there);
    this.smoke(scene === "ride" ? clamp((k - 0.8) * 5) : before === "ride" ? clamp(1 - k * 5) : 0, now);
    this.spin(1 - nights);
    this.lamps.shine(moment, this.sky, seat);
    this.sparks.set(this.sky.colours);
    this.sort();
    this.settle();
    return true;
  }

  private swing(seconds: number, still: boolean) {
    const { turn, hand } = this;
    if (hand) {
      const follow = still ? 1 : Math.min(1, seconds * 16);
      turn.yawing = mix(turn.yawing, (hand.yaw - turn.yaw) / Math.max(seconds, 0.004), 0.3) * (still ? 0 : 1);
      turn.pitching = 0;
      turn.yaw += (hand.yaw - turn.yaw) * follow;
      turn.pitch += (hand.pitch - turn.pitch) * follow;
      return;
    }
    if (still) return void Object.assign(turn, { yaw: 0, pitch: 0, yawing: 0, pitching: 0 });
    // Once past half a turn, it is shorter to go on.
    if (Math.abs(turn.yaw) > Math.PI) turn.yaw -= Math.sign(turn.yaw) * Math.PI * 2;
    for (let left = Math.min(seconds, 0.05); left > 0; left -= 1 / 240) {
      const step = Math.min(left, 1 / 240);
      turn.yawing += (-turn.yaw * SPRING.pull - turn.yawing * SPRING.loss) * step;
      turn.pitching += (-turn.pitch * SPRING.pull - turn.pitching * SPRING.loss) * step;
      turn.yaw += turn.yawing * step;
      turn.pitch += turn.pitching * step;
    }
    if (Math.abs(turn.yaw) + Math.abs(turn.pitch) < 2e-4 && Math.abs(turn.yawing) + Math.abs(turn.pitching) < 2e-3) Object.assign(turn, { yaw: 0, pitch: 0, yawing: 0, pitching: 0 });
  }

  /** Where the balls of a scene are. */
  private put(scene: Scene, spots: Float32Array, screens: number, now: number) {
    if (scene === "sky") return this.sky.put(spots, this.glow, now);
    if (scene === "wall") {
      const { holes } = this;
      for (let i = 0; i < BALLS; i++) {
        const { x, y } = holes[i % holes.length] ?? { x: 0, y: 0 };
        spots.set([x, y, 0.001, 0], i * SPOT);
      }
      return;
    }
    const cloud = this.clouds.get(scene);
    if (!cloud) return void spots.fill(0);
    // The train comes from the left, and it never stops shaking.
    const late = scene === "ride" ? 1 - span(screens, CUES.ride) : 0;
    const x = -late * late * 0.7;
    const y = scene === "ride" ? -Math.abs(Math.sin(now / 145)) * 0.0055 : 0;
    this.place(cloud, spots, x, y);
    if (scene !== "raffle" || !this.dealt) return;
    this.place(this.dealt.before, this.other, 0, 0);
    this.whirl(this.other, spots, clamp((now - this.dealt.at) / (DEAL * 1000)));
  }

  /** From the shadows of each ball to its place in the room. Moving the shadows moves the drawing in one piece. */
  private place(cloud: Float32Array, spots: Float32Array, x: number, y: number) {
    for (let i = 0; i < BALLS; i++) this.stand(spots, i, cloud[i * TRACE] + x, cloud[i * TRACE + 1] + y, cloud[i * TRACE + 2], cloud[i * TRACE + 3]);
  }

  private stand(spots: Float32Array, i: number, x: number, y: number, gap: number, size: number) {
    const share = gap / this.lampGap, grow = 1 + share;
    spots[i * SPOT] = x / grow;
    spots[i * SPOT + 1] = (-y + LAMP.up * share) / grow;
    spots[i * SPOT + 2] = (LAMP.away * share) / grow;
    spots[i * SPOT + 3] = size / grow;
  }

  /** Out of the holes of the wall, one after the other, and each one to its place. Leaves the result in `to`. */
  private pour(from: Float32Array, to: Float32Array, k: number) {
    const lines = Math.max(1, this.holes.length);
    const turns = Math.ceil(BALLS / lines);
    for (let i = 0; i < BALLS; i++) {
      const wait = (Math.floor(i / lines) / turns) * 0.55 + this.odds[i * 3] * 0.05;
      const e = clamp((k - wait) / 0.4), at = i * SPOT;
      const out = 1 - (1 - e) ** 2, a = (1 - out) ** 2, b = 2 * out * (1 - out), c = out * out;
      const spread = 0.5 + this.odds[i * 3 + 1];
      // First straight out of the wall, and then to the cloud.
      to[at] = from[at] * (a + b) + to[at] * c;
      to[at + 1] = from[at + 1] * (a + b) + to[at + 1] * c;
      to[at + 2] = b * spread * 1.1 + to[at + 2] * c;
      to[at + 3] = e <= 0 ? 0 : to[at + 3] * mix(0.35, 1, out);
    }
  }

  /** One full turn, while each ball looks for its new place. Leaves the result in `to`. */
  private whirl(from: Float32Array, to: Float32Array, k: number) {
    const angle = ease(k) * Math.PI * 2, cos = Math.cos(angle), sin = Math.sin(angle);
    for (let i = 0; i < BALLS; i++) {
      const at = i * SPOT;
      const e = ease(clamp((k - this.odds[i * 3] * LAG) / (1 - LAG)));
      const loose = Math.sin(Math.PI * e);
      const x = mix(from[at], to[at], e) * (1 + loose * 0.3) + (this.odds[i * 3 + 1] - 0.5) * loose * 0.35;
      const y = mix(from[at + 1], to[at + 1], e) + (this.odds[i * 3 + 2] - 0.5) * loose * 0.5;
      const z = mix(from[at + 2], to[at + 2], e) - PIVOT;
      to[at] = x * cos + z * sin;
      to[at + 1] = y;
      to[at + 2] = PIVOT - x * sin + z * cos;
      to[at + 3] = mix(from[at + 3], to[at + 3], e);
    }
  }

  /** It comes out black, next to the wall. As it goes away from it, each lamp takes its own shadow with it. */
  private smoke(share: number, now: number) {
    const { spots, stage } = this;
    const { x, y, size } = share ? chimneyOf(stage) : { x: 0, y: 0, size: 0 };
    const high = y + 0.9, puffs = SMOKE.balls / SMOKE.puff;
    for (let j = 0; j < SMOKE.balls; j++) {
      const i = BALLS + j;
      const [across, up, large] = this.odds.subarray(i * 3, i * 3 + 3);
      const life = ((now / 1000) * SMOKE.pace + Math.floor(j / SMOKE.puff) / puffs + across * 0.018) % 1;
      // Each puff opens as it goes up.
      const open = size * (0.5 + 5 * life);
      const puff = size * (0.35 + 1.5 * large * large + life * 1.1) * Math.min(1, life * 16) * clamp((1 - life) * 4) * share;
      this.stand(spots, i, x - life ** 1.6 * stage.aspect * 0.62 + (across - 0.5) * open * 1.7, y - high * (1 - (1 - life) ** 1.8) * 0.9 + (up - 0.5) * open, this.lampGap * (0.012 + (0.16 + 0.3 * large) * life * life), puff);
    }
  }

  /** The turn that the visitor gives to everything. */
  private spin(share: number) {
    const yaw = this.turn.yaw * share, pitch = this.turn.pitch * share;
    if (!yaw && !pitch) return;
    const { spots } = this;
    const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
    for (let at = 0; at < spots.length; at += SPOT) {
      const x = spots[at], z = spots[at + 2] - PIVOT;
      const across = x * cy + z * sy, away = -x * sy + z * cy, up = spots[at + 1] - UP;
      spots[at] = across;
      spots[at + 1] = UP + up * cp - away * sp;
      spots[at + 2] = PIVOT + up * sp + away * cp;
    }
  }

  /** Everything to its place on the whole stage. */
  private settle() {
    const { bodies, eye, seat, share, lamps: { lights: { places, bulbs } } } = this;
    for (let at = 0; at < bodies.length; at += BODY) {
      lay(bodies, at, share);
      bodies[at + 3] *= share;
    }
    for (let lamp = 0; lamp < LAMPS; lamp++) {
      lay(places, lamp * 3, share);
      lay(bulbs, lamp * 4, share);
    }
    Object.assign(eye, seat);
    lay(eye, 0, share);
  }

  /** The ones that are closest to the wall go first. */
  private sort() {
    const { order, spots, bodies, glow } = this;
    order.sort((a, b) => spots[a * SPOT + 2] - spots[b * SPOT + 2]);
    order.forEach((ball, i) => {
      const from = ball * SPOT, to = i * BODY;
      bodies[to] = spots[from];
      bodies[to + 1] = spots[from + 1];
      // Nothing goes through the wall.
      bodies[to + 2] = Math.max(spots[from + 2], spots[from + 3]);
      bodies[to + 3] = spots[from + 3];
      bodies[to + 4] = glow[ball];
    });
  }
}

/** Where the cloud turns: how far from the wall and how high. */
const PIVOT = 1.75;
const UP = 0.2;
