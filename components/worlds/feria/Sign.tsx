"use client";

import { useEffect, useRef, useState, type PointerEvent } from "react";
import { REDUCED_MOTION, useMedia } from "@/hooks/use-media";
import { BulbSign } from "@/lib/feria/bulbs";
import css from "./feria.module.css";

interface Props {
  words: string[];
  /** The world is on stage, so the current can come on. */
  powered: boolean;
  visible: boolean;
  on: string;
  off: string;
}

/** The theatre sign. A cord turns it off and on, and every bulb can be unscrewed. */
export default function Sign({ words, powered, visible, on, off }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const sign = useRef<BulbSign | null>(null);
  const [wanted, setWanted] = useState(true);
  const still = useMedia(REDUCED_MOTION);
  const stacked = useMedia("(max-width: 700px)");
  const lines = stacked ? words : [words.join(" ")];
  const text = lines.join("\n");

  useEffect(() => {
    const frame = box.current;
    const surface = canvas.current;
    if (!frame || !surface) return;
    const family = getComputedStyle(frame).fontFamily.split(",")[0];
    let made: BulbSign | null = null;
    const fit = () => made?.layout(frame.clientWidth, frame.clientHeight, Math.min(2, devicePixelRatio));
    const observer = new ResizeObserver(fit);
    let alive = true;
    document.fonts.load(`100px ${family}`).then(() => {
      if (!alive) return;
      made = sign.current = new BulbSign(surface, { lines: text.split("\n"), font: (px) => `${px}px ${family}`, still });
      observer.observe(frame);
      // The graphics process can drop a canvas; the drawing is made again when it comes back.
      surface.addEventListener("contextrestored", fit);
      made.show(frame.dataset.visible === "true");
      made.power(frame.dataset.luz === "true");
    });
    return () => {
      alive = false;
      observer.disconnect();
      surface.removeEventListener("contextrestored", fit);
      made?.dispose();
      sign.current = null;
    };
  }, [text, still]);

  const lit = powered && wanted;
  useEffect(() => sign.current?.power(lit), [lit]);
  useEffect(() => sign.current?.show(visible), [visible]);

  /** The sign is scaled by the scroll, so the pointer is brought to its own pixels. */
  const at = (event: PointerEvent) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const scale = (box.current?.clientWidth ?? rect.width) / rect.width;
    return [(event.clientX - rect.left) * scale, (event.clientY - rect.top) * scale] as const;
  };

  return (
    <div ref={box} className={css.letrero} data-luz={lit} data-visible={visible}>
      <canvas ref={canvas} aria-hidden="true" onPointerMove={(event) => sign.current?.warm(...at(event))} onClick={(event) => sign.current?.twist(...at(event as unknown as PointerEvent))} />
      <button type="button" className={css.cuerda} onClick={() => setWanted(!wanted)}>
        <span>{wanted ? off : on}</span>
      </button>
    </div>
  );
}
