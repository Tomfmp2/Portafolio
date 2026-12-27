import { SHAPES, type WorldId } from "@/lib/worlds";

export default function Shape({ world }: { world: WorldId }) {
  return (
    <svg viewBox="0 0 48 48" fill="currentColor" aria-hidden="true">
      <path fillRule="evenodd" d={SHAPES[world]} />
    </svg>
  );
}
