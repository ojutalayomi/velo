"use client";

import { Check, Loader2, Maximize2, Minimize2, Pause, Play, Settings2, Volume2, VolumeX } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import { cn } from "@/lib/utils";
import { formatClock } from "@/lib/voiceNote";

const SPEEDS = [0.5, 1, 1.25, 1.5, 2];
const HIDE_AFTER_MS = 3000;

// One video plays at a time: starting one pauses the last.
let current: HTMLVideoElement | null = null;

/** A fine pointer that can hover (a mouse), as opposed to a finger. */
const usesMouse = () =>
  typeof window !== "undefined" && window.matchMedia("(hover: hover) and (pointer: fine)").matches;

type FullscreenFrame = HTMLElement & { webkitRequestFullscreen?: () => void };
type FullscreenVideo = HTMLVideoElement & { webkitEnterFullscreen?: () => void };

/**
 * The video in a post. On a computer: click plays, double click goes full screen, controls appear on
 * hover, and Space, the arrow keys, M and F work. On a phone: a tap shows or hides the controls
 * (they fade after a moment while playing), the big button plays, and full screen is the native one.
 * `compact` (profile grid tiles) keeps only the play and mute buttons.
 */
export function PostVideoPlayer({
  src,
  inlinePlayback,
  hasDots,
  compact,
  isTap,
  onRatio,
}: {
  src: string;
  inlinePlayback: boolean;
  hasDots: boolean;
  compact?: boolean;
  isTap: () => boolean;
  onRatio: (ratio: number) => void;
}) {
  const frameRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(true);
  const [started, setStarted] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [speed, setSpeed] = useState(1);
  const [menu, setMenu] = useState(false);
  const [touchShown, setTouchShown] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);

  useEffect(() => {
    const onChange = () => setFullscreen(document.fullscreenElement === frameRef.current);
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  useEffect(
    () => () => {
      if (hideTimer.current) clearTimeout(hideTimer.current);
      if (current === videoRef.current) current = null;
    },
    []
  );

  const showForAWhile = useCallback(() => {
    setTouchShown(true);
    if (hideTimer.current) clearTimeout(hideTimer.current);
    hideTimer.current = setTimeout(() => {
      setTouchShown(false);
      setMenu(false);
    }, HIDE_AFTER_MS);
  }, []);

  const togglePlay = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      if (video.ended) video.currentTime = 0;
      // The first explicit play carries sound intent; later toggles keep the chosen mute state.
      if (!started) {
        video.muted = false;
        setMuted(false);
        setStarted(true);
      }
      if (current && current !== video) current.pause();
      current = video;
      video.play().catch(() => {});
    } else {
      video.pause();
    }
  }, [started]);

  const toggleMute = () => {
    const video = videoRef.current;
    if (!video) return;
    video.muted = !video.muted;
    setMuted(video.muted);
  };

  const toggleFullscreen = () => {
    const frame = frameRef.current as FullscreenFrame | null;
    const video = videoRef.current as FullscreenVideo | null;
    if (!frame || !video) return;
    if (document.fullscreenElement) {
      void document.exitFullscreen();
    } else if (frame.requestFullscreen) {
      void frame.requestFullscreen().catch(() => {});
    } else if (video.webkitEnterFullscreen) {
      // iPhone Safari only full-screens the video element itself.
      video.webkitEnterFullscreen();
    }
  };

  const seekBy = (seconds: number) => {
    const video = videoRef.current;
    if (video) video.currentTime = Math.max(0, Math.min(video.duration || 0, video.currentTime + seconds));
  };

  const chooseSpeed = (value: number) => {
    if (videoRef.current) videoRef.current.playbackRate = value;
    setSpeed(value);
    setMenu(false);
  };

  const onVideoClick = () => {
    if (!inlinePlayback || !isTap()) return;
    if (usesMouse()) togglePlay();
    else if (touchShown) {
      setTouchShown(false);
      setMenu(false);
    } else showForAWhile();
  };

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (compact || event.target !== event.currentTarget) return;
    const keys: Record<string, () => void> = {
      " ": togglePlay,
      k: togglePlay,
      ArrowLeft: () => seekBy(-5),
      ArrowRight: () => seekBy(5),
      m: toggleMute,
      f: toggleFullscreen,
    };
    const action = keys[event.key];
    if (!action) return;
    event.preventDefault();
    action();
  };

  const visible = !playing || touchShown || menu;
  const round = "grid place-items-center rounded-full text-white outline-hidden focus-visible:ring-2 focus-visible:ring-white/70";

  return (
    <div
      ref={frameRef}
      tabIndex={compact ? -1 : 0}
      onKeyDown={onKeyDown}
      className={cn("group/frame relative size-full outline-hidden", fullscreen && "bg-black")}
    >
      <video
        ref={videoRef}
        src={src}
        className={cn("size-full", fullscreen ? "object-contain" : "object-cover", inlinePlayback && "cursor-pointer")}
        playsInline
        preload="metadata"
        muted={muted}
        onClick={onVideoClick}
        onDoubleClick={() => {
          if (inlinePlayback && !compact && usesMouse()) toggleFullscreen();
        }}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
        onWaiting={() => setWaiting(true)}
        onPlaying={() => setWaiting(false)}
        onCanPlay={() => setWaiting(false)}
        onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
        onDurationChange={(e) => setDuration(Number.isFinite(e.currentTarget.duration) ? e.currentTarget.duration : 0)}
        onLoadedMetadata={(e) => {
          const { videoWidth, videoHeight } = e.currentTarget;
          if (videoWidth && videoHeight) onRatio(Math.min(1.91, Math.max(0.8, videoWidth / videoHeight)));
        }}
      />

      <div className="pointer-events-none absolute inset-0 z-10">
        {waiting && playing && (
          <Loader2 className="absolute left-1/2 top-1/2 size-8 -translate-x-1/2 -translate-y-1/2 animate-spin text-white drop-shadow" />
        )}

        <button
          type="button"
          aria-label={playing ? "Pause video" : "Play video"}
          onClick={(e) => {
            e.stopPropagation();
            if (isTap()) togglePlay();
          }}
          className={cn(
            round,
            "pointer-events-auto absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 bg-black/55 ring-1 ring-white/20 backdrop-blur-md",
            compact ? "size-11" : "size-14",
            "motion-safe:transition-[opacity,transform] motion-safe:duration-150 motion-safe:ease-out-expo",
            playing ? "pointer-events-none scale-95 opacity-0" : "opacity-100"
          )}
        >
          <Play className="size-6 translate-x-0.5 fill-current" />
        </button>

        {compact ? (
          <button
            type="button"
            aria-label={muted ? "Unmute video" : "Mute video"}
            onClick={(e) => {
              e.stopPropagation();
              toggleMute();
            }}
            className={cn(round, "pointer-events-auto absolute right-2 top-2 size-8 bg-black/45 backdrop-blur-md hover:bg-black/60")}
          >
            {muted ? <VolumeX className="size-4" /> : <Volume2 className="size-4" />}
          </button>
        ) : (
          <div
            onClick={(e) => e.stopPropagation()}
            className={cn(
              "pointer-events-auto absolute inset-x-0 bottom-0 bg-linear-to-t from-black/75 via-black/30 to-transparent px-3 pb-2 pt-8",
              hasDots && "pb-5",
              "motion-safe:transition-opacity motion-safe:duration-200",
              visible
                ? "opacity-100"
                : "pointer-events-none opacity-0 group-hover/frame:pointer-events-auto group-hover/frame:opacity-100 group-focus-within/frame:pointer-events-auto group-focus-within/frame:opacity-100"
            )}
          >
            <input
              type="range"
              min={0}
              max={duration || 1}
              step={0.1}
              value={Math.min(time, duration || 1)}
              aria-label="Seek video"
              onChange={(e) => {
                if (videoRef.current) videoRef.current.currentTime = Number(e.target.value);
                setTime(Number(e.target.value));
                if (!usesMouse()) showForAWhile();
              }}
              className="block h-5 w-full cursor-pointer touch-none accent-brand"
            />
            <div className="flex items-center gap-1 text-white">
              <button
                type="button"
                aria-label={playing ? "Pause video" : "Play video"}
                onClick={togglePlay}
                className={cn(round, "size-9 hover:bg-white/15")}
              >
                {playing ? <Pause className="size-5 fill-current" /> : <Play className="size-5 translate-x-px fill-current" />}
              </button>
              <button
                type="button"
                aria-label={muted ? "Unmute video" : "Mute video"}
                onClick={toggleMute}
                className={cn(round, "size-9 hover:bg-white/15")}
              >
                {muted ? <VolumeX className="size-5" /> : <Volume2 className="size-5" />}
              </button>
              <span className="ml-1 text-xs tabular-nums text-white/90">
                {formatClock(time)} / {formatClock(duration)}
              </span>
              <span className="flex-1" />
              <div className="relative">
                <button
                  type="button"
                  aria-label={`Playback speed ${speed}x`}
                  aria-expanded={menu}
                  onClick={() => {
                    setMenu(!menu);
                    if (!usesMouse()) showForAWhile();
                  }}
                  className={cn(round, "h-9 gap-1 px-2 text-xs font-semibold tabular-nums hover:bg-white/15")}
                >
                  <span className="flex items-center gap-1">
                    <Settings2 className="size-4" />
                    {speed}x
                  </span>
                </button>
                {menu && (
                  <ul
                    role="menu"
                    aria-label="Playback speed"
                    className="absolute bottom-11 right-0 min-w-28 overflow-hidden rounded-xl bg-zinc-900/95 py-1 shadow-xl ring-1 ring-white/10 backdrop-blur-md"
                  >
                    {SPEEDS.map((value) => (
                      <li key={value} role="none">
                        <button
                          type="button"
                          role="menuitemradio"
                          aria-checked={value === speed}
                          onClick={() => chooseSpeed(value)}
                          className="flex w-full items-center justify-between gap-3 px-3 py-2 text-sm hover:bg-white/10"
                        >
                          {value === 1 ? "Normal" : `${value}x`}
                          {value === speed && <Check className="size-4" />}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <button
                type="button"
                aria-label={fullscreen ? "Exit full screen" : "Full screen"}
                onClick={toggleFullscreen}
                className={cn(round, "size-9 hover:bg-white/15")}
              >
                {fullscreen ? <Minimize2 className="size-5" /> : <Maximize2 className="size-5" />}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
