"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from "@/components/ui/responsive-dialog";
import { formatScheduled, fromLocalInputValue, schedulePresets, toLocalInputValue } from "@/lib/scheduleInput";
import { MIN_SCHEDULE_AHEAD_MS, validateScheduledFor } from "@/lib/scheduling";

/** Pick when a post goes live. Phones get a bottom drawer. */
export function SchedulePostDialog({
  open,
  onOpenChange,
  value,
  onSave,
  title = "Schedule post",
  saveLabel = "Schedule",
  allowClear = true,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The time already chosen (ISO), if any. */
  value: string | null;
  /** The chosen ISO time, or null to clear the schedule. May return an error to show. */
  onSave: (iso: string | null) => Promise<string | void> | string | void;
  title?: string;
  saveLabel?: string;
  /** Offer "Remove schedule". Off when changing the time of a post that is already scheduled. */
  allowClear?: boolean;
}) {
  return (
    <ResponsiveDialog open={open} onOpenChange={onOpenChange}>
      <ResponsiveDialogContent className="max-w-md bg-white dark:bg-zinc-900">
        {/* Remounts on open, so the form starts from the current value without an effect. */}
        {open && <ScheduleForm value={value} onSave={onSave} onDone={() => onOpenChange(false)} title={title} saveLabel={saveLabel} allowClear={allowClear} />}
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}

function ScheduleForm({
  value,
  onSave,
  onDone,
  title,
  saveLabel,
  allowClear,
}: {
  value: string | null;
  onSave: (iso: string | null) => Promise<string | void> | string | void;
  onDone: () => void;
  title: string;
  saveLabel: string;
  allowClear: boolean;
}) {
  const [input, setInput] = useState(() => (value ? toLocalInputValue(new Date(value)) : ""));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [minimum] = useState(() => toLocalInputValue(new Date(Date.now() + MIN_SCHEDULE_AHEAD_MS)));
  const [presets] = useState(() => schedulePresets());
  const iso = fromLocalInputValue(input);

  const save = async (next: string | null) => {
    if (next) {
      const check = validateScheduledFor(next);
      if (!check.ok) return setError(check.error);
    }
    setSaving(true);
    const problem = await onSave(next);
    setSaving(false);
    if (typeof problem === "string" && problem) return setError(problem);
    onDone();
  };

  return (
    <>
      <ResponsiveDialogHeader>
        <ResponsiveDialogTitle>{title}</ResponsiveDialogTitle>
        <ResponsiveDialogDescription>
          Pick when it goes live. Until then only you can see it.
        </ResponsiveDialogDescription>
      </ResponsiveDialogHeader>
      <div className="space-y-3 px-4 pb-4 sm:px-0">
        <Input
          type="datetime-local"
          aria-label="Publish time"
          min={minimum}
          value={input}
          onChange={(event) => {
            setInput(event.target.value);
            setError(null);
          }}
        />
        <div className="flex flex-wrap gap-2">
          {presets.map((preset) => (
            <button
              key={preset.label}
              type="button"
              onClick={() => {
                setInput(toLocalInputValue(new Date(preset.iso)));
                setError(null);
              }}
              className="rounded-full border border-brand/40 px-3 py-1 text-sm text-brand hover:bg-brand/10"
            >
              {preset.label}
            </button>
          ))}
        </div>
        {iso && !error && <p className="text-sm text-gray-500">Goes live {formatScheduled(iso)}</p>}
        {error && (
          <p role="alert" className="text-sm text-red-500">
            {error}
          </p>
        )}
        <div className="flex flex-col gap-2">
          <Button disabled={!iso || saving} onClick={() => void save(iso)}>
            {saving ? "Saving…" : saveLabel}
          </Button>
          {value && allowClear && (
            <Button variant="outline" disabled={saving} onClick={() => void save(null)}>
              Remove schedule
            </Button>
          )}
        </div>
      </div>
    </>
  );
}
