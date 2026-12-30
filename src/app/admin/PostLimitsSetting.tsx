"use client";
import { Type } from "lucide-react";
import { useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MAX_CAPTION_LIMIT, MIN_CAPTION_LIMIT, postLimitsProblem, type PostLimits } from "@/lib/postLimits";
import { toast } from "@/lib/toast";

/** How many characters a post may have, for verified people and for everyone else. */
export default function PostLimitsSetting({ initialLimits }: { initialLimits: PostLimits }) {
  const [saved, setSaved] = useState(initialLimits);
  const [standard, setStandard] = useState(String(initialLimits.standard));
  const [verified, setVerified] = useState(String(initialLimits.verified));
  const [busy, setBusy] = useState(false);

  const next: PostLimits = { standard: Number(standard), verified: Number(verified) };
  const changed = next.standard !== saved.standard || next.verified !== saved.verified;
  const problem = changed ? postLimitsProblem(next) : null;

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (!changed || problem) return;
    setBusy(true);
    try {
      const res = await fetch("/api/admin/site", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ postLimits: next }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) return toast.error(json?.message || "Could not change the limits");
      setSaved(next);
      toast.success("Post length limits saved");
    } catch {
      toast.error("Could not change the limits");
    } finally {
      setBusy(false);
    }
  };

  const fields = [
    { id: "limit-standard", label: "Everyone", value: standard, set: setStandard },
    { id: "limit-verified", label: "Verified accounts", value: verified, set: setVerified },
  ];

  return (
    <section
      aria-labelledby="post-limits-heading"
      className="rounded-2xl bg-white p-4 ring-1 ring-black/5 dark:bg-zinc-900 dark:ring-white/10"
    >
      <form onSubmit={save} className="flex items-start gap-3">
        <Type className="mt-0.5 size-5 shrink-0 text-gray-500" />
        <div className="min-w-0 flex-1">
          <h2 id="post-limits-heading" className="text-sm font-semibold">
            Post length
          </h2>
          <p className="text-xs text-gray-500 dark:text-gray-400">
            The most characters a post can have. Changes apply within seconds; posts already made stay as they are.
          </p>
          <div className="mt-3 flex flex-wrap items-end gap-3">
            {fields.map((field) => (
              <label key={field.id} htmlFor={field.id} className="text-xs font-medium">
                {field.label}
                <Input
                  id={field.id}
                  type="number"
                  inputMode="numeric"
                  min={MIN_CAPTION_LIMIT}
                  max={MAX_CAPTION_LIMIT}
                  step={1}
                  className="mt-1 w-36"
                  value={field.value}
                  onChange={(e) => field.set(e.target.value)}
                />
              </label>
            ))}
            <Button type="submit" size="sm" disabled={busy || !changed || problem !== null}>
              Save
            </Button>
          </div>
          {problem && (
            <p role="alert" className="mt-2 text-xs text-destructive">
              {problem}
            </p>
          )}
        </div>
      </form>
    </section>
  );
}
