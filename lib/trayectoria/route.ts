/** Width of the lane where the words are painted, in metres. */
export const LANE = 3.4;

/** A word painted on the road. */
export interface Mark {
  word: string;
  /** Where it starts and how long it is, in metres. */
  at: number;
  long: number;
  /** From 0, just painted, to 1; below zero, it has only been drawn on the road and is yet to be painted. */
  wear: number;
}

const SKETCHED = -1;

interface Stop {
  year: string;
  name: string;
  wear: number;
}

export const STOPS: Stop[] = [
  { year: "2025", name: "CAMPUSLANDS", wear: 1 },
  { year: "2026", name: "ESSA", wear: 0.45 },
  { year: "2026", name: "FERIA", wear: 0.2 },
  { year: "2027", name: "UTS", wear: SKETCHED },
];

/**
 * How the words of a stop are laid, taking as unit the distance from the driver to the
 * first one. As on real roads, the further a word is, the longer it has to be painted.
 */
const NAME = { from: 1, long: 0.95 };
const YEAR = { from: 2.1, long: 1.75 };
const APART = 15;
/** Part of the scroll between two stops in which the car hardly leaves each of them, and of the way that it creeps meanwhile. */
const REST = 0.15;
const CREEP = 0.05;
/** How far the driver sees, in metres. */
const SIGHT = 110;

/** Every word of the road, for a driver who sees the first one so many metres away when the car stops. */
export const marksFrom = (near: number): Mark[] =>
  STOPS.flatMap(({ year, name, wear }, i) => [
    { word: name, at: (i * APART + NAME.from) * near, long: NAME.long * near, wear },
    { word: year, at: (i * APART + YEAR.from) * near, long: YEAR.long * near, wear },
  ]);

/** Metres of road that a driver gets to see, from the start to past the last stop. */
export const lengthFor = (near: number) => (STOPS.length * APART + 8) * near + SIGHT;

/** Metres driven when the page has been scrolled so many screens; `at` are the screens of each stop. */
export function metresAt(screens: number, at: readonly number[], near: number) {
  const last = at.length - 1;
  if (screens <= at[0]) return (screens - at[0]) * 3 * near;
  if (screens >= at[last]) return (last * APART + (screens - at[last]) * 2.5) * near;
  const leg = at.findIndex((_, i) => screens < at[i + 1]);
  const t = (screens - at[leg]) / (at[leg + 1] - at[leg]);
  // It rests at both ends, but it is never quite still: the road always answers to the scroll.
  const moving = Math.min(1, Math.max(0, (t - REST) / (1 - 2 * REST)));
  const eased = moving * moving * moving * (moving * (moving * 6 - 15) + 10);
  return (leg + eased * (1 - CREEP) + t * CREEP) * APART * near;
}

/** How much the road bends in the middle of a stretch between two stops. */
const BEND = 0.0045;

/** Stretches driven, or none before the first stop and after the last one, where the road is straight. */
const legs = (metres: number, near: number) => Math.min(STOPS.length - 1, Math.max(0, metres / (APART * near)));

/** The road bends between one stop and the next, each time to a different side. */
export function bendAt(metres: number, near: number) {
  const wave = Math.sin(legs(metres, near) * Math.PI);
  return wave * Math.abs(wave) * BEND;
}

/** How much the car has turned, in radians, taking as zero where it looks at the last stop: that is where the sun rises. */
export function headingAt(metres: number, near: number) {
  const turned = (at: number) => {
    const whole = Math.floor(at);
    const part = (at - whole) / 2 - Math.sin((at - whole) * 2 * Math.PI) / (4 * Math.PI);
    return (whole % 2 ? 0.5 - part : part) * BEND * 2 * APART * near;
  };
  return turned(legs(metres, near)) - turned(STOPS.length - 1);
}
