"use client";
import { Mail } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { toast } from "@/lib/toast";

/** Whether people may change the email address on their account (Settings, Personal information). */
export default function EmailChangeToggle({ initialAllowed }: { initialAllowed: boolean }) {
  const [allowed, setAllowed] = useState(initialAllowed);
  const [busy, setBusy] = useState(false);

  const save = async (next: boolean) => {
    setBusy(true);
    try {
      const res = await fetch("/api/admin/site", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ allowEmailChange: next }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) return toast.error(json?.message || "Could not change this setting");
      setAllowed(next);
      toast.success(next ? "People can change their email" : "Email changes are turned off");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      aria-labelledby="email-change-heading"
      className="rounded-2xl bg-white p-4 ring-1 ring-black/5 dark:bg-zinc-900 dark:ring-white/10"
    >
      <div className="flex items-start gap-3">
        <Mail className="mt-0.5 size-5 shrink-0 text-gray-500" />
        <div className="min-w-0 flex-1">
          <h2 id="email-change-heading" className="text-sm font-semibold">
            Email changes {allowed ? "are allowed" : "are turned off"}
          </h2>
          <p className="text-xs text-gray-500 dark:text-gray-400">
            {allowed
              ? "People can change their email in Personal information. It needs their password, and the new address must confirm."
              : "Nobody can ask for a change, and links already sent stop working. Cancelling a change always works."}
          </p>
        </div>
        <Button size="sm" variant={allowed ? "outline" : "default"} disabled={busy} onClick={() => save(!allowed)}>
          {allowed ? "Turn off" : "Turn on"}
        </Button>
      </div>
    </section>
  );
}
