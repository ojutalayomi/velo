"use client";

import { GripVertical, Maximize2, Minimize2, Pause, Play, X } from "lucide-react";
import { useState, useSyncExternalStore } from "react";

import { PlaybackSpeedButton } from "@/components/chat/PlaybackSpeedButton";
import { useDraggable } from "@/hooks/useDraggable";
import {
  getAudioDuration,
  getAudioPlaying,
  getAudioTime,
  getAudioTitle,
  seekAudio,
  stopAudio,
  subscribeAudio,
  toggleAudio,
} from "@/lib/globalAudio";
import { cn } from "@/lib/utils";
import { formatClock } from "@/lib/voiceNote";

const POSITION_KEY = "velo:miniplayer-position";
const COLLAPSED_KEY = "velo:miniplayer-collapsed";

function readCollapsed(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return localStorage.getItem(COLLAPSED_KEY) === "1";
  } catch {
    return false;
  }
}

const iconButton =
  "flex shrink-0 items-center justify-center rounded-full text-gray-500 outline-hidden hover:bg-gray-100 focus-visible:ring-2 focus-visible:ring-brand/60 dark:text-gray-400 dark:hover:bg-zinc-800";

/** The play button's progress, drawn as a ring around the minimised player. */
function ProgressRing({ progress }: { progress: number }) {
  const radius = 26;
  const circumference = 2 * Math.PI * radius;
  return (
    <svg
      viewBox="0 0 56 56"
      className="pointer-events-none absolute inset-0 -rotate-90"
      aria-hidden
    >
      <circle
        cx="28"
        cy="28"
        r={radius}
        fill="none"
        strokeWidth="3"
        className="stroke-gray-200 dark:stroke-zinc-700"
      />
      <circle
        cx="28"
        cy="28"
        r={radius}
        fill="none"
        strokeWidth="3"
        strokeLinecap="round"
        className="stroke-brand"
        strokeDasharray={circumference}
        strokeDashoffset={circumference * (1 - progress)}
      />
    </svg>
  );
}

/**
 * Shows what the app's audio player has loaded, wherever the person is in the app. It can be
 * dragged anywhere on screen (or moved with the arrow keys from its grip), remembers where it was
 * left, and shrinks to a round button with a progress ring. Nothing shows for view once or a preview.
 */
export function MiniPlayer() {
  const title = useSyncExternalStore(subscribeAudio, getAudioTitle, () => "");
  const playing = useSyncExternalStore(subscribeAudio, getAudioPlaying, () => false);
  const time = useSyncExternalStore(subscribeAudio, getAudioTime, () => 0);
  const duration = useSyncExternalStore(subscribeAudio, getAudioDuration, () => 0);
  const [collapsed, setCollapsed] = useState(readCollapsed);
  const { ref, position, dragging, dragProps, handleProps } = useDraggable<HTMLElement>(
    POSITION_KEY,
    Boolean(title)
  );
  if (!title) return null;

  const progress = duration ? Math.min(1, time / duration) : 0;
  const toggleCollapsed = () => {
    const next = !collapsed;
    setCollapsed(next);
    try {
      localStorage.setItem(COLLAPSED_KEY, next ? "1" : "0");
    } catch {
      /* not remembered */
    }
  };
  const playButton = (size: string, icon: number) => (
    <button
      type="button"
      onClick={toggleAudio}
      aria-label={playing ? "Pause" : "Play"}
      // Minimised, this is also what you grab: a tap plays or pauses, a drag moves the player.
      {...(collapsed ? handleProps : {})}
      className={cn(
        "flex shrink-0 items-center justify-center rounded-full bg-brand text-white outline-hidden hover:opacity-90 focus-visible:ring-2 focus-visible:ring-brand/60",
        size
      )}
    >
      {playing ? <Pause size={icon} /> : <Play size={icon} className="ml-0.5" />}
    </button>
  );

  return (
    <section
      ref={ref}
      aria-label="Now playing"
      {...dragProps}
      style={position ? { left: position.x, top: position.y, transform: "none" } : undefined}
      className={cn(
        // An opaque surface: a blurred one over a scrolling list is re-blurred every frame.
        "fixed z-70 touch-none select-none border border-gray-200 bg-white shadow-xl dark:border-zinc-700 dark:bg-zinc-950 dark:text-white",
        !position && "left-1/2 top-[max(0.5rem,env(safe-area-inset-top))] -translate-x-1/2",
        collapsed ? "size-14 rounded-full" : "w-[min(28rem,calc(100vw-1rem))] rounded-2xl p-2.5",
        dragging ? "cursor-grabbing shadow-2xl" : "cursor-grab"
      )}
    >
      {collapsed ? (
        <>
          <ProgressRing progress={progress} />
          <div className="absolute inset-[7px] flex">{playButton("size-full", 18)}</div>
          <button
            type="button"
            onClick={toggleCollapsed}
            aria-label="Expand player"
            className="absolute -right-1 -top-1 flex size-5 items-center justify-center rounded-full bg-gray-900 text-white outline-hidden focus-visible:ring-2 focus-visible:ring-brand/60 dark:bg-zinc-600"
          >
            <Maximize2 size={10} />
          </button>
        </>
      ) : (
        <>
          <div className="flex items-center gap-2">
            <button
              type="button"
              aria-label="Move player"
              title="Drag to move, or use the arrow keys"
              {...handleProps}
              className={cn(iconButton, "-ml-1 h-9 w-6 cursor-grab touch-none")}
            >
              <GripVertical size={16} />
            </button>
            {playButton("size-10", 18)}
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold">{title}</p>
              <p className="text-xs tabular-nums text-gray-500 dark:text-gray-400">
                {playing ? "Playing" : "Paused"} · {formatClock(time)}
                {duration ? ` / ${formatClock(duration)}` : ""}
              </p>
            </div>
            <PlaybackSpeedButton />
            <button
              type="button"
              onClick={toggleCollapsed}
              aria-label="Minimise player"
              className={cn(iconButton, "size-8")}
            >
              <Minimize2 size={14} />
            </button>
            <button
              type="button"
              onClick={stopAudio}
              aria-label="Close player"
              className={cn(iconButton, "size-8")}
            >
              <X size={16} />
            </button>
          </div>
          <input
            type="range"
            min={0}
            max={duration || 1}
            step={0.1}
            value={Math.min(time, duration || 1)}
            aria-label="Seek now playing"
            onChange={(event) => seekAudio(Number(event.target.value))}
            className="mt-2 block h-1.5 w-full cursor-pointer accent-brand"
          />
        </>
      )}
    </section>
  );
}
