"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import dynamic from "next/dynamic";
import { useLanguage } from "@/hooks/use-language";
import { links } from "@/lib/content";
import { deckState, setDeckDark, subscribeDeck } from "@/lib/deck";
import { createRig, keyIndex, Terminal, type Action } from "@/lib/desk";
import { gsap } from "@/lib/gsap";
import { useDeckMove, useDeckOn, useScene } from "./Deck";
import InsideScreen from "./InsideScreen";
import type DeskScreen from "./three/DeskScreen";

// The 3D is the heaviest code on the page: it loads after the text, over a still of the same view.
const Desk = dynamic(() => import("./three/Desk"), { ssr: false });

const SOCIAL = [
  { short: "Gh", label: "GitHub", href: links.github },
  { short: "In", label: "LinkedIn", href: links.linkedin },
  { short: "Tg", label: "Telegram", href: links.telegram },
  { short: "@", label: "Email", href: `mailto:${links.email}` },
];

/** Seconds per character when the terminal types by itself, and the cursor's beat (ms). */
const TYPE = 0.05;
const BLINK = 530;
/** Seconds the camera takes into the monitor and back. */
const DIVE = 1.5;
const RETURN = 1.3;

/** WebGL 2 available, and a visitor who hasn't asked to save data. */
function canRender3D() {
  const { connection } = navigator as Navigator & { connection?: { saveData?: boolean } };
  if (connection?.saveData) return false;
  const context = document.createElement("canvas").getContext("webgl2");
  context?.getExtension("WEBGL_lose_context")?.loseContext();
  return context !== null;
}

const atDesk = () => deckState.index === 0 && deckState.step === 0;

/**
 * The opening scene: the name on the left and, on the right, a working desk. What the visitor types
 * goes down on its keyboard and into its terminal, the lamp and the orange button switch the lights,
 * and going forward takes the camera into the monitor, where the first project is running.
 */
export default function Hero() {
  const { t } = useLanguage();
  const h = t.hero;
  const root = useRef<HTMLElement>(null);
  const art = useRef<HTMLDivElement>(null);
  const deck = useDeckOn();
  const move = useDeckMove();
  const inside = useSyncExternalStore(subscribeDeck, () => deckState.index === 0 && deckState.step === 1, () => false);

  const rig = useMemo(createRig, []);
  const terminal = useMemo(() => new Terminal(h.terminal), [h.terminal]);
  const [screen, setScreen] = useState<DeskScreen | null>(null);
  const screenRef = useRef<DeskScreen | null>(null);
  const [live, setLive] = useState(false);
  const [night, setNight] = useState(false);
  const nightRef = useRef(false);
  /** The project's command was typed by the visitor, so the dive doesn't type it again. */
  const launched = useRef(false);

  const q = (selector: string) => root.current?.querySelector<HTMLElement>(selector) ?? null;
  const qa = (selector: string) => Array.from(root.current?.querySelectorAll<HTMLElement>(selector) ?? []);

  const repaint = useCallback(() => {
    screenRef.current?.draw();
    rig.repaint();
  }, [rig]);

  /* ---------- Loading the 3D ---------- */

  useEffect(() => {
    if (!deck || !canRender3D()) return;
    let on = true;
    const load = async () => {
      const { default: Screen } = await import("./three/DeskScreen");
      const next = new Screen(terminal);
      await next.loadFont();
      if (!on) return;
      next.draw();
      screenRef.current = next;
      setScreen(next);
    };
    // Safari has no requestIdleCallback.
    const idle = window.requestIdleCallback ? window.requestIdleCallback(load, { timeout: 1200 }) : window.setTimeout(load, 300);
    return () => {
      on = false;
      if (window.cancelIdleCallback) window.cancelIdleCallback(idle);
      else clearTimeout(idle);
      screenRef.current = null;
      setScreen(null);
      setLive(false);
    };
  }, [deck, terminal]);

  useEffect(() => {
    if (!screen) return;
    const blink = window.setInterval(() => {
      if (!atDesk() || document.hidden) return;
      screen.cursor = !screen.cursor;
      repaint();
    }, BLINK);
    return () => clearInterval(blink);
  }, [repaint, screen]);

  /* ---------- Lights ---------- */

  const showDark = useCallback((dark: boolean) => {
    root.current?.classList.toggle("is-dark", dark);
    if (deckState.index === 0) setDeckDark(dark);
  }, []);

  const toggleLight = useCallback(() => {
    const next = !nightRef.current;
    nightRef.current = next;
    setNight(next);
    showDark(next);
    gsap.to(rig, { night: next ? 1 : 0, duration: 0.7, ease: "power2.inOut", overwrite: "auto", onUpdate: () => rig.invalidate() });
  }, [rig, showDark]);

  /* ---------- Typing ---------- */

  const act = useCallback(
    (action: Action) => {
      if (action === "light") toggleLight();
      else if (action === "ocap") location.hash = "#ocap";
      else if (action === "contact") location.hash = "#contacto";
      else {
        launched.current = true;
        move(1);
      }
    },
    [move, toggleLight]
  );

  const type = useCallback(
    (key: string) => {
      const action = terminal.type(key);
      if (screenRef.current) screenRef.current.cursor = true;
      repaint();
      if (action) act(action);
    },
    [act, repaint, terminal]
  );

  useEffect(() => {
    if (!live) return;
    const onKey = (e: KeyboardEvent) => {
      if (!atDesk() || e.ctrlKey || e.metaKey || e.altKey || document.documentElement.classList.contains("menu-open")) return;
      // Space and the arrows move the deck; Enter and Space on a control belong to that control.
      if (e.key === " " || (e.key === "Enter" && (e.target as HTMLElement | null)?.closest?.("a, button"))) return;
      if (e.key.length > 1 && e.key !== "Enter" && e.key !== "Backspace") return;
      rig.press(keyIndex(e.key));
      type(e.key);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [live, rig, type]);

  useEffect(() => {
    if (!inside) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !document.documentElement.classList.contains("menu-open") && move(-1);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [inside, move]);

  /** The desk types `command` on its own, key by key. Returns when it ends. */
  const autotype = (tl: gsap.core.Timeline, command: string, at: number) => {
    tl.call(() => void (terminal.input = ""), [], at);
    [...command, "Enter"].forEach((key, i) =>
      tl.call(() => {
        rig.press(keyIndex(key));
        terminal.type(key);
        repaint();
      }, [], at + i * TYPE)
    );
    return at + (command.length + 1) * TYPE;
  };

  /* ---------- Transitions ---------- */

  const words = () => qa("[data-line], [data-hero-in]");

  /** The desk as the visitor finds it: out of the monitor, with the lights as they left them. */
  const reset = () => {
    gsap.killTweensOf(rig, "zoom,arrival");
    Object.assign(rig, { zoom: 0, arrival: 1 });
    if (screenRef.current) Object.assign(screenRef.current, { still: null, power: 1 });
    gsap.set(q("[data-inside]"), { autoAlpha: 0 });
    gsap.set(art.current, { autoAlpha: 1 });
    showDark(nightRef.current);
    repaint();
  };

  /** Hangs the project's still on the monitor, exactly where the page will show its video. */
  const hangStill = async () => {
    const [frame, stage, screen] = [q("[data-still]"), root.current, screenRef.current];
    if (!(frame instanceof HTMLVideoElement) || !stage || !screen) return;
    const { pageToGlass } = await import("./three/Desk");
    const image = new Image();
    image.src = frame.poster;
    await image.decode().catch(() => {});
    const page = stage.getBoundingClientRect();
    const r = frame.getBoundingClientRect();
    const box = pageToGlass(new DOMRect(r.x - page.x, r.y - page.y, r.width, r.height), page.width, page.height);
    if (image.naturalWidth) screen.still = { image, box, open: screen.still?.open ?? 0 };
  };

  const dive = (tl: gsap.core.Timeline) => {
    root.current?.closest(".scene")?.scrollTo(0, 0);
    void hangStill();
    const at = launched.current ? 0.05 : autotype(tl, h.terminal.commands.feria, 0) + 0.05;
    launched.current = false;
    const opening = { open: 0 };
    tl.to(rig, { zoom: 1, duration: DIVE, ease: "power3.inOut", onUpdate: () => rig.invalidate() }, at);
    tl.to(opening, {
      open: 1,
      duration: 0.6,
      ease: "power2.out",
      onUpdate: () => {
        if (screenRef.current?.still) screenRef.current.still.open = opening.open;
        repaint();
      },
    }, at + 0.35);
    tl.to(qa("[data-line]"), { yPercent: -105, duration: 0.5, ease: "power3.in", stagger: 0.03 }, at);
    tl.to(qa("[data-hero-in]"), { autoAlpha: 0, duration: 0.3, ease: "power2.in" }, at);
    tl.to(q("[data-hero-block]"), { scaleY: 0, transformOrigin: "50% 100%", duration: 0.5, ease: "power3.in" }, at);
    tl.call(() => showDark(true), [], at + 0.65);
    const landed = at + DIVE - 0.12;
    tl.fromTo(q("[data-inside]"), { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.25, ease: "none" }, landed);
    tl.set(art.current, { autoAlpha: 0 }, landed + 0.25);
    tl.fromTo(qa("[data-inside-line]"), { y: 28, opacity: 0 }, { y: 0, opacity: 1, duration: 0.6, ease: "power3.out", stagger: 0.07 }, landed + 0.05);
  };

  const surface = (tl: gsap.core.Timeline) => {
    tl.set(art.current, { autoAlpha: 1 }, 0);
    tl.to(q("[data-inside]"), { autoAlpha: 0, duration: 0.25, ease: "none" }, 0);
    tl.to(rig, { zoom: 0, duration: RETURN, ease: "power3.inOut", onUpdate: () => rig.invalidate() }, 0.05);
    tl.call(() => showDark(nightRef.current), [], 0.01);
    tl.call(() => {
      if (screenRef.current) screenRef.current.still = null;
      repaint();
    }, [], 0.75);
    tl.set(words(), { autoAlpha: 1 }, 0.7);
    tl.fromTo(qa("[data-line]"), { yPercent: 105 }, { yPercent: 0, duration: 0.8, ease: "expo.out", stagger: 0.06 }, 0.7);
    tl.fromTo(qa("[data-hero-in]"), { opacity: 0 }, { opacity: 1, duration: 0.5, ease: "power2.out", stagger: 0.05 }, 0.9);
    tl.to(q("[data-hero-block]"), { scaleY: 1, duration: 0.7, ease: "expo.out" }, 0.8);
  };

  useScene({
    steps: 2,
    stepHold: DIVE + 0.3,
    // The type is pulled up line by line while the camera comes round the desk and the tube warms up.
    enter(tl, at) {
      reset();
      terminal.reset();
      tl.set([...words(), art.current, q("[data-hero-block]")], { visibility: "visible" }, 0);
      tl.fromTo(q("[data-hero-block]"), { scaleY: 0 }, { scaleY: 1, transformOrigin: "50% 100%", duration: 0.9, ease: "expo.out" }, at);
      tl.fromTo(qa("[data-line]"), { yPercent: 105 }, { yPercent: 0, duration: 1, ease: "expo.out", stagger: 0.09 }, at + 0.1);
      tl.fromTo(qa("[data-hero-in]"), { opacity: 0, y: 16 }, { opacity: 1, y: 0, duration: 0.7, ease: "power3.out", stagger: 0.08 }, at + 0.55);
      tl.fromTo(art.current, { opacity: 0 }, { opacity: 1, duration: 0.6, ease: "power1.out" }, at + 0.1);
      tl.fromTo(rig, { arrival: 0 }, { arrival: 1, duration: 2, ease: "expo.out", onUpdate: () => rig.invalidate() }, at + 0.1);
      const tube = { power: 0 };
      tl.fromTo(tube, { power: 0 }, {
        power: 1,
        duration: 0.7,
        ease: "power2.inOut",
        onUpdate: () => {
          if (screenRef.current) screenRef.current.power = tube.power;
          repaint();
        },
      }, at + 0.5);
      // Lands on the finished state even if the visitor moves on or the 3D arrives late.
      autotype(tl, h.terminal.list, at + 1.5);
      tl.call(() => showDark(nightRef.current), [], at + 0.01);
    },
    leave(tl, at, dir) {
      if (deckState.step === 0) {
        tl.to(qa("[data-line]"), { yPercent: -105 * dir, duration: 0.5, ease: "power3.in", stagger: 0.04 }, at);
        tl.to(qa("[data-hero-in]"), { opacity: 0, y: -16, duration: 0.35, ease: "power2.in" }, at);
        tl.to(rig, { arrival: 0.55, duration: 0.8, ease: "power2.in", onUpdate: () => rig.invalidate() }, at);
        tl.to(art.current, { opacity: 0, duration: 0.45, ease: "power2.in" }, at + 0.3);
      }
      tl.to(q("[data-hero-block]"), { scaleY: 0, transformOrigin: "50% 100%", duration: 0.5, ease: "power3.in" }, at + 0.1);
    },
    step(tl, to) {
      if (to === 1) dive(tl);
      else surface(tl);
    },
  });

  return (
    <section ref={root} data-motion-owned className="hero scene-fill relative overflow-hidden" aria-labelledby="hero-name">
      <div className="hero-layout wrap">
        <h1 id="hero-name" className="hero-title">
          {h.name.map((part, i) => (
            <span key={part} className="hero-mask">
              <span data-line className="block">
                {i > 0 && <span className="sr-only"> </span>}
                {part}
              </span>
            </span>
          ))}
        </h1>
        <p data-hero-in className="hero-kicker">
          {h.role}
        </p>
        <p className="hero-tagline">
          {h.tagline.map((line, i) => (
            <span key={line} className="hero-mask">
              <span data-line className="block">
                {i > 0 && <span className="sr-only"> </span>}
                {line}
              </span>
            </span>
          ))}
        </p>
        <div data-hero-in className="hero-actions">
          <a href={links.cv} download className="hero-cta is-solid">
            {h.cv}
          </a>
          <a href="#proyectos" className="hero-cta">
            {h.work}
            <span aria-hidden="true"> →</span>
          </a>
        </div>
        <div className="hero-desk">
          <div ref={art} className="hero-art">
            {/* eslint-disable-next-line @next/next/no-img-element -- a fixed still with its own transparent encoding */}
            <img src="/3d/puesto.webp" width={1220} height={1000} alt={h.art} fetchPriority="high" className={live ? "is-replaced" : ""} />
          </div>
          <p data-hero-in className="hero-hint" hidden={!live}>
            <span className="hero-hint-keys">{h.hint}</span>
            <span className="hero-hint-touch">{h.hintTouch}</span>
            <button type="button" onClick={toggleLight}>
              {night ? h.lightOn : h.lightOff}
            </button>
            .
          </p>
        </div>
        <ul data-hero-in className="hero-social">
          {SOCIAL.map((s) => (
            <li key={s.label}>
              <a href={s.href} target={s.href.startsWith("http") ? "_blank" : undefined} rel="noopener noreferrer" aria-label={s.label}>
                {s.short}
              </a>
            </li>
          ))}
        </ul>
        <p data-hero-in className="hero-folio">
          {h.folio}
        </p>
      </div>
      {screen && (
        <div className={`hero-stage ${live ? "is-live" : ""}`}>
          <Desk rig={rig} screen={screen} art={art} onReady={() => setLive(true)} onKey={type} onLight={toggleLight} onScreen={() => atDesk() && move(1)} />
        </div>
      )}
      <span data-hero-block className="hero-block" aria-hidden="true" />
      {deck && <InsideScreen open={inside} onBack={() => move(-1)} />}
    </section>
  );
}
