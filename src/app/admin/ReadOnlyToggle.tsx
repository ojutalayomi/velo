"use client";
import { Lock } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MAX_READ_ONLY_MESSAGE } from "@/lib/readOnly";
import { toast } from "@/lib/toast";

/** The site-wide read-only switch: while on, nobody but admins can post, send or change anything. */
export default function ReadOnlyToggle({
  initialOn,
  initialMessage,
}: {
  initialOn: boolean;
  initialMessage: string;
}) {
  const [on, setOn] = useState(initialOn);
  const [message, setMessage] = useState(initialMessage);
  const [busy, setBusy] = useState(false);

  const save = async (next: boolean) => {
    if (next && !confirm("Turn on read-only mode? Nobody but admins will be able to post or send until you turn it off.")) return;
    setBusy(true);
    try {
      const res = await fetch("/api/admin/site", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ readOnly: next, message }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) return toast.error(json?.message || "Could not change read-only mode");
      setOn(next);
      toast.success(next ? "Read-only mode is on" : "Read-only mode is off");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      aria-labelledby="readonly-heading"
      className={`rounded-2xl p-4 ring-1 ${
        on
          ? "bg-amber-50 ring-amber-200 dark:bg-amber-950/40 dark:ring-amber-900"
          : "bg-white ring-black/5 dark:bg-zinc-900 dark:ring-white/10"
      }`}
    >
      <div className="flex items-start gap-3">
        <Lock className={`mt-0.5 size-5 shrink-0 ${on ? "text-amber-600 dark:text-amber-400" : "text-gray-500"}`} />
        <div className="min-w-0 flex-1">
          <h2 id="readonly-heading" className="text-sm font-semibold">
            Read-only mode {on ? "is on" : "is off"}
          </h2>
          <p className="text-xs text-gray-500 dark:text-gray-400">
            Everyone can still read and sign in. Posting, sending, reacting and following stop. Admins are not affected.
          </p>
          <Input
            aria-label="Message shown to people"
            className="mt-3"
            maxLength={MAX_READ_ONLY_MESSAGE}
            placeholder="Optional message, e.g. Back at 5pm"
            value={message}
            onChange={(e) => setMessage(e.target.value)}
          />
        </div>
      </div>
      <div className="mt-3 flex justify-end">
        <Button size="sm" variant={on ? "outline" : "destructive"} disabled={busy} onClick={() => save(!on)}>
          {on ? "Turn off" : "Turn on"}
        </Button>
      </div>
    </section>
  );
}
