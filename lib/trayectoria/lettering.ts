import { coverageOf, measureField } from "@/lib/measure-field";
import { WORD } from "./glsl/ground";

function sheet(width: number, height: number) {
  const canvas = document.createElement("canvas");
  Object.assign(canvas, { width, height });
  return canvas.getContext("2d", { willReadFrequently: true })!;
}

/** A word as it is painted on the road: as wide as the lane, whatever its length. What comes back is its distance field. */
export function paintWord(word: string, family: string) {
  const pen = sheet(WORD.width, WORD.height);
  pen.font = `800 200px ${family}`;
  const tall = WORD.capital / pen.measureText("H").actualBoundingBoxAscent;
  const { actualBoundingBoxLeft: left, actualBoundingBoxRight: right } = pen.measureText(word);
  const wide = (WORD.width - WORD.margin * 2) / (left + right);
  pen.setTransform(wide, 0, 0, tall, WORD.margin + left * wide, (WORD.height + WORD.capital) / 2);
  pen.fillText(word, 0, 0);
  return measureField({ ...coverageOf(pen), smooth: WORD.smooth });
}

/** What is stamped on the plate of the car: the letters that the visitor wrote and the line under them. */
export interface Sign {
  letters: string;
  line: string;
  rows: 1 | 2;
  /** Width for each unit of height. */
  ratio: number;
  family: string;
}

/** The plate of the last world, as it is seen from some metres away. */
export function paintSign({ letters, line, rows, ratio, family }: Sign) {
  const width = 384;
  const height = Math.round(width / ratio);
  const pen = sheet(width, height);
  pen.fillStyle = "#f7b200";
  pen.fillRect(0, 0, width, height);
  pen.strokeStyle = pen.fillStyle = "#1c1b19";
  pen.lineWidth = 4;
  pen.beginPath();
  pen.roundRect(6, 6, width - 12, height - 12, 16);
  pen.stroke();
  const put = (text: string, weight: number, size: number, wide: number, y: number) => {
    pen.save();
    pen.font = `${weight} ${size}px ${family}`;
    pen.translate(width / 2, y);
    pen.scale(wide / pen.measureText(text).width, 1);
    pen.textAlign = "center";
    pen.fillText(text, 0, 0);
    pen.restore();
  };
  const lettered = rows === 1 ? [letters.replace(/^(.{3})(?=.)/, "$1 ")] : [letters.slice(0, 3), letters.slice(3)].filter(Boolean);
  const block = height * (rows === 1 ? 0.56 : 0.72);
  // Capitals take up seven tenths of the size of the letter.
  const size = block / rows / 0.7 * (rows === 1 ? 1 : 0.88);
  lettered.forEach((row, i) => put(row, 700, size, width * (rows === 1 ? 0.89 : 0.7), height * (rows === 1 ? 0.12 : 0.07) + (block / rows) * (i + 1) - (rows === 1 ? 0 : height * 0.02)));
  if (line) put(line, 600, height * (rows === 1 ? 0.15 : 0.12), width * (rows === 1 ? 0.36 : 0.66), height * 0.91);
  return pen.canvas;
}
