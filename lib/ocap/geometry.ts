/**
 * The name OCAP drawn as a pneumatic post: four glass letters joined by thinner
 * pipes. The same pieces are laid out in a row and in a 2 × 2 block.
 */

export type Station = "o" | "c" | "a" | "p";

export type Stretch =
  | "in" | "o" | "oc" | "cUp" | "cDown" | "team"
  | "ca" | "bar" | "memory" | "documents"
  | "ap" | "p" | "reply";

export interface Layout {
  width: number;
  height: number;
  glass: number;
  letters: Record<Station, string>;
  /** Pipes that are painted between the letters. The first one comes from beyond the edge of the screen. */
  pipes: string[];
  /** The way a capsule goes through every piece. */
  ways: Record<Stretch, string>;
}

export const WIDE: Layout = {
  width: 1600,
  height: 500,
  glass: 66,
  letters: {
    o: "M215 72A152 178 0 1 1 214.900 72Z",
    c: "M723 131A152 178 0 1 0 723 369",
    a: "M856 428L982 96Q1000 52 1018 96L1144 428M899.300 314H1100.700",
    p: "M1300 428V72H1400A101 101 0 0 1 1400 274H1300",
  },
  pipes: [
    "M-1200 250H63",
    "M367 250H458",
    "M723 131C788 214 806 314 899.300 314",
    "M1100.700 314H1300",
    "M723 369C770 428 772 470 772 580",
    "M856 428V580",
    "M1144 428V580",
    "M1300 428V580",
  ],
  ways: {
    in: "M-90 250H63",
    o: "M63 250A152 178 0 0 1 367 250",
    oc: "M367 250H458",
    cUp: "M458 250A152 178 0 0 1 723 131",
    cDown: "M458 250A152 178 0 0 0 723 369",
    team: "M723 369C770 428 772 470 772 580",
    ca: "M723 131C788 214 806 314 899.300 314",
    bar: "M899.300 314H1000",
    memory: "M856 580V428L899.300 314H970",
    documents: "M1144 580V428L1100.700 314H1030",
    ap: "M1000 314H1300",
    p: "M1300 314V72H1400A101 101 0 0 1 1400 274H1300",
    reply: "M1300 274H1400A101 101 0 0 0 1400 72H1300V580",
  },
};

export const TALL: Layout = {
  width: 760,
  height: 860,
  glass: 68,
  letters: {
    o: "M205 60A138 158 0 1 1 204.900 60Z",
    c: "M653 112A138 158 0 1 0 653 324",
    a: "M80 800L189 500Q205 458 221 500L330 800M117.200 697.600H292.800",
    p: "M462 800V470H556A94 94 0 0 1 556 658H462",
  },
  pipes: [
    "M-500 218H67",
    "M343 218H412",
    "M653 112C742 190 738 400 640 400H130C30 400 10 520 10 590C10 680 60 697.600 117.200 697.600",
    "M292.800 697.600H462",
    "M653 324C716 372 738 430 738 520V920",
    "M80 800V920",
    "M330 800V920",
    "M462 800V920",
  ],
  ways: {
    in: "M-60 218H67",
    o: "M67 218A138 158 0 0 1 343 218",
    oc: "M343 218H412",
    cUp: "M412 218A138 158 0 0 1 653 112",
    cDown: "M412 218A138 158 0 0 0 653 324",
    team: "M653 324C716 372 738 430 738 520V920",
    ca: "M653 112C742 190 738 400 640 400H130C30 400 10 520 10 590C10 680 60 697.600 117.200 697.600",
    bar: "M117.200 697.600H205",
    memory: "M80 920V800L117.200 697.600H180",
    documents: "M330 920V800L292.800 697.600H230",
    ap: "M205 697.600H462",
    p: "M462 697.600V470H556A94 94 0 0 1 556 658H462",
    reply: "M462 658H556A94 94 0 0 0 556 470H462V920",
  },
};
