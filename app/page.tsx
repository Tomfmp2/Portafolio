"use client";

import { useLanguage } from "@/hooks/use-language";
import Header from "@/components/shell/Header";
import Air from "@/components/worlds/air/Air";
import Feria from "@/components/worlds/feria/Feria";

export default function Home() {
  const { t } = useLanguage();
  return (
    <>
      <a href="#contenido" className="saltar">{t.shell.skip}</a>
      <Header />
      <main id="contenido">
        <Air />
        <Feria />
      </main>
    </>
  );
}
