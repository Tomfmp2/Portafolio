import { BALLS } from "./pictures";
import { LAMPS, type Lights } from "./room";
import { clamp } from "./steps";

/** The three lamps go up as rockets, and the balls are what each of them throws. */

/** Seconds that a rocket takes to go up, and that what it throws is in the air. */
const RISE = 0.95;
const FALL = 3;
/** Seconds between two rockets when nobody launches them, and what they wait for somebody who does. */
const EVERY = 1.35;
const PATIENCE = 2.6;
/** Balls that go one behind the other. */
const TRAIL = 6;
/** How far from the wall it goes up and bursts. */
const AWAY = { up: 0.3, burst: 0.62 };
/** How far under the stage they are launched from. */
const UNDER = 0.35;

/** Each rocket takes the next one. */
const COLOURS = [[3, 0.5, 0.07], [2.7, 0.14, 1.05], [0.16, 1.5, 2.6], [2.8, 1.5, 0.22], [0.3, 2.3, 0.5], [1.1, 0.35, 3]];

const SPOT = 4;

interface Rocket {
  /** When it was launched. */
  at: number;
  x: number;
  y: number;
  colour: readonly number[];
  /** Changes the way in which its balls go. */
  twist: number;
}

export class Fireworks {
  aspect = 1.6;
  /** Where the stage ends. */
  bottom = -1;
  /** Colour of what each rocket throws. */
  readonly colours = new Float32Array(LAMPS * 3);
  private readonly rockets: Rocket[] = Array.from({ length: LAMPS }, () => ({ at: -1e9, x: 0, y: 0.4, colour: COLOURS[0], twist: 0 }));
  private readonly ways: Float32Array;
  private launched = 0;
  private next = 0;
  private now = 0;

  constructor() {
    const trails = Math.ceil(BALLS / LAMPS / TRAIL);
    this.ways = new Float32Array(trails * SPOT);
    // Evenly spread over a sphere, with a little disorder.
    for (let i = 0; i < trails; i++) {
      const up = 1 - (2 * (i + 0.5)) / trails, around = i * 2.399963, flat = Math.sqrt(1 - up * up);
      // Some of them stay close to the middle.
      const reach = i % 4 ? 0.72 + Math.random() * 0.42 : 0.3 + Math.random() * 0.3;
      this.ways.set([flat * Math.cos(around), up, flat * Math.sin(around), reach], i * SPOT);
    }
  }

  /** While the sky is `open`, one goes up from time to time. */
  advance(now: number, open: boolean) {
    this.now = now;
    if (!open) this.next = Math.max(this.next, now + 80);
    else if (now > this.next) {
      const side = this.launched % 2 ? 1 : -1;
      this.launch(side * this.aspect * (0.12 + Math.random() * 0.5), 0.22 + Math.random() * 0.38, now);
      this.next = now + EVERY * 1000;
    }
  }

  /** Somebody launches one to a place of the sky. */
  aim(x: number, y: number) {
    this.launch(x, y, this.now);
    this.next = this.now + PATIENCE * 1000;
  }

  /** The one that burst longest ago goes up again. */
  private launch(x: number, y: number, now: number) {
    const rocket = this.rockets.reduce((a, b) => (b.at < a.at ? b : a));
    Object.assign(rocket, { at: now, x, y, colour: COLOURS[this.launched % COLOURS.length], twist: Math.random() * 6.28 });
    this.launched++;
  }

  /** Where the rocket is after so many seconds: it slows down as it gets there. */
  private climb({ x, y, twist }: Rocket, seconds: number) {
    const k = clamp(seconds / RISE), gone = 1 - (1 - k) ** 2;
    const from = x * 0.82, floor = this.bottom - UNDER;
    return { x: from + (x - from) * gone + Math.sin(seconds * 19 + twist) * 0.008 * (1 - k), y: floor + (y - floor) * gone };
  }

  put(spots: Float32Array, glow: Float32Array, now: number) {
    const size = Math.min(1, this.aspect * 0.8) * 0.72;
    this.rockets.forEach((rocket, lamp) => {
      const { x, y, at, twist, colour } = rocket;
      this.colours.set(colour.map((part) => part * 1.5), lamp * 3);
      const seconds = (now - at) / 1000, burst = seconds - RISE;
      const cos = Math.cos(twist), sin = Math.sin(twist);
      const { ways } = this;
      for (let i = lamp, j = 0; i < BALLS; i += LAMPS, j++) {
        const to = i * SPOT, way = Math.floor(j / TRAIL) * SPOT, place = ((j % TRAIL) / (TRAIL - 1)) ** 0.7;
        const wx = ways[way], wy = ways[way + 1], wz = ways[way + 2], reach = ways[way + 3];
        const grain = 0.0075 + 0.0085 * (((j * 7919) % 97) / 97);
        if (seconds < 0 || burst > FALL || burst < 0) {
          // Behind the rocket, closer and closer until all of them are where it bursts.
          const behind = ((j * 0.618) % 1) * 0.3 * (1 - clamp(seconds / RISE) ** 3);
          const spot = burst > FALL || seconds < 0 ? { x, y: this.bottom - UNDER } : this.climb(rocket, seconds - behind);
          spots[to] = spot.x + wx * behind * 0.06;
          spots[to + 1] = spot.y + wy * behind * 0.05;
          spots[to + 2] = AWAY.up + (AWAY.burst - AWAY.up) * clamp(seconds / RISE) + wz * behind * 0.06;
          spots[to + 3] = seconds < 0 || burst > FALL || behind > seconds ? 0 : grain * (1 - behind * 1.6);
          glow[i] = lamp + clamp(0.9 - behind * 2.6) * 0.999;
          continue;
        }
        // The air stops them, and then they only fall.
        const run = (1 - Math.exp(-3.1 * (burst + 0.02))) * size * reach * (0.5 + 0.5 * place);
        const drop = 0.13 * burst * burst;
        spots[to] = x + (wx * cos + wz * sin) * run;
        spots[to + 1] = y + wy * run - drop;
        spots[to + 2] = Math.abs(AWAY.burst + (wz * cos - wx * sin) * run) + 0.01;
        const end = clamp((FALL - burst) / 1.1);
        spots[to + 3] = grain * (0.7 + 0.75 * place) * end;
        const spark = 0.72 + 0.28 * Math.sin(now / 38 + j * 2.4);
        glow[i] = lamp + clamp(Math.exp(-0.95 * burst) * (0.45 + 0.55 * place) * (burst > 0.7 ? spark : 1)) * end * 0.999;
      }
    });
  }

  /** The rocket lights the wall as it goes up, and much more when it bursts. */
  light(lamp: number, { places, colours, bulbs, tints }: Lights, eye: readonly [number, number, number], share: number) {
    const rocket = this.rockets[lamp];
    const seconds = (this.now - rocket.at) / 1000, burst = seconds - RISE;
    const flies = seconds > 0 && burst < FALL;
    const { x, y } = burst > 0 ? rocket : this.climb(rocket, Math.max(seconds, 0));
    const power = !flies ? 0 : burst < 0 ? 0.42 + 0.14 * Math.sin(this.now / 23) : 2 * Math.exp(-3.4 * burst) + 0.62 * Math.exp(-0.9 * burst) * clamp((FALL - burst) / 1.2);
    const away = burst < 0 ? AWAY.up + (AWAY.burst - AWAY.up) * clamp(seconds / RISE) : AWAY.burst;
    places.set([x, y, away], lamp * 3);
    colours.set(rocket.colour.map((part) => part * power * share), lamp * 3);
    const most = Math.max(...rocket.colour);
    tints.set(rocket.colour.map((part) => part / most), lamp * 3);
    const grow = eye[2] / (eye[2] - away), size = !flies ? 0 : burst < 0 ? 0.011 : 0.05 * Math.exp(-7 * burst);
    bulbs.set([eye[0] + (x - eye[0]) * grow, eye[1] + (y - eye[1]) * grow, size * grow, 1], lamp * 4);
  }
}
