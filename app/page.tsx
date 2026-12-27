"use client";

import { useLanguage } from "@/hooks/use-language";
import Header from "@/components/shell/Header";
import Air from "@/components/worlds/air/Air";

export default function Home() {
  const { t } = useLanguage();
  return (
    <>
      <a href="#contenido" className="saltar">{t.shell.skip}</a>
      <Header />
      <main id="contenido">
        <Air />
      </main>
    </>
  );
}
