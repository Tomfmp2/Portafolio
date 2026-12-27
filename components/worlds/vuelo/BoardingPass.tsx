"use client";

import { useMemo } from "react";
import { useLanguage } from "@/hooks/use-language";
import { barcode } from "@/lib/flight/barcode";
import type { Pass } from "@/lib/flight/client";
import css from "./panel.module.css";

/** The pass the server issued. Its bar code is a real Code 128 with the flight, the seat and the locator. */
export default function BoardingPass({ pass, onClose }: { pass: Pass; onClose: () => void }) {
  const { t: { vuelo } } = useLanguage();
  const bars = useMemo(() => barcode(`${pass.flight.replace(" ", "")} ${pass.seat} ${pass.locator}`), [pass]);
  return (
    <article className={css.pase} aria-label={vuelo.pass.title}>
      <div className={css.ruta}>
        <p>{pass.from}<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M22 12c0-1.100-1.500-1.700-3.500-1.700h-4L9.500 3H7l2.300 7.300H5.300L3.500 7.900H2L3 12l-1 4.100h1.500l1.800-2.400h4L7 21h2.500l5-7.300h4c2 0 3.500-.6 3.500-1.700Z" /></svg>{pass.to}</p>
        <dl>
          <div><dt>{vuelo.pass.flight}</dt><dd>{pass.flight}</dd></div>
          <div><dt>{vuelo.pass.locator}</dt><dd>{pass.locator}</dd></div>
          <div><dt>{vuelo.pass.miles}</dt><dd>{pass.miles}</dd></div>
        </dl>
        <svg className={css.barras} viewBox={`0 0 ${bars.width} 1`} preserveAspectRatio="none" role="img" aria-label={vuelo.pass.barcode}><path d={bars.path} /></svg>
      </div>
      <div className={css.colilla}>
        <span>{vuelo.pass.seat}</span>
        <strong>{pass.seat}</strong>
        <button type="button" onClick={onClose}>{vuelo.pass.close}</button>
      </div>
    </article>
  );
}
