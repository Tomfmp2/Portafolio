"use client";

import { useEffect } from "react";
import { worldOnStage } from "./use-current-world";
import { REDUCED_MOTION } from "./use-media";

/**
 * Whoever goes with the keyboard takes the page along: when the focus gets to something that is not on
 * stage, the page goes to where it is. `data-descanso` says how many screens after its world has opened
 * something is in sight; without it, it has been there from the start.
 */
export function useFocusTravel() {
  useEffect(() => {
    let frame = 0;
    const follow = ({ target }: FocusEvent) => {
      if (!(target instanceof HTMLElement) || !target.matches(":focus-visible")) return;
      const world = target.closest<HTMLElement>("section[data-mundo]");
      const anchor = world?.querySelector<HTMLElement>(".ancla");
      const stage = world?.querySelector(".escena");
      if (!world || !anchor || !stage) return;
      cancelAnimationFrame(frame);
      // The browser scrolls on its own to what gets the focus: this has the last word.
      frame = requestAnimationFrame(() => {
        const here = world.dataset.mundo === worldOnStage();
        if (here && (target.checkVisibility?.({ opacityProperty: true, visibilityProperty: true }) ?? true)) return;
        const rest = Number(target.closest<HTMLElement>("[data-descanso]")?.dataset.descanso ?? 0) * stage.clientHeight;
        // Where the worlds are one below the other, most of them show everything at once.
        const room = world.offsetHeight - stage.clientHeight - anchor.offsetTop;
        const top = anchor.getBoundingClientRect().top + scrollY + Math.min(rest, room);
        // Inside a world, the way there is worth seeing.
        scrollTo({ top, behavior: here && !matchMedia(REDUCED_MOTION).matches ? "smooth" : "instant" });
      });
    };
    document.addEventListener("focusin", follow);
    return () => {
      document.removeEventListener("focusin", follow);
      cancelAnimationFrame(frame);
    };
  }, []);
}
