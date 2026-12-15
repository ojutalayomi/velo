"use client";

import { useRef, useState } from "react";

import { cn } from "@/lib/utils";

/**
 * A slider drawn by hand, so it looks the same in every browser (Safari draws a native range input
 * as a large white knob on a grey bar). Drag with a mouse or finger, click to jump, arrow keys to step.
 */
export function Scrubber({
  value,
  max,
  onChange,
  onScrubStart,
  onScrubEnd,
  label,
  valueText,
  buffered = 0,
  step = 5,
  preview,
  className,
}: {
  value: number;
  max: number;
  onChange: (value: number) => void;
  onScrubStart?: () => void;
  onScrubEnd?: () => void;
  label: string;
  valueText?: string;
  /** How much is loaded, in the same unit as value (drawn as a lighter bar). */
  buffered?: number;
  /** Arrow key step. */
  step?: number;
  /** Text shown above the pointer while hovering (a mouse only), e.g. the time there. */
  preview?: (value: number) => string;
  className?: string;
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState(false);
  const [hover, setHover] = useState<number | null>(null);
  const span = max > 0 ? max : 0;
  const percent = (n: number) => (span ? Math.min(100, Math.max(0, (n / span) * 100)) : 0);

  const valueAt = (clientX: number) => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || !rect.width || !span) return 0;
    return Math.min(1, Math.max(0, (clientX - rect.left) / rect.width)) * span;
  };

  return (
    <div
      ref={trackRef}
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={Math.round(span)}
      aria-valuenow={Math.round(value)}
      aria-valuetext={valueText}
      onPointerDown={(event) => {
        if (!span || event.button > 0) return;
        event.stopPropagation();
        event.currentTarget.setPointerCapture?.(event.pointerId);
        setDragging(true);
        onScrubStart?.();
        onChange(valueAt(event.clientX));
      }}
      onPointerMove={(event) => {
        if (dragging) onChange(valueAt(event.clientX));
        if (event.pointerType === "mouse" && preview) setHover(valueAt(event.clientX));
      }}
      onPointerUp={(event) => {
        if (!dragging) return;
        event.currentTarget.releasePointerCapture?.(event.pointerId);
        setDragging(false);
        onScrubEnd?.();
      }}
      onPointerCancel={() => {
        setDragging(false);
        onScrubEnd?.();
      }}
      onPointerLeave={() => setHover(null)}
      onKeyDown={(event) => {
        const delta = { ArrowLeft: -step, ArrowDown: -step, ArrowRight: step, ArrowUp: step }[event.key];
        if (delta === undefined || !span) return;
        event.preventDefault();
        event.stopPropagation();
        onChange(Math.min(span, Math.max(0, value + delta)));
      }}
      className={cn(
        "group/scrub relative flex h-5 cursor-pointer touch-none items-center outline-hidden",
        className
      )}
    >
      <div
        className={cn(
          "relative h-[3px] w-full overflow-hidden rounded-full bg-white/25 transition-[height] duration-150 group-hover/scrub:h-[5px] group-focus-visible/scrub:h-[5px]",
          dragging && "h-[5px]"
        )}
      >
        <div className="absolute inset-y-0 left-0 bg-white/35" style={{ width: `${percent(buffered)}%` }} />
        <div className="absolute inset-y-0 left-0 bg-brand" style={{ width: `${percent(value)}%` }} />
      </div>
      <div
        className={cn(
          "pointer-events-none absolute top-1/2 size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white shadow-[0_0_4px_rgba(0,0,0,0.5)] transition-transform duration-150",
          dragging ? "scale-110" : "scale-0 group-hover/scrub:scale-100 group-focus-visible/scrub:scale-100"
        )}
        style={{ left: `${percent(value)}%` }}
      />
      {preview && hover !== null && (
        <span
          className="pointer-events-none absolute bottom-6 -translate-x-1/2 rounded-md bg-black/80 px-1.5 py-0.5 text-[11px] font-medium tabular-nums text-white"
          style={{ left: `${percent(hover)}%` }}
        >
          {preview(hover)}
        </span>
      )}
    </div>
  );
}
