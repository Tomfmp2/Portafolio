import { LANE } from "./route";

/** Where the sun ends up over the horizon, and half its width, in heights of the stage. */
export const SUN = { up: 0.17, wide: 0.065 };

/** What the driver sees, in pixels of the stage, and how high the eyes are, in metres. */
export interface View {
  /** Pixels that something one metre wide takes up one metre away. */
  focal: number;
  horizon: number;
  eyes: number;
  /** Metres ahead at which the road starts to fall to the valley. */
  crest: number;
}

/** The crest is past the words of a stop and the car that waits behind them, in lengths of `near`. */
const CREST_AT = 6.4;

/** The first word of a stop goes from side to side at the bottom of what is always in sight, `clear`, whatever its shape. */
export function driverView(width: number, clear: number): View & { near: number } {
  const tall = clear > width;
  const horizon = clear * (tall ? 0.42 : 0.4);
  const below = clear * (tall ? 0.94 : 0.965) - horizon;
  const lane = Math.min(width * (tall ? 0.94 : 0.9), below * 2.75);
  const focal = tall ? width * 1.15 : clear * 0.92;
  const near = (LANE * focal) / lane;
  return { focal, horizon, eyes: (below * near) / focal, crest: near * CREST_AT, near };
}

/** Past the crest, metres that the road has fallen where it is so far ahead. The shaders do the same. */
export const FALLS = 0.0007;
export const dropAt = (z: number, crest: number) => Math.max(z - crest, 0) ** 2 * FALLS;

/** The parts of the car that the page has to know, in metres from the point of the road under its plate. */
export const CAR = {
  /** One of its two tail lamps. */
  lamp: { x: 0.489, y: 0.624 },
  /** The middle of the hollow for the plate, which is under its own little lamp. */
  plateAt: 0.652,
  /** The box that holds it all, with room for what the springs let it move. */
  box: { side: 0.86, bottom: 0, top: 1.9, from: -0.18, to: 3.45 },
  /** A slice of its bodywork, between the bumper and the rear window, through which nothing can be seen. */
  solid: { side: 0.56, bottom: 0.40, top: 0.88, from: 0.15, to: 0.15 },
};

/** How the body of the car moves over its springs, in metres and radians, and where the car is in its lane. */
export interface Posture {
  up: number;
  /** Lifting its nose. */
  pitch: number;
  /** Leaning to the left. */
  roll: number;
  drift: number;
  yaw: number;
  /** What its wheels have turned. */
  turned: number;
}

/** The point around which the body moves. The shaders do the same. */
export const SPRINGS = { y: 0.24, z: 1.75 };

/** What the springs move the plate: metres to the right, up and forward, and radians to the left. */
export const plateMoved = ({ up, pitch, roll, drift }: Posture) => ({
  x: drift - roll * (CAR.plateAt - SPRINGS.y),
  y: up - pitch * SPRINGS.z,
  z: -pitch * (CAR.plateAt - SPRINGS.y),
  turned: roll,
});

/** The plate of the last world, on the car: half its width, in metres, and the narrowest that it can be for its height. */
const PLATE = { wide: 0.148, wideWhenTall: 0.095, narrowest: 0.885 };
/** On a tall screen the letters are over the middle: how far down their centre is, in `clear` heights (lib/screen.ts). */
const LETTERS_AT = 0.425;

export interface Plate {
  /** Half its size, in metres. */
  x: number;
  y: number;
  /** How far over the middle of the screen the middle of the plate was, in metres of the car. */
  raised: number;
  rows: 1 | 2;
}

/** The car only takes the part of the plate where its letters are: a screen may be much taller than any plate. */
export function plateFor(width: number, height: number, clear: number): Plate {
  const tall = height > width;
  const x = tall ? PLATE.wideWhenTall : PLATE.wide;
  const kept = Math.min(height, width / PLATE.narrowest);
  const middle = tall ? Math.max(kept / 2, Math.min(height - kept / 2, clear * LETTERS_AT)) : height / 2;
  return { x, y: (x * kept) / width, raised: ((height / 2 - middle) * 2 * x) / width, rows: tall ? 2 : 1 };
}

const smooth = (t: number) => t * t * (3 - 2 * t);
const clamp = (t: number) => Math.min(1, Math.max(0, t));

export interface Approach extends View {
  /** How many times larger than from the road everything is seen. */
  zoom: number;
  /** From 0 to 1, how used the eyes are to the light of the sun. */
  used: number;
  /** Metres that the vehicle ahead has gone further away, on its own way to the sun. */
  gone: number;
}

/** Metres that the eyes go up when they leave the road, and those that the vehicle ahead goes on. */
const TAKE_OFF = 4;
const DRIVES_AWAY = 52;
/** Part of the way in which the sun gets to fill the screen. The rest belongs to its surface. */
const FILLED = 0.8;

/** The end of the trip: straight to the sun, until it is larger than the screen. `t` goes from 0 to 1. */
export function approach(t: number, width: number, height: number, view: View): Approach {
  const corner = Math.hypot(width, height) / 2 / height;
  const way = smooth(clamp(t / FILLED));
  // Growing by a ratio is what something does when one gets closer to it at an even pace.
  const zoom = ((corner * 1.15) / SUN.wide) ** way;
  const low = view.horizon - SUN.up * height;
  const centre = low + (height / 2 - low) * way;
  return {
    focal: view.focal * zoom,
    horizon: centre + SUN.up * height * zoom,
    eyes: view.eyes + TAKE_OFF * smooth(clamp(t / 0.55)),
    crest: view.crest,
    zoom,
    used: smooth(clamp((t - 0.12) / 0.6)),
    gone: DRIVES_AWAY * smooth(clamp(t / 0.6)),
  };
}

/**
 * The start of the trip: from having the plate against the eyes to sitting at the wheel,
 * with the car `cruise` metres ahead. `t` goes from 0 to 1.
 */
export function departure(t: number, width: number, height: number, view: View, plate: Plate, cruise: number) {
  const against = (plate.x * 2 * view.focal) / width;
  // The eyes go up once the car is far enough to be seen whole.
  const risen = smooth(clamp((t - 0.12) / 0.88));
  // Meanwhile, whatever is not plate is left out of it.
  const cut = smooth(clamp(t / 0.4));
  return {
    focal: view.focal,
    horizon: height / 2 + (view.horizon - height / 2) * risen,
    eyes: CAR.plateAt + (view.eyes - CAR.plateAt) * risen,
    crest: view.crest,
    // Each metre looks shorter than the one before: growing by a ratio, the plate shrinks at an even pace.
    ahead: against * (cruise / against) ** smooth(t),
    /** Half the height of the plate, and how much lower than its middle is the one of the screen that it was. */
    plate: { half: ((plate.x * height) / width) * (1 - cut) + plate.y * cut, lowered: plate.raised * cut },
  };
}
