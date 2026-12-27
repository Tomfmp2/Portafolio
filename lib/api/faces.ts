import type { Answer } from "@/lib/flight/client";
import type { Face } from "./reel";

/** Each answer has a colour of its own, and the ink is always the same. */
const PAPERS: Record<number, string> = { 200: "#1fd17a", 201: "#58a6ff", 409: "#ff4a68", 422: "#ab8bff", 429: "#ffd21f" };
const NO_ANSWER = "#c9c9c4";

export const paperOf = (status: number) => PAPERS[status] ?? NO_ANSWER;

const digitsOf = (status: number) => Array.from(String(status).padStart(3, "0"), Number);

/** The three faces of an answer. A race has two answers at once: the buyer who got the seat over the one who did not. */
export function facesOf({ status, margin }: Pick<Answer, "status" | "margin">): Face[] {
  if (margin === undefined) return digitsOf(status).map((digit) => ({ digit, paper: paperOf(status) }));
  const lost = digitsOf(409);
  return digitsOf(201).map((digit, i) => ({ digit, paper: paperOf(201), below: { digit: lost[i], paper: paperOf(409) } }));
}

/** Before the first answer the drums are blank. */
export const BLANK: Face = { digit: null, paper: paperOf(200) };

/** The same yellow as the plate of the next world. */
const PLATE = "#f7b200";

/** The last three places of a plate. Where it has a letter there is nothing: the drums only know about digits. */
export const plateFaces = (plate: string): Face[] => Array.from(plate.slice(3).padEnd(3), (mark) => ({ digit: /\d/.test(mark) ? Number(mark) : null, paper: PLATE }));
