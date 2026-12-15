"use client";

import { Download, Mic, Music, Pause, Play } from "lucide-react";

import { PlaybackSpeedButton } from "@/components/chat/PlaybackSpeedButton";
import { useAudioPlayer } from "@/hooks/useAudioPlayer";
import { cn, formatFileSize } from "@/lib/utils";
import { formatClock } from "@/lib/voiceNote";

export type AudioPlayerProps = {
  url: string;
  /** voice: compact voice note. card: a named audio file. post: a card sized for a feed. tile: fills a small square (profile grid). */
  variant?: "voice" | "card" | "post" | "tile";
  name?: string;
  size?: number;
  durationHint?: number;
  /** Show a download button (card and post). */
  onDownload?: () => void;
  /** Play from, and save to, the offline copy. Off for view once. */
  cache?: boolean;
  /** Stops when this player leaves the screen and stays off the mini player and lock screen (view once, a preview). */
  ephemeral?: boolean;
  /** Read the file's length before it is played (off for view once: nothing is fetched until it is opened). */
  probe?: boolean;
  /** Start playing as soon as it is on screen (view once). */
  autoPlay?: boolean;
  /** The file couldn't be loaded. */
  onError?: () => void;
  /** Stops the context menu (view once has nothing to save). */
  onContextMenu?: (event: React.MouseEvent) => void;
  className?: string;
};

/**
 * The one audio player: voice notes, audio files in chat, audio in posts and view once voice notes.
 * Speed is shared across all of them and only one plays at a time.
 */
export function AudioPlayer({
  url,
  variant = "card",
  name,
  size,
  durationHint,
  onDownload,
  cache = true,
  ephemeral = false,
  probe = true,
  autoPlay,
  onError,
  onContextMenu,
  className,
}: AudioPlayerProps) {
  const noun = variant === "voice" ? "voice note" : "audio";
  const { playing, time, duration, toggle, seek } = useAudioPlayer({
    url,
    name,
    title: variant === "voice" ? "Voice note" : name || "Audio",
    durationHint,
    cache,
    ephemeral,
    probe,
    autoPlay,
    onError,
  });

  if (variant === "voice") {
    return (
      <div className={cn("flex min-w-[220px] items-center gap-2.5 py-1", className)} onContextMenu={onContextMenu}>
        <button
          type="button"
          onClick={toggle}
          aria-label={playing ? "Pause voice note" : "Play voice note"}
          className="flex size-10 shrink-0 items-center justify-center rounded-full bg-brand text-white transition-opacity hover:opacity-90"
        >
          {playing ? <Pause size={18} /> : <Play size={18} className="ml-0.5" />}
        </button>
        <div className="min-w-0 flex-1">
          <input
            type="range"
            min={0}
            max={duration || 1}
            step={0.1}
            value={Math.min(time, duration || 1)}
            aria-label="Seek voice note"
            onChange={(event) => seek(Number(event.target.value))}
            className="h-1 w-full cursor-pointer accent-brand"
          />
          <div className="mt-0.5 flex items-center justify-between text-[11px] text-gray-500 dark:text-gray-400">
            <span>{formatClock(playing || time > 0 ? time : duration)}</span>
            <Mic size={12} />
          </div>
        </div>
        <PlaybackSpeedButton />
      </div>
    );
  }

  if (variant === "tile") {
    return (
      <div
        className={cn(
          "flex size-full flex-col justify-between gap-2 bg-linear-to-br from-purple-500/15 to-transparent p-3",
          className
        )}
        onContextMenu={onContextMenu}
      >
        <div className="flex min-w-0 items-center gap-2">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-purple-500/20 text-purple-600 dark:text-purple-300">
            <Music size={18} />
          </span>
          <div className="min-w-0">
            <p className="truncate text-sm font-medium text-gray-900 dark:text-gray-100">{name || "Audio"}</p>
            <p className="text-[11px] text-gray-500 dark:text-gray-400">Audio</p>
          </div>
        </div>
        <div>
          <input
            type="range"
            min={0}
            max={duration || 1}
            step={0.1}
            value={Math.min(time, duration || 1)}
            aria-label="Seek audio"
            onChange={(event) => seek(Number(event.target.value))}
            className="block h-4 w-full cursor-pointer accent-brand"
          />
          <div className="mt-1 flex items-center gap-2">
            <button
              type="button"
              onClick={toggle}
              aria-label={playing ? "Pause audio" : "Play audio"}
              className="flex size-9 shrink-0 items-center justify-center rounded-full bg-brand text-white hover:opacity-90"
            >
              {playing ? <Pause size={16} /> : <Play size={16} className="ml-0.5" />}
            </button>
            <span className="truncate text-[11px] tabular-nums text-gray-500 dark:text-gray-400">
              {formatClock(playing || time > 0 ? time : duration)}
              <span className="hidden sm:inline">{duration ? ` / ${formatClock(duration)}` : ""}</span>
            </span>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      className={cn(
        "flex flex-col gap-2 rounded-xl border border-gray-200 bg-white p-3 shadow-xs dark:border-neutral-700 dark:bg-zinc-950",
        variant === "post" ? "w-full max-w-md" : "min-w-[240px] max-w-[320px]",
        className
      )}
    >
      <div className="flex items-center gap-3">
        <span className="flex size-11 shrink-0 items-center justify-center rounded-lg bg-purple-500/15 text-purple-600 dark:text-purple-300">
          <Music size={22} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium text-gray-900 dark:text-gray-100">{name || "Audio"}</p>
          <p className="text-xs text-gray-500 dark:text-gray-400">
            Audio{size ? ` · ${formatFileSize(size)}` : ""}
          </p>
        </div>
        {onDownload && (
          <button
            type="button"
            onClick={onDownload}
            aria-label="Download audio"
            className="shrink-0 rounded-full p-2 text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-zinc-700"
          >
            <Download size={16} />
          </button>
        )}
      </div>
      <div className="flex items-center gap-2.5">
        <button
          type="button"
          onClick={toggle}
          aria-label={playing ? `Pause ${noun}` : `Play ${noun}`}
          className="flex size-9 shrink-0 items-center justify-center rounded-full bg-brand text-white hover:opacity-90"
        >
          {playing ? <Pause size={16} /> : <Play size={16} className="ml-0.5" />}
        </button>
        <input
          type="range"
          min={0}
          max={duration || 1}
          step={0.1}
          value={Math.min(time, duration || 1)}
          aria-label={`Seek ${noun}`}
          onChange={(event) => seek(Number(event.target.value))}
          className="h-1 min-w-0 flex-1 cursor-pointer accent-brand"
        />
        <span className="w-18 shrink-0 text-right text-[11px] tabular-nums text-gray-500 dark:text-gray-400">
          {formatClock(time)} / {formatClock(duration)}
        </span>
        <PlaybackSpeedButton />
      </div>
    </div>
  );
}

const AUDIO_EXTENSIONS = /\.(mp3|wav|ogg|oga|m4a|aac|flac)$/i;

/** True for a link to an audio file, judged by its extension (posts store no media type). */
export function isAudioUrl(url: string): boolean {
  return AUDIO_EXTENSIONS.test(url.split("?")[0].split("#")[0]);
}

/** The file name out of a link, for the player's title. */
export function audioNameFromUrl(url: string): string {
  const path = url.split("?")[0].split("#")[0];
  const last = decodeURIComponent(path.slice(path.lastIndexOf("/") + 1));
  return last.replace(/^\d{10,}[-_]?/, "") || "Audio";
}
