"use client";
import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { switchAccount } from "@/lib/switchAccount";
import { safeNext, tappedNote } from "@/lib/teamSwitchLink";

/**
 * Takes someone back to their own account when their access to an organization has ended. With `to`, it is
 * the other way round: a tapped notification of an organization opens its account (`teamSwitchLink.ts`).
 */
export default function SwitchPage() {
  const [error, setError] = useState<string | null>(null);
  /** Set when the link wasn't opened from a notification: the person decides. */
  const [ask, setAsk] = useState<{ to: string; next: string } | null>(null);
  const [toOrg, setToOrg] = useState(false);

  const open = async (to: string, next: string) => {
    const me = await fetch("/api/getuser", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .catch(() => null);
    if (me?._id === to) window.location.replace(next); // already using it
    else await switchAccount(to, next);
  };

  useEffect(() => {
    const start = async () => {
      const params = new URLSearchParams(window.location.search);
      const to = params.get("to");
      if (!to) return switchAccount(null);
      const next = safeNext(params.get("next"));
      setToOrg(true);
      if (await tappedNote(window.location.href)) return open(to, next);
      setAsk({ to, next });
    };
    start().catch((e: Error) => setError(e.message));
  }, []);

  return (
    <div role="status" className="flex flex-col items-center gap-4 p-6 text-center dark:text-slate-200">
      <p>
        {error ??
          (ask
            ? "This link opens the account of an organization whose team you are in."
            : toOrg
              ? "Opening the organization's account..."
              : "Taking you back to your own account...")}
      </p>
      {ask && !error && (
        <Button
          onClick={() => {
            setAsk(null);
            open(ask.to, ask.next).catch((e: Error) => setError(e.message));
          }}
        >
          Switch account
        </Button>
      )}
      {error && !toOrg && <Button onClick={() => window.location.reload()}>Try again</Button>}
      {(ask || (error && toOrg)) && (
        <Button variant="outline" onClick={() => window.location.replace("/home")}>
          Go to Home
        </Button>
      )}
    </div>
  );
}
