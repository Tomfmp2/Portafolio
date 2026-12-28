import type { Colour, GlyphBuffers, LetterLook } from "./renderer";
import type { Point, Scrap } from "./tear";

/** The letter as it was when it burst: its place in px, and the size of its em. */
export interface Remains extends Point {
  angle: number;
  em: number;
  air: number;
  puff: number;
  colour: Colour;
}

/** Everything that follows is measured in em and seconds, so that it looks the same on any screen. */
const FLIES = { least: 4, most: 13, towards: 4.5, turns: 13 };
const FALLS = 12;
const DRAG = 2.7;
/** Rubber shrinks as soon as nothing stretches it. */
const SHRUNK = 0.66;
const SHRINKS = 24;
const LASTS = 1.5;
const FADES = 0.4;

const between = (least: number, most: number) => least + (most - least) * Math.random();

/** The pieces of a balloon, from the moment in which it bursts until they are gone. */
export class Burst {
  private age = 0;
  private readonly shreds;

  constructor(readonly buffers: GlyphBuffers, scraps: Scrap[], private readonly letter: Remains, hole: Point) {
    const { em, angle } = letter;
    this.shreds = scraps.map((scrap) => {
      const [x, y, z] = scrap.middle;
      const place = {
        x: letter.x + (x * Math.cos(angle) + y * Math.sin(angle)) * em,
        y: letter.y + (x * Math.sin(angle) - y * Math.cos(angle)) * em,
        z: z * em,
      };
      const far = Math.hypot(place.x - hole.x, place.y - hole.y) || 1;
      const speed = between(FLIES.least, FLIES.most) * em;
      return {
        scrap,
        place,
        speed: {
          x: ((place.x - hole.x) / far) * speed + between(-1.5, 1.5) * em,
          y: ((place.y - hole.y) / far) * speed + between(-3, 1) * em,
          z: between(0.5, FLIES.towards) * em,
        },
        turn: { x: 0, y: 0, z: 0 },
        spin: { x: between(-1, 1) * FLIES.turns, y: between(-1, 1) * FLIES.turns, z: between(-0.6, 0.6) * FLIES.turns },
      };
    });
  }

  get over() {
    return this.age > LASTS;
  }

  advance(dt: number) {
    this.age += dt;
    const slower = Math.exp(-DRAG * dt);
    for (const { place, speed, turn, spin } of this.shreds) {
      speed.y += FALLS * this.letter.em * dt;
      for (const axis of ["x", "y", "z"] as const) {
        speed[axis] *= slower;
        place[axis] += speed[axis] * dt;
        turn[axis] += spin[axis] * dt;
      }
    }
  }

  get looks(): LetterLook[] {
    const { letter, age } = this;
    const loose = Math.exp(-SHRINKS * age);
    const size = (SHRUNK + (1 - SHRUNK) * loose) * Math.min(1, Math.max(0, (LASTS - age) / FADES));
    return this.shreds.map(({ scrap, place, turn }) => ({
      ...place,
      glyph: this.buffers,
      scrap,
      angle: letter.angle + turn.z,
      tilt: turn,
      stretch: { x: 1, y: 1 },
      em: letter.em * size,
      air: letter.air,
      puff: letter.puff * loose,
      poke: { x: 0, y: 0, depth: 0 },
      colour: letter.colour,
    }));
  }
}
