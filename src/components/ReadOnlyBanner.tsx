"use client";
import { Lock } from "lucide-react";
import { useEffect, useState } from "react";

const REFRESH_MS = 60_000;

/** A strip under the header while writes are refused for this person (site-wide, or their account). */
export default function ReadOnlyBanner() {
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    let stopped = false;
    const check = () =>
      fetch("/api/site-status", { cache: "no-store" })
        .then((res) => (res.ok ? res.json() : null))
        .then((json) => {
          if (!stopped && json) setMessage(json.readOnly ? String(json.message ?? "") : null);
        })
        .catch(() => {});
    check();
    const timer = setInterval(check, REFRESH_MS);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, []);

  if (!message) return null;
  return (
    <div
      role="status"
      className="flex items-center gap-2 border-b border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200"
    >
      <Lock className="size-4 shrink-0" />
      <span>{message}</span>
    </div>
  );
}
