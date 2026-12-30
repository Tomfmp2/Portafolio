"use client";

import { Suspense, lazy } from "react";
import { useFocusTravel } from "@/hooks/use-focus-travel";
import { useLanguage } from "@/hooks/use-language";
import { useOpening } from "@/hooks/use-opening";
import Hand from "@/components/shell/Hand";
import Header from "@/components/shell/Header";
import Air from "@/components/worlds/air/Air";
// The code of the other worlds comes later, but their styles do not: everything has its place from the first paint.
import "@/components/worlds/ocap/ocap.module.css";
import "@/components/worlds/feria/feria.module.css";
import "@/components/worlds/api/api.module.css";
import "@/components/worlds/taller/taller.module.css";
import "@/components/worlds/trayectoria/trayectoria.module.css";
import "@/components/worlds/contacto/contacto.module.css";

type Rest = typeof import("@/components/worlds/rest");

/** The server has already printed every world. Until its code arrives, or if it never does, it is there to be read. */
const later = (world: keyof Rest) => lazy(async () => {
  const worlds = await import("@/components/worlds/rest").catch(() => new Promise<never>(() => {}));
  return { default: worlds[world] };
});
const REST = (["Ocap", "Feria", "Api", "Taller", "Trayectoria", "Contacto"] as const).map((name) => ({ name, World: later(name) }));

export default function Home() {
  const { t } = useLanguage();
  useFocusTravel();
  useOpening();
  return (
    <>
      <a href="#contenido" className="saltar">{t.shell.skip}</a>
      <Header />
      <main id="contenido">
        <Air />
        {REST.map(({ name, World }) => <Suspense key={name}><World /></Suspense>)}
      </main>
      <Hand />
    </>
  );
}
