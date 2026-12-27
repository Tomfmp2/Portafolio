import type { Layout, Station } from "@/lib/ocap/geometry";
import css from "./ocap.module.css";

const LETTERS: Station[] = ["o", "c", "a", "p"];

export type StationState = "active" | "done" | "failed";

interface Props {
  layout: Layout;
  states: Partial<Record<Station, StationState>>;
}

const view = ({ width, height }: Layout) => `0 0 ${width} ${height}`;

/** Everything that is behind the capsule: the shadow on the wall, the pipes and the body of the glass. */
export function PipesBack({ layout, states }: Props) {
  const pipes = layout.pipes.join("");
  return (
    <svg viewBox={view(layout)} aria-hidden="true">
      <g className={css.sombra} strokeWidth={layout.glass + 12}>
        {LETTERS.map((id) => <path key={id} d={layout.letters[id]} />)}
        <path d={pipes} strokeWidth={44} />
      </g>
      <g className={css.cano}>
        <path d={pipes} strokeWidth={42} />
        <path d={pipes} strokeWidth={33} />
        <path d={pipes} strokeWidth={13} />
      </g>
      {LETTERS.map((id) => (
        <g key={id} className={css.vidrio} data-estado={states[id]}>
          <path d={layout.letters[id]} strokeWidth={layout.glass + 12} />
          <path d={layout.letters[id]} strokeWidth={layout.glass} />
          <path d={layout.letters[id]} strokeWidth={layout.glass * 0.66} />
          <path d={layout.letters[id]} strokeWidth={layout.glass * 0.3} />
        </g>
      ))}
    </svg>
  );
}

/** The reflections of the glass, which pass in front of the capsule. */
export function PipesFront({ layout }: { layout: Layout }) {
  const all = LETTERS.map((id) => layout.letters[id]).join("");
  return (
    <svg viewBox={view(layout)} aria-hidden="true">
      <g className={css.brillo}>
        <path d={all} strokeWidth={8} transform="translate(-14 -16)" />
        <path d={all} strokeWidth={3} transform="translate(-23 -24)" />
        <path d={all} strokeWidth={5} transform="translate(17 19)" />
        <path d={layout.pipes.join("")} strokeWidth={4} transform="translate(-7 -9)" />
      </g>
    </svg>
  );
}
