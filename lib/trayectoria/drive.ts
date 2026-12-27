import { PACE } from "@/lib/pace";
import { metresAt } from "./route";

/** Screens of scroll between the start of the trip and each stop. */
const STOPS_AT = [0.45, 1.75, 3.05, 4.35];
/** The words of a stop are said so many screens before and after it: there is more time for the first one. */
const AROUND = { first: 0.55, others: 0.42 };
/** Dawn starts breaking on the way to what has not happened yet, and the trip ends with the sun out. */
export const DAWN = { from: 3.3, to: PACE.trayectoria.stays - PACE.trayectoria.opens };
/** Then the road is left behind, and in so many screens there is nothing but sun. */
export const TOWARDS_SUN = PACE.contacto.opens;
/** How fast each thing follows what is asked of it, per second. */
const FOLLOW = { screens: 8, aside: 3.5, lightsOn: 18, lightsOff: 6, brake: 7 };
/** Speed, in stretches of `near` per second, at which the brakes are off, or the car is going backwards. */
const FREE = 1.6;
const BACKWARDS = -0.35;
const QUIET = 1e-3;
/**
 * Metres to the car ahead, in lengths of `near`: past the words at each stop; between one and the
 * next we catch up with it, and when it goes away it uncovers what comes; and with the sun out.
 */
const GAP = { stop: 5.6, between: 1.95, dawn: 3.9 };

const clamp = (value: number) => Math.min(1, Math.max(0, value));
const reach = (rate: number, seconds: number) => 1 - Math.exp(-rate * seconds);

/** The trip: it follows the scroll and the hand of the visitor, always a little behind, as something with weight. */
export class Drive {
  /** What the visitor asks for. The scroll goes in screens since the start of the trip. */
  readonly wanted = { screens: -1, aside: 0, high: false };
  screens = -1;
  aside = 0;
  high = 0;
  /** Braking, from 0 to 1; reversing, below zero. */
  brake = 1;
  /** Metres driven in the last step. */
  advanced = 0;

  /** Goes on for some seconds and says whether anything has moved. */
  advance(seconds: number, near: number) {
    const { wanted } = this;
    const before = this.metres(near);
    const steps = [
      (wanted.screens - this.screens) * reach(FOLLOW.screens, seconds),
      (wanted.aside - this.aside) * reach(FOLLOW.aside, seconds),
      ((wanted.high ? 1 : 0) - this.high) * reach(wanted.high ? FOLLOW.lightsOn : FOLLOW.lightsOff, seconds),
    ];
    this.screens += steps[0];
    this.aside += steps[1];
    this.high += steps[2];
    this.advanced = this.metres(near) - before;
    const speed = seconds ? this.advanced / near / seconds : 0;
    const pedal = speed < BACKWARDS ? -1 : clamp(1 - speed / FREE);
    const press = (pedal - this.brake) * reach(FOLLOW.brake, seconds);
    this.brake += press;
    return [...steps, press].some((step) => Math.abs(step) > QUIET / 10);
  }

  /** Everything in its place at once: the first time, and for whoever asked for less motion. */
  settle() {
    this.screens = this.wanted.screens;
    this.aside = this.wanted.aside;
    this.high = this.wanted.high ? 1 : 0;
    this.brake = 1;
    this.advanced = 0;
  }

  metres(near: number) {
    return metresAt(this.screens, STOPS_AT, near);
  }

  get dawn() {
    return clamp((this.screens - DAWN.from) / (DAWN.to - DAWN.from));
  }

  /** The way to the sun that has been covered, from 0 to 1. */
  get approach() {
    return clamp((this.screens - DAWN.to) / TOWARDS_SUN);
  }

  /** The stop where the car is, or -1 on the way from one to another. */
  get stop() {
    return STOPS_AT.findIndex((at, i) => Math.abs(this.screens - at) < (i ? AROUND.others : AROUND.first));
  }
}

/** The stop that is closest to some screens of scroll: without motion, the car goes from one to another at once. */
export function closestStop(screens: number) {
  const away = STOPS_AT.map((at) => Math.abs(at - screens));
  return STOPS_AT[away.indexOf(Math.min(...away))];
}

const smooth = (t: number) => { const k = clamp(t); return k * k * (3 - 2 * k); };

/** How far ahead the car is, in lengths of `near`. */
export function gapAt(screens: number) {
  const next = STOPS_AT.findIndex((at) => at > screens);
  if (next === 0) return GAP.stop;
  if (next < 0) return GAP.stop + (GAP.dawn - GAP.stop) * smooth((screens - STOPS_AT[STOPS_AT.length - 1] - 0.1) / 0.45);
  const [from, to] = [STOPS_AT[next - 1], STOPS_AT[next]];
  const part = (screens - from) / (to - from);
  // Quick to catch up, and slow to let go: the words need their time to be read.
  return GAP.stop + (GAP.between - GAP.stop) * smooth((part - 0.18) / 0.24) * smooth((0.80 - part) / 0.26);
}

export const screensOf = (stop: number) => STOPS_AT[stop];
