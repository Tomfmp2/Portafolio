"use client";

import { useRef } from "react";
import { useCurrentWorld } from "@/hooks/use-current-world";
import { useLanguage } from "@/hooks/use-language";
import { WORLDS } from "@/lib/worlds";
import Rail from "./Rail";
import Shape from "./Shape";
import css from "./header.module.css";

export default function Header() {
  const { t, toggleLang, lang } = useLanguage();
  const { shell } = t;
  const current = useCurrentWorld();
  const index = useRef<HTMLDialogElement>(null);
  const close = () => index.current?.close();

  return (
    <header className={css.cabecera} data-mundo={current}>
      <a href="#aire" className={css.marca} aria-label={shell.home}>Tomás Medina</a>
      <button type="button" className={css.abrir} onClick={() => index.current?.showModal()}>
        <Shape world={current} />
        {shell.index}
      </button>
      <button type="button" className={css.idioma} onClick={toggleLang} aria-label={shell.languageLabel} lang={lang === "es" ? "en" : "es"}>
        {shell.language}
      </button>
      <Rail current={current} />

      <dialog ref={index} className={css.indice} aria-label={shell.index}>
        <ul>
          {WORLDS.map((id) => (
            <li key={id} data-mundo={id}>
              <a href={`#${id}`} onClick={close}>
                <Shape world={id} />
                <span>{shell.worlds[id]}</span>
              </a>
            </li>
          ))}
        </ul>
        <button type="button" onClick={close}>{shell.close}</button>
      </dialog>
    </header>
  );
}
