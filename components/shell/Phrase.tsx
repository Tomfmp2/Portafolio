import type { Phrase as Parts } from "@/lib/content";

/** A sentence of lib/content.ts, with its links in their place. */
export default function Phrase({ of }: { of: Parts }) {
  return of.map((part) => typeof part === "string" ? part : <a key={part.href} href={part.href} target="_blank" rel="noreferrer">{part.text}</a>);
}
