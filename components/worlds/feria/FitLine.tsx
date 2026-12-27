"use client";

import { useLayoutEffect, useRef, useState, type CSSProperties } from "react";

/** A line of poster type set as wide as its column, like letterpress. The column must be a size container. */
export default function FitLine({ children, className }: { children: string; className?: string }) {
  const line = useRef<HTMLParagraphElement>(null);
  const [ems, setEms] = useState(children.length * 0.44);

  useLayoutEffect(() => {
    const el = line.current;
    const pen = document.createElement("canvas").getContext("2d");
    if (!el || !pen) return;
    const style = getComputedStyle(el);
    const measure = () => {
      pen.font = `${style.fontWeight} 100px ${style.fontFamily}`;
      const text = style.textTransform === "uppercase" ? children.toUpperCase() : children;
      setEms(pen.measureText(text).width / 100);
    };
    measure();
    document.fonts.load(`${style.fontWeight} 100px ${style.fontFamily.split(",")[0]}`).then(measure);
  }, [children]);

  return <p ref={line} className={className} style={{ "--ems": ems } as CSSProperties}>{children}</p>;
}
