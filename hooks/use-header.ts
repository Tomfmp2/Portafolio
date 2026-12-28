"use client";

import { useEffect } from "react";
import type { WorldId } from "@/lib/worlds";

/** The header lives outside of the worlds: what it has to know of the one below is a class of the root. */
function useRootClass(name: string, on: boolean) {
  useEffect(() => {
    const { classList } = document.documentElement;
    classList.toggle(name, on);
    return () => classList.remove(name);
  }, [name, on]);
}

/** The world has gone dark, so the header turns white over it. */
export const useDarkWorld = (id: WorldId, dark: boolean) => useRootClass(`oscuro-${id}`, dark);

/** What is written in the world has got to the top of the screen, so the header leaves it alone. */
export const useTextOnTop = (onTop: boolean) => useRootClass("texto-arriba", onTop);
