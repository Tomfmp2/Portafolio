"use client";

import { useFocusTravel } from "@/hooks/use-focus-travel";
import { useLanguage } from "@/hooks/use-language";
import { useOpening } from "@/hooks/use-opening";
import Hand from "@/components/shell/Hand";
import Header from "@/components/shell/Header";
import Air from "@/components/worlds/air/Air";
import Api from "@/components/worlds/api/Api";
import Contacto from "@/components/worlds/contacto/Contacto";
import Feria from "@/components/worlds/feria/Feria";
import Ocap from "@/components/worlds/ocap/Ocap";
import Taller from "@/components/worlds/taller/Taller";
import Trayectoria from "@/components/worlds/trayectoria/Trayectoria";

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
        <Ocap />
        <Feria />
        <Api />
        <Taller />
        <Trayectoria />
        <Contacto />
      </main>
      <Hand />
    </>
  );
}
