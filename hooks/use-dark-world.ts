"use client";

import { useEffect } from "react";
import type { WorldId } from "@/lib/worlds";

/** The header lives outside of the worlds: this tells it that the one below has gone dark. */
export function useDarkWorld(id: WorldId, dark: boolean) {
  useEffect(() => {
    const { classList } = document.documentElement;
    classList.toggle(`oscuro-${id}`, dark);
    return () => classList.remove(`oscuro-${id}`);
  }, [id, dark]);
}
