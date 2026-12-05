"use client";

import { ImagePlus, Mic, Type } from "lucide-react";
import type { ElementType } from "react";

import { cn } from "@/lib/utils";

export type Mode = "media" | "text" | "voice";

/** `short` is what phones show: three full labels do not fit a 390px row beside the send button. */
const MODES: { id: Mode; label: string; short: string; icon: ElementType }[] = [
  { id: "media", label: "Photo / video", short: "Media", icon: ImagePlus },
  { id: "text", label: "Text", short: "Text", icon: Type },
  { id: "voice", label: "Voice", short: "Voice", icon: Mic },
];

/**
 * What kind of status this is: three labels in a pill with the chosen one lit, the way Instagram
 * switches between post, story and reel. `lock` leaves only that mode available (a recording in
 * progress can't be walked away from).
 */
export function ModeSwitcher({
  mode,
  onMode,
  disabled,
  lock,
}: {
  mode: Mode;
  onMode: (mode: Mode) => void;
  disabled?: boolean;
  lock?: Mode;
}) {
  return (
    <div
      role="tablist"
      aria-label="Status type"
      className="flex min-w-0 items-center gap-0.5 rounded-full bg-black/40 p-1 backdrop-blur-sm"
    >
      {MODES.map(({ id, label, short, icon: Icon }) => (
        <button
          key={id}
          type="button"
          role="tab"
          aria-selected={mode === id}
          aria-label={label}
          disabled={disabled || (lock !== undefined && lock !== id)}
          onClick={() => onMode(id)}
          className={cn(
            "flex h-9 min-w-0 items-center gap-1.5 rounded-full px-3 text-sm font-medium outline-hidden transition-colors focus-visible:ring-2 focus-visible:ring-white/70 disabled:opacity-40",
            mode === id ? "bg-white text-black" : "text-white/80 hover:bg-white/10"
          )}
        >
          <Icon className="size-4 shrink-0 max-[360px]:hidden" />
          <span className="truncate sm:hidden">{short}</span>
          <span className="hidden truncate sm:inline">{label}</span>
        </button>
      ))}
    </div>
  );
}
ModeSwitcher.displayName = "ModeSwitcher";
