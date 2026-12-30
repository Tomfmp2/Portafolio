"use client";

import { useState, useSyncExternalStore, type FormEvent } from "react";

export const FIELDS = ["name", "message", "email"] as const;
export type Field = (typeof FIELDS)[number];
type Status = "idle" | "sending" | "sent" | "failed";

/** The same rules as the route that receives it: app/api/contact/route.ts. */
const VALID: Record<Field, (value: string) => boolean> = {
  name: (value) => value !== "",
  message: (value) => value.length >= 10,
  email: (value) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value),
};

const never = () => () => {};

/** Sends the contact form. `wrong` has the fields to correct, and `sent` what was delivered. */
export function useMessage() {
  /** Before this code arrives, the browser would send the form by itself, and leave what was written in the address of the page. */
  const ready = useSyncExternalStore(never, () => true, () => false);
  const [status, setStatus] = useState<Status>("idle");
  const [wrong, setWrong] = useState<Field[]>([]);
  const [sent, setSent] = useState<Record<Field, string> | null>(null);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    if (status === "sending") return;
    const data = new FormData(form);
    const read = (name: string) => String(data.get(name) ?? "").trim();
    const message = { name: read("name"), message: read("message"), email: read("email") };
    const missing = FIELDS.filter((field) => !VALID[field](message[field]));
    setWrong(missing);
    if (missing.length) {
      form.querySelector<HTMLElement>(`[name="${missing[0]}"]`)?.focus();
      return;
    }
    setStatus("sending");
    try {
      const response = await fetch("/api/contact", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...message, company: read("company") }),
      });
      if (!response.ok) throw new Error(String(response.status));
      form.reset();
      setSent(message);
      setStatus("sent");
    } catch {
      setStatus("failed");
    }
  };

  /** Writing in a field forgives its mistake. */
  const correct = (field: Field) => {
    setWrong((fields) => fields.filter((other) => other !== field));
    if (status !== "sending") setStatus("idle");
  };

  return { ready, status, wrong, sent, submit, correct };
}
