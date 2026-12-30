import type { Fireworks } from "./fireworks";
import { LAMPS, type Lights } from "./room";
import type { Moment } from "./show";
import { clamp, ease, mix, span } from "./steps";

/**
 * The three lamps: where the light of each one comes from, where it is seen, and how much it
 * gives. They were the orb of the last world, they light up one by one so that it can be seen
 * which shadows are of which, and they go up as rockets when it gets dark.
 */

/** Screens in which the orb of the last world becomes three lamps. */
const PARTING = { from: 0.5, to: 0.98 };
/** Height of the lamps and distance to the wall, in half heights of the stage. They hang higher than they are seen: the balls would be over the drawings. */
export const LAMP = { up: 1.12, away: 3.4 };
/** The orb lights as if it were this far from the wall, although it is seen next to it. */
const ORB_AWAY = 0.66;
/** How far under the stage they go before they are rockets. */
const UNDER = 0.25;

/** Red, green and blue of each lamp. Together they are white. */
const WHITE = [2.3, 0.1, 0.05, 0.07, 1.98, 0.12, 0.04, 0.14, 2.1];
/** The three colours that the orb is made of. */
const ORB = [0.6, 0.075, 0.06, 0.66, 0.3, 0.03, 0.46, 0.14, 0.13];
/** What the green lamp has to be for the wall to have the colour of the next world. */
const ANSWER = [0, 0, 0, 0.075, 2.35, 0.62, 0, 0, 0];
/** What there is without them. In the dark the eyes get used to it, and see more. */
const DIM = { day: [0.032, 0.035, 0.042], dark: [0.062, 0.066, 0.078], night: [0.013, 0.018, 0.034], answer: [0.01, 0.03, 0.016] } as const;
/** How bright the wall looks with each of them. */
const BRIGHT = [0.21, 0.72, 0.07];

/** Milliseconds between one lamp and the next one. */
const TURN = 500;
/** How fast they light up and go out, in times per second. */
const WARM = 9;
const COOL = 7;
/** Part of a change from which the new drawing can be lit, and what they give meanwhile. */
const SET = 0.86;
const LOW = 0.1;
/** Part of the last change in which the red one and the blue one go out. */
const LEAVES = [0.06, 1, 0.24];

const ACROSS = [0, 1, 2];
/** The digits of the raffle come out from left to right, and the lamp on the left throws its shadows to the right. */
const BACKWARDS = [2, 1, 0];

/** The brightest part of a colour is one. */
const tintOf = (colours: readonly number[], at: number) => {
  const own = colours.slice(at, at + 3);
  const most = Math.max(...own, 0.001);
  return own.map((part) => part / most);
};

export class Lamps {
  readonly lights: Lights = {
    places: new Float32Array(LAMPS * 3),
    colours: new Float32Array(LAMPS * 3),
    bulbs: new Float32Array(LAMPS * 4),
    tints: new Float32Array(LAMPS * 3),
    dim: [0, 0, 0],
    spot: 1,
    shade: 1,
    soft: 1,
  };
  /** The ones that the visitor has switched off. */
  off: readonly boolean[] = [];
  /** From 0 to 1, how bright the wall is. */
  bright = 0;

  private readonly power = new Float32Array(LAMPS);
  private readonly lit = [false, false, false];
  /** When the last one was lit. */
  private struck = -Infinity;
  private gap = 0.5;
  private bottom = -1;
  private orb = { y: 0, radius: 0.184 };
  private seen = { spots: [] as readonly { x: number; y: number }[], size: 0.03 };

  /** `bottom` is where the stage ends, `orb` the light that the last world leaves waiting, and `seen` where the lamps hang and how big they are. */
  fit(gap: number, bottom: number, orb: { y: number; radius: number }, seen: { spots: readonly { x: number; y: number }[]; size: number }) {
    Object.assign(this, { gap, bottom, orb, seen });
  }

  /** What a lamp should give in this moment, from 0 to 1. */
  private wanted(lamp: number, { scene, before, k, dealing }: Moment) {
    if (this.off[lamp] || scene === "wall" || scene === "sky") return 0;
    if (scene === "title") return Number(k > SET);
    // The green one stays, to write the first answer of the next world.
    if (scene === "answer") return Number(k < LEAVES[lamp] || lamp === 1);
    if (dealing) return LOW;
    return k > SET || (k < 1 - SET && before !== "sky") ? 1 : before === "sky" ? 0 : LOW;
  }

  /** True when any of them has changed, or is waiting to. */
  change(moment: Moment, now: number, seconds: number, still: boolean) {
    let changing = false;
    for (const lamp of moment.scene === "raffle" ? BACKWARDS : ACROSS) {
      let goal = this.wanted(lamp, moment);
      if (goal < 1) this.lit[lamp] = false;
      else if (!this.lit[lamp]) {
        // Each one waits for its turn.
        if (!still && now - this.struck < TURN) goal = 0;
        else {
          this.lit[lamp] = true;
          this.struck = now;
        }
        changing = true;
      }
      const left = goal - this.power[lamp];
      changing ||= left !== 0;
      this.power[lamp] = still || Math.abs(left) < 0.002 ? goal : this.power[lamp] + left * (1 - Math.exp(-seconds * (left > 0 ? WARM : COOL)));
    }
    return changing;
  }

  /** Sets the lights of the room. */
  shine(moment: Moment, sky: Fireworks, eye: readonly [number, number, number]) {
    const { scene, before, k, screens } = moment;
    const { lights, power } = this;
    const parted = ease(span(screens, PARTING));
    const answer = scene === "answer" ? ease(k) : 0;
    const spark = scene === "sky" ? clamp(k * 3 - 2) : before === "sky" ? clamp(1 - k * 2.5) : 0;
    const night = scene === "sky" ? ease(clamp(k * 1.6)) : before === "sky" ? 1 - ease(clamp(k * 1.6 - 0.4)) : 0;
    const most = Math.max(...power);

    for (let lamp = 0; lamp < LAMPS; lamp++) {
      if (spark > 0) sky.light(lamp, lights, eye, spark);
      else this.hang(lamp, moment, parted, answer);
    }
    const rest = [0, 1, 2].map((c) => mix(DIM.night[c], mix(DIM.dark[c], DIM.day[c], most), parted));
    lights.dim = [0, 1, 2].map((c) => mix(mix(rest[c], DIM.night[c], night), DIM.answer[c], answer)) as [number, number, number];
    lights.spot = clamp(parted * 1.3) * (1 - night) * (1 - answer * 0.85);
    // The sparks are the ones to be seen in the sky, not what they hide.
    lights.shade = 1 - night;
    lights.soft = 1 - ease(clamp(parted * 1.6));
    this.bright = power.reduce((sum, own, lamp) => sum + own * BRIGHT[lamp], 0);
  }

  private hang(lamp: number, { scene, before, k, screens }: Moment, parted: number, answer: number) {
    const { lights: { places, colours, bulbs, tints }, orb, seen, power } = this;
    const at = lamp * 3;
    // Around each other at first, and then each one to its place.
    const around = lamp * 2.1 + screens * 1.4;
    const x = Math.cos(around) * orb.radius * 0.4, y = orb.y + Math.sin(around) * orb.radius * 0.4;
    places[at] = mix(x, (lamp - 1) * this.gap, parted);
    places[at + 1] = mix(y, LAMP.up, parted);
    places[at + 2] = mix(ORB_AWAY, LAMP.away, parted ** 1.7);

    // The orb goes out as it comes apart, and they start from the dark.
    const ember = 1 - ease(clamp(parted * 1.35));
    const warm = tintOf(ORB, at), own = tintOf(WHITE, at);
    for (let c = 0; c < 3; c++) {
      colours[at + c] = ORB[at + c] * ember + mix(WHITE[at + c], ANSWER[at + c], lamp === 1 ? answer : 0) * power[lamp];
      tints[at + c] = mix(warm[c], own[c], parted);
    }

    const spot = seen.spots[lamp] ?? { x: 0, y: 1 };
    const fallen = scene === "sky" ? ease(clamp(k * 1.7)) : before === "sky" ? 1 - ease(clamp(k * 2 - 0.5)) : 0;
    const size = mix(orb.radius * 0.86, seen.size, clamp(parted * 1.9)) * (scene === "answer" ? 1 - ease(clamp(k * 2.4 - 1.3)) : 1);
    bulbs.set([mix(x, spot.x, parted), mix(mix(y, spot.y, parted), this.bottom - UNDER, fallen), size, Math.max(power[lamp], ember)], lamp * 4);
  }
}
