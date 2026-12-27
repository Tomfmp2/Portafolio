"use client";

import { useEffect, useRef, useState } from "react";
import { useLanguage } from "@/hooks/use-language";
import { SHAPES, WORLDS, type WorldId } from "@/lib/worlds";
import css from "./header.module.css";

/** The world whose stage is under the middle of the screen. */
function useCurrentWorld() {
  const [current, setCurrent] = useState<WorldId>("aire");
  useEffect(() => {
    let frame = 0;
    const read = () => {
      frame = 0;
      // Stages overlap while one covers the other: the last one that has arrived wins.
      const arrived = WORLDS.filter((id) => {
        const anchor = document.getElementById(id);
        return anchor && anchor.getBoundingClientRect().top <= innerHeight * 0.3;
      });
      setCurrent(arrived.at(-1) ?? "aire");
    };
    const ask = () => { frame ||= requestAnimationFrame(read); };
    read();
    addEventListener("scroll", ask, { passive: true });
    addEventListener("resize", ask);
    return () => {
      cancelAnimationFrame(frame);
      removeEventListener("scroll", ask);
      removeEventListener("resize", ask);
    };
  }, []);
  return current;
}

export default function Header() {
  const { t, toggleLang, lang } = useLanguage();
  const { shell } = t;
  const current = useCurrentWorld();
  const index = useRef<HTMLDialogElement>(null);

  const shape = (id: WorldId) => (
    <svg viewBox="0 0 48 48" aria-hidden="true"><path fillRule="evenodd" d={SHAPES[id]} /></svg>
  );

  return (
    <header className={css.cabecera} data-mundo={current}>
      <a href="#aire" className={css.marca} aria-label={shell.home}>Tomás Medina</a>

      <nav className={css.formas} aria-label={shell.nav}>
        <ul>
          {WORLDS.map((id) => (
            <li key={id}>
              <a href={`#${id}`} aria-current={id === current ? "true" : undefined}>
                {shape(id)}
                <span>{shell.worlds[id]}</span>
              </a>
            </li>
          ))}
        </ul>
      </nav>

      <button type="button" className={css.abrir} onClick={() => index.current?.showModal()}>
        {shape(current)}
        {shell.index}
      </button>
      <button type="button" className={css.idioma} onClick={toggleLang} aria-label={shell.languageLabel} lang={lang === "es" ? "en" : "es"}>
        {shell.language}
      </button>

      <dialog ref={index} className={css.indice} aria-label={shell.index} onClick={(event) => { if (event.target instanceof Element && event.target.closest("a")) index.current?.close(); }}>
        <ul>
          {WORLDS.map((id) => (
            <li key={id} data-mundo={id}>
              <a href={`#${id}`}>
                {shape(id)}
                <span>{shell.worlds[id]}</span>
              </a>
            </li>
          ))}
        </ul>
        <button type="button" onClick={() => index.current?.close()}>{shell.close}</button>
      </dialog>
    </header>
  );
}
