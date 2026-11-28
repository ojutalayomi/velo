"use client";

import { Pause, Play, X } from "lucide-react";
import { useSyncExternalStore } from "react";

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
import { formatClock } from "@/lib/voiceNote";

/**
 * Shows what the app's audio player has loaded, wherever the person is in the app, with play/pause,
 * a seek bar and a close button. Nothing shows for view once or a preview.
 */
export function MiniPlayer() {
  const title = useSyncExternalStore(subscribeAudio, getAudioTitle, () => "");
  const playing = useSyncExternalStore(subscribeAudio, getAudioPlaying, () => false);
  const time = useSyncExternalStore(subscribeAudio, getAudioTime, () => 0);
  const duration = useSyncExternalStore(subscribeAudio, getAudioDuration, () => 0);
  if (!title) return null;

  return (
    <section
      aria-label="Now playing"
      className="fixed inset-x-2 top-[max(0.5rem,env(safe-area-inset-top))] z-70 mx-auto flex max-w-md items-center gap-2 rounded-full border border-gray-200 bg-white/95 py-1.5 pl-1.5 pr-2 shadow-lg backdrop-blur dark:border-zinc-700 dark:bg-zinc-900/95 dark:text-white"
    >
      <button
        type="button"
        onClick={toggleAudio}
        aria-label={playing ? "Pause" : "Play"}
        className="flex size-8 shrink-0 items-center justify-center rounded-full bg-brand text-white hover:opacity-90"
      >
        {playing ? <Pause size={15} /> : <Play size={15} className="ml-0.5" />}
      </button>
      <div className="min-w-0 flex-1">
        <p className="truncate text-xs font-medium">{title}</p>
        <input
          type="range"
          min={0}
          max={duration || 1}
          step={0.1}
          value={Math.min(time, duration || 1)}
          aria-label="Seek now playing"
          onChange={(event) => seekAudio(Number(event.target.value))}
          className="block h-1 w-full cursor-pointer accent-brand"
        />
      </div>
      <span className="shrink-0 text-[11px] tabular-nums text-gray-500 dark:text-gray-400">
        {formatClock(time)}
        {duration ? ` / ${formatClock(duration)}` : ""}
      </span>
      <button
        type="button"
        onClick={stopAudio}
        aria-label="Close player"
        className="shrink-0 rounded-full p-1.5 text-gray-500 hover:bg-gray-100 dark:text-gray-400 dark:hover:bg-zinc-800"
      >
        <X size={14} />
      </button>
    </section>
  );
}
