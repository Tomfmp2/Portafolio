"use client";

import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { Great_Vibes } from "next/font/google";
import { useContextRestarts } from "@/hooks/use-context-restarts";
import { useDarkWorld } from "@/hooks/use-dark-world";
import { useLanguage } from "@/hooks/use-language";
import { REDUCED_MOTION, useMedia } from "@/hooks/use-media";
import { useNear } from "@/hooks/use-near";
import { useTravel } from "@/hooks/use-travel";
import { links } from "@/lib/content";
import { paceOf } from "@/lib/pace";
import { Glass, type Frame } from "@/lib/feria/glass";
import { Slider, Snow, type Point } from "@/lib/feria/shake";
import { loadBitmap } from "@/lib/gl";
import css from "./feria.module.css";

// The lettering of the real site.
const vibes = Great_Vibes({ subsets: ["latin"], weight: "400", variable: "--font-vibes", preload: false });

/** The site as it is at two sizes, and where its snow globe is. The poster in feria.module.css copies the same measures. */
const SITE = {
  wide: { src: "/feria/sitio.webp", width: 1270, height: 794, globe: { x: 635, y: 590 } },
  tall: { src: "/feria/sitio-alto.webp", width: 390, height: 844, globe: { x: 195, y: 500 } },
};
const LIGHT = "/feria/luz.webp";
const PAPER = [1, 0.725, 0.796] as const;
const MAX_PIXELS = 3_000_000;

/** Screens of scroll that the poster takes to arrive, and those in which the glass opens. */
const ARRIVAL = 0.75;
const OPENING = { from: 0.5, to: 1.3 };
/** Seconds that the dome waits where it was left before it goes back over the globe. */
const PATIENCE = 2.4;
/** Speed that an arrow key gives to the dome, in radii per second. */
const KEY_PUSH = 2.6;
const KEYS: Record<string, readonly [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

const clamp = (x: number) => Math.min(1, Math.max(0, x));
const ease = (x: number) => x * x * (3 - 2 * x);

export default function Feria() {
  const { t: { feria } } = useLanguage();
  const still = useMedia(REDUCED_MOTION);
  const section = useRef<HTMLElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const grip = useRef<HTMLButtonElement>(null);
  const sheet = useRef<HTMLPictureElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const text = useRef<HTMLParagraphElement>(null);
  const near = useNear(section, "60%");
  const restarts = useContextRestarts(canvas);

  const [flat, setFlat] = useState(false);
  const [open, setOpen] = useState(false);
  useDarkWorld("feria", open);

  /** What the drawing loop reads: it lives outside React because it changes on every frame. */
  const scene = useRef({ slider: new Slider(), hand: null as Point | null, touched: 0, opening: 0, arrived: false, visible: false, radius: 1 });

  useTravel(section, (screens, visible) => {
    const timeline = !still && CSS.supports("animation-timeline: view()");
    const travelled = screens - (timeline ? ARRIVAL : 0);
    const opening = clamp((travelled - OPENING.from) / (OPENING.to - OPENING.from));
    Object.assign(scene.current, { opening, visible: visible && screens > -0.02, arrived: visible && travelled > -0.04 && opening === 0 });
    setOpen(opening === 1);
  });

  useEffect(() => {
    const box = stage.current;
    const el = canvas.current;
    if (!near || !box) return;
    const { current: state } = scene;
    const { slider } = state;
    const snow = new Snow();
    let glass: Glass | null = null;
    let shown: string | null = null;
    let home: Point = { x: 0, y: 0 };
    let greeted = false;
    let gripped = "";
    let frame = 0;
    let last = 0;
    let cancelled = false;

    const place = () => {
      const { clientWidth: width, clientHeight: height } = box;
      const site = width < height ? SITE.tall : SITE.wide;
      const scale = Math.max(width / site.width, height / site.height);
      const photo: Frame = {
        left: (width - site.width * scale) / 2,
        top: site === SITE.tall ? 0 : (height - site.height * scale) / 2,
        width: site.width * scale,
        height: site.height * scale,
      };
      const radius = Math.min(width * 0.36, height * 0.3);
      state.radius = radius;
      // Over the globe of the site, or as close as the text below leaves on a narrow screen.
      const floor = site === SITE.tall && text.current ? text.current.offsetTop - radius * 0.12 : height * 0.965;
      home = { x: photo.left + site.globe.x * scale, y: Math.min(photo.top + site.globe.y * scale, floor - radius) };
      Object.assign(slider, home, { vx: 0, vy: 0 });
      box.style.setProperty("--radio", `${radius}px`);
      glass?.resize(width, height, Math.min(devicePixelRatio, 2, Math.sqrt(MAX_PIXELS / (width * height))), photo);
      if (!glass || shown === site.src) return;
      shown = site.src;
      Promise.all([loadBitmap(site.src), loadBitmap(LIGHT)])
        .then(([picture, light]) => !cancelled && shown === site.src && glass?.load(picture, light))
        // Without its pictures there is no glass to look through, and the flat version needs only one.
        .catch(() => !cancelled && setFlat(true));
    };

    const tick = (now: number) => {
      frame = requestAnimationFrame(tick);
      const dt = Math.min(0.033, (now - last) / 1000);
      last = now;
      if (!state.visible || (glass && !glass.ready)) return;
      const { clientWidth: width, clientHeight: height } = box;
      const { radius, hand } = state;
      // It shows by itself that it can be moved, once.
      if (state.arrived && !greeted && !still) {
        greeted = true;
        if (!state.touched) slider.vx = Math.min(width * 0.45, radius * 2.8);
        state.touched ||= now;
      }
      const { vx, vy } = slider;
      const back = now - state.touched > PATIENCE * 1000;
      const inset = radius * 0.55;
      if (still && hand) Object.assign(slider, hand);
      else slider.step(dt, hand ?? (back ? home : null), !!hand, { left: inset, top: inset, right: width - inset, bottom: height - inset });
      if (!still) snow.step(dt, (slider.vx - vx) / radius, (slider.vy - vy) / radius);

      const k = still ? Number(state.opening > 0.5) : state.opening;
      const wide = ease(k);
      const whole = Math.hypot(width, height) * 0.53;
      const x = slider.x + (width / 2 - slider.x) * wide;
      const y = slider.y + (height / 2 - slider.y) * wide;
      const size = radius * (whole / radius) ** wide;
      const spot = `${x.toFixed(1)}px,${y.toFixed(1)}px`;
      if (spot !== gripped && grip.current) {
        gripped = spot;
        grip.current.style.transform = `translate(${spot})`;
      }
      if (sheet.current) sheet.current.style.clipPath = `circle(${size}px at ${x}px ${y}px)`;
      glass?.draw({ x, y, radius: size, height: 1 - ease(clamp((k - 0.1) / 0.8)) }, still ? null : snow.flakes);
    };

    if (el) {
      glass = Glass.create(el, PAPER);
      if (!glass) setFlat(true);
    }
    const watcher = new ResizeObserver(place);
    watcher.observe(box);
    frame = requestAnimationFrame(tick);
    return () => {
      cancelled = true;
      watcher.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [near, still, flat, restarts]);

  // The recording goes on from the same picture that the glass was showing.
  useEffect(() => {
    const film = video.current;
    if (!film || !open || still) return;
    film.play().catch(() => undefined);
    return () => {
      film.pause();
      film.currentTime = 0;
    };
  }, [open, still]);

  const hold = (event: PointerEvent) => {
    const box = stage.current?.getBoundingClientRect();
    if (!box) return;
    scene.current.hand = { x: event.clientX - box.left, y: event.clientY - box.top };
    scene.current.touched = performance.now();
  };
  const release = () => {
    scene.current.hand = null;
    scene.current.touched = performance.now();
  };
  const push = (event: KeyboardEvent) => {
    const way = KEYS[event.key];
    if (!way) return;
    event.preventDefault();
    const { slider, radius } = scene.current;
    slider.vx += way[0] * radius * KEY_PUSH;
    slider.vy += way[1] * radius * KEY_PUSH;
    scene.current.touched = performance.now();
  };

  return (
    <section ref={section} className={`mundo ${css.mundo} ${vibes.variable}`} style={paceOf("feria")} data-mundo="feria" aria-labelledby="feria-titulo">
      <span id="feria" className="ancla" />
      <div ref={stage} className={`escena ${css.escena}`} data-abierta={open || undefined}>
        <div className={css.cartel}>
          <h2 id="feria-titulo" className={css.titulo}>
            <span className="solo-lector">{feria.title}</span>
            <span className={css.feria} aria-hidden="true">Feria</span>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 1c.8 6.200 4.800 10.200 11 11-6.200.8-10.200 4.800-11 11-.8-6.200-4.800-10.200-11-11 6.200-.8 10.200-4.800 11-11Z" /></svg>
            <span className={css.magica} aria-hidden="true">Mágica</span>
          </h2>
          <p ref={text} className={css.frase}>{feria.intro}</p>

          {flat ? <picture ref={sheet} className={css.plana}><source media="(max-aspect-ratio: 1/1)" srcSet={SITE.tall.src} /><img src={SITE.wide.src} alt="" /></picture> : <canvas ref={canvas} aria-hidden="true" />}
          <button
            ref={grip}
            type="button"
            className={css.domo}
            aria-label={feria.move}
            tabIndex={open ? -1 : undefined}
            onPointerDown={(event) => { event.currentTarget.setPointerCapture(event.pointerId); hold(event); }}
            onPointerMove={(event) => scene.current.hand && hold(event)}
            onPointerUp={release}
            onPointerCancel={release}
            onKeyDown={push}
          />
          <video ref={video} muted loop playsInline preload={near ? "auto" : "none"} aria-label={feria.video}>
            <source media="(max-aspect-ratio: 1/1)" src="/feria/sitio-alto.webm" type="video/webm" />
            <source media="(max-aspect-ratio: 1/1)" src="/feria/sitio-alto.mp4" type="video/mp4" />
            <source src="/feria/sitio.webm" type="video/webm" />
            <source src="/feria/sitio.mp4" type="video/mp4" />
          </video>
          <a className={css.visita} href={links.feria} target="_blank" rel="noreferrer">{feria.visit}</a>
        </div>
      </div>
    </section>
  );
}
