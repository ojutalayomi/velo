"use client";

import { useRef } from "react";

import { useAutoGrow } from "@/hooks/useAutoGrow";

export const CAPTION_MAX = 700;

/** The "Add a caption" pill over a photo, video or voice status; it grows with what is typed. */
export function CaptionBar({
  value,
  onChange,
  disabled,
}: {
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useAutoGrow(ref, value);
  return (
    <textarea
      ref={ref}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      maxLength={CAPTION_MAX}
      rows={1}
      disabled={disabled}
      aria-label="Caption"
      placeholder="Add a caption"
      className="max-h-28 min-h-11 w-full resize-none rounded-3xl bg-black/50 px-4 py-2.5 text-base text-white outline-hidden backdrop-blur-sm placeholder:text-white/60 focus:ring-2 focus:ring-white/40"
    />
  );
}
CaptionBar.displayName = "CaptionBar";
