"use client";

import { useEffect, useRef } from "react";

import {
  MAX_STATUS_TEXT,
  STATUS_BACKGROUNDS,
  type StatusBackgroundId,
  statusBackground,
} from "@/lib/statusBackgrounds";
import { cn } from "@/lib/utils";

import { useAutoGrow } from "@/hooks/useAutoGrow";

/** A status that is only words: big centred type on the colour behind the whole screen. */
export function TextStage({
  text,
  onText,
  background,
}: {
  text: string;
  onText: (text: string) => void;
  background: StatusBackgroundId;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useAutoGrow(ref, text);
  // Ready to type, as it is on Instagram and WhatsApp.
  useEffect(() => ref.current?.focus({ preventScroll: true }), []);
  const bg = statusBackground(background);
  const dark = "dark" in bg && bg.dark;

  return (
    <div
      className="flex min-h-0 flex-1 cursor-text items-center justify-center overflow-y-auto px-6 py-2"
      onClick={() => ref.current?.focus()}
    >
      <textarea
        ref={ref}
        value={text}
        onChange={(event) => onText(event.target.value)}
        maxLength={MAX_STATUS_TEXT}
        aria-label="Status text"
        placeholder="Type a status"
        rows={1}
        className={cn(
          "max-h-full w-full resize-none bg-transparent text-center font-bold outline-hidden placeholder:opacity-60",
          dark ? "text-zinc-900 placeholder:text-zinc-900" : "text-white placeholder:text-white",
          text.length > 200
            ? "text-xl"
            : text.length > 90
              ? "text-2xl"
              : text.length > 40
                ? "text-3xl"
                : "text-4xl"
        )}
      />
    </div>
  );
}
TextStage.displayName = "TextStage";

/** The colours a text status can have, as a row of dots over the screen's own colour. */
export function BackgroundSwatches({
  value,
  onChange,
}: {
  value: StatusBackgroundId;
  onChange: (id: StatusBackgroundId) => void;
}) {
  return (
    <div
      role="radiogroup"
      aria-label="Background"
      className="no-scrollbar mx-auto flex max-w-full items-center gap-2.5 overflow-x-auto rounded-full bg-black/35 px-3 py-2 backdrop-blur-sm"
    >
      {STATUS_BACKGROUNDS.map((item) => (
        <button
          key={item.id}
          type="button"
          role="radio"
          aria-checked={value === item.id}
          aria-label={item.label}
          onClick={() => onChange(item.id)}
          className={cn(
            "size-7 shrink-0 rounded-full outline-hidden ring-offset-2 ring-offset-zinc-900 transition focus-visible:ring-2 focus-visible:ring-white/70",
            value === item.id ? "scale-110 ring-2 ring-white" : "ring-1 ring-white/30"
          )}
          style={{ background: item.css }}
        />
      ))}
    </div>
  );
}
BackgroundSwatches.displayName = "BackgroundSwatches";
