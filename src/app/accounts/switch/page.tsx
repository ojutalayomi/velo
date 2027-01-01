"use client";
import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { switchAccount } from "@/lib/switchAccount";

/** Where someone lands when their access to an organization has ended: it takes them back to their own account. */
export default function SwitchBackPage() {
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    switchAccount(null).catch((e: Error) => setError(e.message));
  }, []);

  return (
    <div role="status" className="flex flex-col items-center gap-4 p-6 text-center dark:text-slate-200">
      <p>{error ?? "Taking you back to your own account..."}</p>
      {error && <Button onClick={() => window.location.reload()}>Try again</Button>}
    </div>
  );
}
