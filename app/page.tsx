"use client";

import { useLanguage } from "@/hooks/use-language";
import Header from "@/components/shell/Header";
import Air from "@/components/worlds/air/Air";
import Feria from "@/components/worlds/feria/Feria";
import Ocap from "@/components/worlds/ocap/Ocap";
import Vuelo from "@/components/worlds/vuelo/Vuelo";

export default function Home() {
  const { t } = useLanguage();
  return (
    <>
      <a href="#contenido" className="saltar">{t.shell.skip}</a>
      <Header />
      <main id="contenido">
        <Air />
        <Feria />
        <Ocap />
        <Vuelo />
      </main>
    </>
  );
}
