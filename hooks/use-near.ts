"use client";

import { useEffect, useState, type RefObject } from "react";

/** True from the moment an element is about to come on screen: the heavy parts of a world wait for it. */
export function useNear(target: RefObject<HTMLElement | null>, margin = "120%") {
  const [near, setNear] = useState(false);
  useEffect(() => {
    if (!target.current) return;
    const observer = new IntersectionObserver((entries) => {
      // A busy page gets several notices at once, and the first one may say that it was still far.
      if (!entries.some(({ isIntersecting }) => isIntersecting)) return;
      setNear(true);
      observer.disconnect();
    }, { rootMargin: `${margin} 0px` });
    observer.observe(target.current);
    return () => observer.disconnect();
  }, [target, margin]);
  return near;
}
