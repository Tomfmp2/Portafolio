"use client";

import { useEffect, useRef, useState } from "react";
import { useLanguage } from "@/hooks/use-language";
import { links } from "@/lib/content";

/**
 * What the visitor finds inside the monitor: the Feria's website running. The camera ends on a still
 * of this very layout (Hero.hangStill), then this takes over as real page content.
 */
export default function InsideScreen({ open, onBack }: { open: boolean; onBack: () => void }) {
  const { t } = useLanguage();
  const c = t.hero.inside;
  const project = t.work.feria;
  const video = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    const el = video.current;
    if (!el) return;
    if (!open) return el.pause();
    el.currentTime = 0;
    // Refused only when the browser saves power: the still and the play button remain.
    el.play().catch(() => {});
  }, [open]);

  return (
    <div data-inside className="inside" inert={!open}>
      <div className="inside-layout wrap">
        <div className="inside-copy">
          <h2 data-inside-line className="title">
            {project.name}
          </h2>
          <p data-inside-line className="inside-text">
            {project.summary}
          </p>
          <div data-inside-line className="inside-actions">
            <a href={links.feria} target="_blank" rel="noopener noreferrer" className="inside-visit">
              {c.visit}
            </a>
            <a
              href="#feria"
              onClick={(e) => {
                e.preventDefault();
                location.hash = "#feria";
              }}
            >
              {c.case}
            </a>
            <button type="button" onClick={onBack}>
              {c.back}
            </button>
          </div>
        </div>
        <figure className="inside-frame">
          <video
            ref={video}
            data-still
            width={1280}
            height={800}
            poster="/3d/feria.jpg"
            muted
            loop
            playsInline
            preload="none"
            src="/3d/feria.mp4"
            aria-label={c.video}
            onPlay={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
            // A failed decode leaves a blank box: loading again brings the still back.
            onError={() => {
              setPlaying(false);
              video.current?.load();
            }}
          />
          <button type="button" data-inside-line className="inside-toggle" onClick={() => (playing ? video.current?.pause() : void video.current?.play())}>
            {playing ? c.pause : c.play}
          </button>
        </figure>
      </div>
    </div>
  );
}
