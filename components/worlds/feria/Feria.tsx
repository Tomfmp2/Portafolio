"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { Antonio, Cormorant_Garamond, Great_Vibes } from "next/font/google";
import { REDUCED_MOTION, useMedia } from "@/hooks/use-media";
import { useLanguage } from "@/hooks/use-language";
import { useTravel } from "@/hooks/use-travel";
import { links } from "@/lib/content";
import FitLine from "./FitLine";
import Sign from "./Sign";
import Tickets from "./Tickets";
import css from "./feria.module.css";

// The three families of the real site, so its world speaks with its own voice.
const antonio = Antonio({ subsets: ["latin"], variable: "--font-antonio", preload: false });
const cormorant = Cormorant_Garamond({ subsets: ["latin"], weight: "600", style: "italic", variable: "--font-cormorant", preload: false });
const vibes = Great_Vibes({ subsets: ["latin"], weight: "400", variable: "--font-vibes", preload: false });

/** Screens of scroll at which the current reaches the sign and the curtain is open. */
const LIGHTS = 0.7;
const OPEN = 1.35;
const BULBS_AROUND_SCREEN = 84;

export default function Feria() {
  const { t } = useLanguage();
  const { feria } = t;
  const { poster } = feria;
  const still = useMedia(REDUCED_MOTION);
  const section = useRef<HTMLElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const [visible, setVisible] = useState(false);
  const [powered, setPowered] = useState(false);
  const [open, setOpen] = useState(false);
  const [paused, setPaused] = useState(false);

  useTravel(section, (screens, near) => {
    const flat = still || !CSS.supports("animation-timeline: view()");
    setVisible(near);
    setPowered(near && (flat ? screens > -0.6 : screens > LIGHTS));
    setOpen(near && (flat ? screens > -0.6 : screens > OPEN));
  });

  const playing = open && !paused && !still;
  useEffect(() => {
    const film = video.current;
    if (!film) return;
    if (playing) film.play().catch(() => setPaused(true));
    else film.pause();
  }, [playing]);

  return (
    <section ref={section} className={`mundo ${css.mundo} ${antonio.variable} ${cormorant.variable} ${vibes.variable}`} data-mundo="feria" aria-labelledby="feria-titulo">
      <span id="feria" className="ancla" />
      <div className={`escena ${css.escena}`}>
        <h2 id="feria-titulo" className="solo-lector">{feria.title}</h2>
        <div className={css.fondo} aria-hidden="true" />

        <figure className={css.pantalla}>
          <video ref={video} src="/feria/sitio.mp4" poster="/feria/sitio.jpg" preload="none" muted loop playsInline width={1280} height={800} aria-label={feria.video} />
          <svg aria-hidden="true">
            {[0, 1, 2].map((turn) => (
              <rect key={turn} pathLength={BULBS_AROUND_SCREEN} style={{ "--turno": turn } as CSSProperties} />
            ))}
          </svg>
          <button type="button" onClick={() => setPaused(!paused)} aria-label={playing ? feria.pause : feria.play}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d={playing ? "M6 4h4v16H6zM14 4h4v16h-4z" : "M7 4l13 8-13 8z"} /></svg>
          </button>
        </figure>

        <div className={`${css.telon} ${css.izquierda}`} aria-hidden="true" />
        <div className={`${css.telon} ${css.derecha}`} aria-hidden="true" />
        <div className={css.bambalina} aria-hidden="true" />

        <article className={css.cartel}>
          <FitLine className={css.grande}>{poster.host}</FitLine>
          <p className={css.presenta}>{poster.presents}</p>
          <FitLine className={css.grande}>{poster.first}</FitLine>
          <p>{poster.firstText}</p>
          <FitLine className={css.grande}>{poster.second}</FitLine>
          <p>{poster.secondText}</p>
          <p className={css.fecha}>{poster.when}</p>
          <a href={links.feria} target="_blank" rel="noreferrer">{poster.visit}</a>
        </article>

        <div className={css.boletas}>
          <Tickets label={feria.ticketsLabel} tear={feria.tear} tickets={feria.tickets} />
        </div>

        <Sign words={feria.sign} powered={powered} visible={visible} on={feria.lightsOn} off={feria.lightsOff} />
      </div>
    </section>
  );
}
