import { ROW, paintDigits } from "../api/digits";
import { coverageOf } from "../measure-field";
import type { Order } from "./cloud";
import { LAMPS } from "./room";
import { LOCOMOTIVE, NUTCRACKER, TREE, WAGON, type Shape } from "./shapes";

/** What the shadows draw, and with which size on which stage. Lengths are half heights of the stage, from its middle; y grows downwards. */

/** Pixels of a drawing, whatever its shape: a narrow one has narrow letters, and needs more of them in each. */
const PIXELS = 164_000;
/** Balls of the cloud. */
export const BALLS = 1500;
/** Largest shadow of a ball, and the ones that fill what it leaves. */
const LARGEST = 0.074;
const SIZES = [1, 0.7, 0.48, 0.32, 0.2, 0.12];
/** How much each letter is over the one before: where two colours cross, a third one comes out. */
const OVERLAP = 0.05;

export interface Stage {
  aspect: number;
  /** Where the drawings end, and the text begins. */
  floor: number;
  family: string;
}

export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

export type Picture =
  | { act: "title" }
  | { act: "ride" }
  | { act: "raffle"; digits: readonly number[] }
  /** The first answer of the next world, exactly where that world is going to write it. */
  | { act: "answer"; digits: readonly number[]; box: Box };

type Pen = CanvasRenderingContext2D;

const TITLE = ["FERIA", "MÁGICA"];
const STRETCHES = ["ultra-condensed", "extra-condensed", "condensed", "semi-condensed", "normal", "semi-expanded", "expanded", "extra-expanded"];

/** Distance between two lamps. */
export const lampGap = (aspect: number) => Math.min(0.72, Math.max(0.24, aspect * 0.42));
/** How high the drawings may begin. */
const ceilingOf = (aspect: number) => (aspect < 0.8 ? -0.34 : -0.42);

/** The name in two rows from side to side. Each letter is the work of a lamp, and it is never the one of the letters next to it. */
function title(pen: Pen, lamp: number, { aspect, floor, family }: Stage) {
  const top = ceilingOf(aspect), gap = 0.07;
  const height = (floor - top - gap) / TITLE.length, width = aspect * 2 * 0.93;
  let turn = 0;
  TITLE.forEach((row, line) => {
    const letters = [...row];
    const each = width / (letters.length - OVERLAP * (letters.length - 1));
    // The widest letters that are not wider than their place: the rest is stretched.
    pen.font = `900 100px ${family}`;
    const sizes = STRETCHES.map((stretch) => {
      pen.font = `900 ${stretch} 100px ${family}`;
      return { stretch, shape: pen.measureText("A").width / pen.measureText("H").actualBoundingBoxAscent };
    });
    const { stretch } = sizes.reduce((a, b) => (Math.abs(b.shape - each / height) < Math.abs(a.shape - each / height) ? b : a));
    pen.font = `900 ${stretch} 100px ${family}`;
    const capital = pen.measureText("H").actualBoundingBoxAscent;
    const marks = letters.map((letter) => {
      const { actualBoundingBoxLeft: left, actualBoundingBoxRight: right } = pen.measureText(letter);
      return { letter, left, wide: left + right };
    });
    const scale = width / (marks.reduce((sum, { wide }) => sum + wide, 0) - capital * OVERLAP * (letters.length - 1));
    let x = -width / 2;
    for (const { letter, left, wide } of marks) {
      if (turn++ % LAMPS === lamp) {
        pen.save();
        pen.translate(x + left * scale, top + height + line * (height + gap));
        pen.scale(scale, height / capital);
        pen.fillText(letter, 0, 0);
        pen.restore();
      }
      x += (wide - capital * OVERLAP) * scale;
    }
  });
}

/** Puts a toy with its middle at `x` and its feet at `base`. */
function put(pen: Pen, { outline, wide }: Shape, x: number, base: number, height: number) {
  pen.save();
  pen.translate(x, base);
  pen.scale(height / 1000, height / 1000);
  pen.translate(-wide / 2, -1000);
  pen.fill(new Path2D(outline), "evenodd");
  pen.restore();
}

/** Where the train is: it goes to the right. */
export function trainOf({ aspect, floor }: Stage) {
  const room = aspect * 2 * 0.94;
  const top = ceilingOf(aspect);
  const base = floor - 0.02;
  if (aspect < 0.8) {
    // There is no room for the wagons: the locomotive goes between what they carry, as under a tree at home.
    const wide = ({ wide }: Shape, height: number) => (wide * height) / 1000;
    const height = Math.min(base - top, room / 1.75);
    const tree = wide(TREE, height), soldier = wide(NUTCRACKER, height);
    const engine = Math.min(((room - tree - soldier) * 1.16 * 1000) / LOCOMOTIVE.wide, height * 0.6);
    return { base, engine: { x: (tree - soldier) / 2, height: engine }, loads: [{ shape: NUTCRACKER, x: (room - soldier) / 2, height }, { shape: TREE, x: (tree - room) / 2, height }], wagon: 0 };
  }
  const engine = Math.min((room * 0.4) / (LOCOMOTIVE.wide / 1000), (base - top) * 0.78);
  const long = (engine * LOCOMOTIVE.wide) / 1000;
  const wagon = (room - long) / 2;
  const deck = (wagon * 1.02 * 1000) / WAGON.wide;
  const load = Math.min(base - deck * 0.74 - top, wagon * 1.75);
  const right = room / 2;
  return {
    base,
    engine: { x: right - long / 2, height: engine },
    wagon: wagon * 1.02,
    loads: [{ shape: NUTCRACKER, x: right - long - wagon * 0.5, height: load, deck }, { shape: TREE, x: right - long - wagon * 1.5, height: load, deck }],
  };
}

/** Where the smoke comes out. */
export function chimneyOf(stage: Stage) {
  const { base, engine } = trainOf(stage);
  return { x: engine.x + ((1216 - LOCOMOTIVE.wide / 2) * engine.height) / 1000, y: base - engine.height * 0.9, size: engine.height * 0.055 };
}

function ride(pen: Pen, lamp: number, stage: Stage) {
  const { base, engine, loads } = trainOf(stage);
  if (lamp === 0) return put(pen, LOCOMOTIVE, engine.x, base, engine.height);
  const load = loads[lamp - 1];
  const deck = "deck" in load ? load.deck : 0;
  if (deck) put(pen, WAGON, load.x, base, deck);
  put(pen, load.shape, load.x, base - deck * 0.74, load.height);
}

/** Three digits, each one from a lamp or all of them from the same. */
function digits(pen: Pen, values: readonly number[], { left, top, width, height }: Box, fill: number, family: string) {
  const column = width / values.length;
  values.forEach((value, i) => {
    if (value < 0) return;
    // With room around them, as all ten are painted and only one is let through.
    const cell = { width: column, height: height * 1.4 };
    pen.save();
    pen.beginPath();
    pen.rect(left + column * i, top - height * 0.1, column, height * 1.2);
    pen.clip();
    pen.translate(left + column * i - (value % ROW) * column, top - height * 0.2 - Math.floor(value / ROW) * cell.height);
    paintDigits(pen, family, cell, { width: column * fill, height });
    pen.restore();
  });
}

/** The box of the three digits of the raffle. */
function ticketOf({ aspect, floor }: Stage): Box {
  const top = ceilingOf(aspect) - (aspect < 0.8 ? 0 : 0.06);
  return { left: -aspect * 0.94, top, width: aspect * 1.88, height: floor - top };
}

/** Paints what each lamp has to draw. */
export function orderOf(picture: Picture, stage: Stage, seed = 7): Order {
  const { aspect } = stage;
  const detail = Math.round(Math.sqrt(PIXELS / aspect) / 2);
  const width = Math.round(aspect * 2 * detail), height = 2 * detail;
  const sheet = document.createElement("canvas");
  Object.assign(sheet, { width, height });
  const pen = sheet.getContext("2d", { willReadFrequently: true })!;
  const alone = picture.act === "answer";
  const drawings = Array.from({ length: alone ? 1 : LAMPS }, (_, lamp) => {
    pen.setTransform(1, 0, 0, 1, 0, 0);
    pen.clearRect(0, 0, width, height);
    pen.setTransform(detail, 0, 0, detail, width / 2, height / 2);
    if (picture.act === "title") title(pen, lamp, stage);
    else if (picture.act === "ride") ride(pen, lamp, stage);
    else if (picture.act === "answer") digits(pen, picture.digits, picture.box, 0.93, stage.family);
    // The lamp on the left throws its shadows to the right.
    else digits(pen, picture.digits.map((digit, i) => (LAMPS - 1 - i === lamp ? digit : -1)), ticketOf(stage), 0.86, stage.family);
    return coverageOf(pen).alpha;
  });
  const lamps = lampGap(aspect) * detail;
  // What a single lamp draws can be drawn from anywhere: the balls hang so high that they are out of sight.
  const gaps = alone ? { from: lamps * 1.8, to: lamps * 3.2 } : { from: lamps * 0.35, to: lamps * 2 };
  const largest = LARGEST * Math.min(1, Math.max(0.45, aspect / 1.5)) * detail;
  return { drawings, width, height, gaps: { from: Math.round(gaps.from), to: Math.round(gaps.to) }, sizes: SIZES.map((size) => size * largest), count: BALLS, seed };
}
