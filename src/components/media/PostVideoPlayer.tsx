"use client";

import {
  Check,
  Gauge,
  Loader2,
  Maximize,
  Minimize,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Volume1,
  Volume2,
  VolumeX,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import { Scrubber } from "@/components/media/Scrubber";
import { cn } from "@/lib/utils";
import { canAutoplayVideo } from "@/lib/videoAutoplay";
import { formatClock } from "@/lib/voiceNote";

const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2];
const HIDE_AFTER_MS = 2500;
const SKIP_SECONDS = 10;

// One video plays at a time: starting one pauses the last. A video someone chose to play is never
// interrupted by one that only started itself.
let current: HTMLVideoElement | null = null;
let currentChosen = false;
const AUTOPLAY_RATIO = 0.6;

/** A fine pointer that can hover (a mouse), as opposed to a finger. */
const usesMouse = () =>
  typeof window !== "undefined" && window.matchMedia?.("(hover: hover) and (pointer: fine)").matches;

type WebkitDocument = Document & { webkitFullscreenElement?: Element | null; webkitExitFullscreen?: () => void };
type WebkitFrame = HTMLElement & { webkitRequestFullscreen?: () => void };
type WebkitVideo = HTMLVideoElement & { webkitEnterFullscreen?: () => void };

const fullscreenElement = () => {
  const doc = document as WebkitDocument;
  return doc.fullscreenElement ?? doc.webkitFullscreenElement ?? null;
};

/** The length of the video. Safari can report Infinity until enough has loaded; fall back to what is seekable. */
function readDuration(video: HTMLVideoElement): number {
  if (Number.isFinite(video.duration) && video.duration > 0) return video.duration;
  const { seekable } = video;
  return seekable.length ? seekable.end(seekable.length - 1) : 0;
}

function readBuffered(video: HTMLVideoElement): number {
  const { buffered, currentTime } = video;
  for (let i = 0; i < buffered.length; i++) {
    if (buffered.start(i) <= currentTime && currentTime <= buffered.end(i)) return buffered.end(i);
  }
  return buffered.length ? buffered.end(buffered.length - 1) : 0;
}

const iconButton =
  "grid size-9 shrink-0 place-items-center rounded-full text-white outline-hidden transition-colors hover:bg-white/15 focus-visible:ring-2 focus-visible:ring-white/70";

/**
 * The video in a post (feed, post page, photo viewer).
 *
 * With a mouse: a click plays or pauses, a double click goes full screen, the controls show on hover
 * and while paused, and the keyboard works (Space/K, J/L or the arrows to skip, M, F, 0 to 9).
 * On a touch screen: a tap shows or hides the controls (they fade while playing), with big
 * back/play/forward buttons in the middle; full screen is the phone's own.
 * `compact` (profile grid tiles) keeps only play and mute. `fit="contain"` shows the whole video
 * (post viewer) instead of filling the box.
 */
export function PostVideoPlayer({
  src,
  inlinePlayback = true,
  hasDots = false,
  compact = false,
  fit = "cover",
  isTap = () => true,
  onRatio,
}: {
  src: string;
  inlinePlayback?: boolean;
  hasDots?: boolean;
  compact?: boolean;
  fit?: "cover" | "contain";
  isTap?: () => boolean;
  onRatio?: (ratio: number) => void;
}) {
  const frameRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastPointer = useRef<string | null>(null);
  const resumeAfterScrub = useRef(false);
  // Paused by hand: don't start it again by itself until it has left the screen.
  const pausedByHand = useRef(false);
  const [playing, setPlaying] = useState(false);
  const [ended, setEnded] = useState(false);
  const [muted, setMuted] = useState(true);
  const [volume, setVolume] = useState(1);
  const [started, setStarted] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [buffered, setBuffered] = useState(0);
  const [speed, setSpeed] = useState(1);
  const [menu, setMenu] = useState(false);
  const [shown, setShown] = useState(false);
  const [touchUI, setTouchUI] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);

  useEffect(() => {
    const onChange = () => setFullscreen(fullscreenElement() === frameRef.current);
    document.addEventListener("fullscreenchange", onChange);
    document.addEventListener("webkitfullscreenchange", onChange);
    return () => {
      document.removeEventListener("fullscreenchange", onChange);
      document.removeEventListener("webkitfullscreenchange", onChange);
    };
  }, []);

  // Stop when scrolled away; start muted when mostly on screen, if the autoplay setting allows.
  useEffect(() => {
    const frame = frameRef.current;
    if (!frame || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        const video = videoRef.current;
        if (!video) return;
        if (entry.intersectionRatio < 0.25) {
          if (fullscreenElement() !== frame) video.pause();
          pausedByHand.current = false;
          return;
        }
        if (
          entry.intersectionRatio >= AUTOPLAY_RATIO &&
          !compact &&
          video.paused &&
          !video.ended &&
          !pausedByHand.current &&
          !(current && current !== video && !current.paused && currentChosen) &&
          canAutoplayVideo()
        ) {
          if (current && current !== video) current.pause();
          current = video;
          currentChosen = false;
          video.muted = true;
          setMuted(true);
          video.play().catch(() => {});
        }
      },
      { threshold: [0, 0.25, AUTOPLAY_RATIO, 1] }
    );
    observer.observe(frame);
    return () => observer.disconnect();
  }, [compact]);

  useEffect(() => {
    if (!menu) return;
    const close = (event: PointerEvent) => {
      if (!(event.target as Element | null)?.closest?.("[data-speed-menu]")) setMenu(false);
    };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [menu]);

  useEffect(
    () => () => {
      if (hideTimer.current) clearTimeout(hideTimer.current);
      if (current === videoRef.current) current = null;
    },
    []
  );

  const showForAWhile = useCallback(() => {
    setShown(true);
    if (hideTimer.current) clearTimeout(hideTimer.current);
    hideTimer.current = setTimeout(() => {
      setShown(false);
      setMenu(false);
    }, HIDE_AFTER_MS);
  }, []);

  const hide = () => {
    if (hideTimer.current) clearTimeout(hideTimer.current);
    setShown(false);
    setMenu(false);
  };

  const play = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    if (video.ended) video.currentTime = 0;
    // The first explicit play carries sound intent; later toggles keep the chosen mute state.
    if (!started) {
      video.muted = false;
      setMuted(false);
      setStarted(true);
    }
    if (current && current !== video) current.pause();
    current = video;
    currentChosen = true;
    pausedByHand.current = false;
    video.play().catch(() => {});
  }, [started]);

  const togglePlay = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) play();
    else if (!started) {
      // It started by itself, muted: the first press turns the sound on instead of stopping it.
      video.muted = false;
      setMuted(false);
      setStarted(true);
      currentChosen = true;
    } else {
      pausedByHand.current = true;
      video.pause();
    }
  }, [play, started]);

  const seekTo = (seconds: number) => {
    const video = videoRef.current;
    if (!video) return;
    const end = readDuration(video);
    video.currentTime = Math.max(0, end ? Math.min(end, seconds) : seconds);
    setTime(video.currentTime);
    setEnded(false);
  };
  const skip = (seconds: number) => {
    seekTo((videoRef.current?.currentTime ?? 0) + seconds);
    if (touchUI) showForAWhile();
  };

  const setLevel = (level: number) => {
    const video = videoRef.current;
    if (!video) return;
    video.volume = level;
    video.muted = level === 0;
    setVolume(level);
    setMuted(level === 0);
  };
  const toggleMute = () => {
    const video = videoRef.current;
    if (!video) return;
    if (video.muted && video.volume === 0) setLevel(1);
    else {
      video.muted = !video.muted;
      setMuted(video.muted);
    }
  };

  const toggleFullscreen = () => {
    const frame = frameRef.current as WebkitFrame | null;
    const video = videoRef.current as WebkitVideo | null;
    if (!frame || !video) return;
    const doc = document as WebkitDocument;
    if (fullscreenElement()) {
      if (doc.exitFullscreen) void doc.exitFullscreen().catch(() => {});
      else doc.webkitExitFullscreen?.();
    } else if (frame.requestFullscreen) {
      void frame.requestFullscreen().catch(() => video.webkitEnterFullscreen?.());
    } else if (frame.webkitRequestFullscreen) {
      frame.webkitRequestFullscreen();
    } else {
      // iPhone Safari only full-screens the video element itself, with its own controls.
      video.webkitEnterFullscreen?.();
    }
  };

  const chooseSpeed = (value: number) => {
    if (videoRef.current) videoRef.current.playbackRate = value;
    setSpeed(value);
    setMenu(false);
  };

  const onVideoClick = () => {
    if (!inlinePlayback || !isTap()) return;
    const mouse = lastPointer.current ? lastPointer.current === "mouse" : usesMouse();
    if (mouse || compact) togglePlay();
    else if (shown && playing) hide();
    else showForAWhile();
  };

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (compact || event.target !== event.currentTarget) return;
    const video = videoRef.current;
    const keys: Record<string, () => void> = {
      " ": togglePlay,
      k: togglePlay,
      j: () => skip(-SKIP_SECONDS),
      l: () => skip(SKIP_SECONDS),
      ArrowLeft: () => skip(-5),
      ArrowRight: () => skip(5),
      ArrowUp: () => setLevel(Math.min(1, volume + 0.1)),
      ArrowDown: () => setLevel(Math.max(0, volume - 0.1)),
      m: toggleMute,
      f: toggleFullscreen,
    };
    let action = keys[event.key];
    if (!action && /^[0-9]$/.test(event.key) && video) {
      action = () => seekTo((readDuration(video) * Number(event.key)) / 10);
    }
    if (!action) return;
    event.preventDefault();
    action();
  };

  const visible = !playing || shown || menu;
  const contain = fit === "contain";
  const VolumeIcon = muted || volume === 0 ? VolumeX : volume < 0.5 ? Volume1 : Volume2;
  const CenterIcon = ended ? RotateCcw : playing ? Pause : Play;
  const showCenter = compact ? !playing : touchUI ? visible : !playing;
  const timeText = duration ? `${formatClock(time)} / ${formatClock(duration)}` : formatClock(time);

  return (
    <div
      ref={frameRef}
      tabIndex={compact ? -1 : 0}
      onKeyDown={onKeyDown}
      onPointerDown={(event) => {
        lastPointer.current = event.pointerType;
        const touch = event.pointerType !== "mouse";
        if (touch !== touchUI) setTouchUI(touch);
      }}
      onPointerMove={(event) => {
        if (event.pointerType === "mouse" && playing) showForAWhile();
      }}
      onPointerLeave={(event) => {
        if (event.pointerType === "mouse") hide();
      }}
      className={cn(
        "group/frame relative overflow-hidden outline-hidden focus-visible:ring-2 focus-visible:ring-brand/70",
        contain ? "inline-flex max-h-full max-w-full" : "size-full",
        fullscreen && "flex size-full items-center justify-center bg-black",
        playing && !visible && "cursor-none"
      )}
    >
      <video
        ref={videoRef}
        src={src}
        className={cn(
          "block",
          fullscreen
            ? "size-full object-contain"
            : contain
              ? "max-h-[calc(100dvh-200px)] max-w-full object-contain"
              : "size-full object-cover",
          inlinePlayback && "cursor-pointer"
        )}
        playsInline
        preload="metadata"
        muted={muted}
        onClick={onVideoClick}
        onDoubleClick={() => {
          if (inlinePlayback && !compact && lastPointer.current === "mouse") toggleFullscreen();
        }}
        onPlay={() => {
          setPlaying(true);
          setEnded(false);
        }}
        onPause={() => setPlaying(false)}
        onEnded={() => {
          setPlaying(false);
          setEnded(true);
        }}
        onWaiting={() => setWaiting(true)}
        onPlaying={() => setWaiting(false)}
        onCanPlay={() => setWaiting(false)}
        onTimeUpdate={(e) => {
          setTime(e.currentTarget.currentTime);
          if (!duration) setDuration(readDuration(e.currentTarget));
        }}
        onProgress={(e) => setBuffered(readBuffered(e.currentTarget))}
        onDurationChange={(e) => setDuration(readDuration(e.currentTarget))}
        onLoadedMetadata={(e) => {
          const video = e.currentTarget;
          setDuration(readDuration(video));
          if (video.videoWidth && video.videoHeight) {
            onRatio?.(Math.min(1.91, Math.max(0.8, video.videoWidth / video.videoHeight)));
          }
        }}
      />

      <div className="pointer-events-none absolute inset-0 z-10">
        {/* Middle: one big play button with a mouse; back, play and forward on a touch screen. */}
        <div
          className={cn(
            "absolute inset-0 flex items-center justify-center gap-8 transition-opacity duration-200",
            showCenter ? "opacity-100" : "opacity-0"
          )}
        >
          {touchUI && !compact && (
            <button
              type="button"
              aria-label={`Back ${SKIP_SECONDS} seconds`}
              tabIndex={showCenter ? 0 : -1}
              onClick={(e) => {
                e.stopPropagation();
                skip(-SKIP_SECONDS);
              }}
              className={cn(iconButton, "size-11 bg-black/40 backdrop-blur-md", showCenter && "pointer-events-auto")}
            >
              <RotateCcw className="size-5" />
            </button>
          )}
          {waiting && playing ? (
            <Loader2 className="size-10 animate-spin text-white drop-shadow-md" aria-label="Loading" />
          ) : (
            <button
              type="button"
              aria-label={ended ? "Replay video" : playing ? "Pause video" : "Play video"}
              tabIndex={showCenter ? 0 : -1}
              onClick={(e) => {
                e.stopPropagation();
                if (isTap()) togglePlay();
                if (touchUI && !compact) showForAWhile();
              }}
              className={cn(
                "grid place-items-center rounded-full bg-black/50 text-white shadow-lg ring-1 ring-white/15 backdrop-blur-md transition-transform duration-150 hover:scale-105 active:scale-95",
                compact ? "size-11" : "size-16",
                showCenter && "pointer-events-auto"
              )}
            >
              <CenterIcon className={cn(compact ? "size-5" : "size-7", CenterIcon === Play && "translate-x-0.5 fill-current")} />
            </button>
          )}
          {touchUI && !compact && (
            <button
              type="button"
              aria-label={`Forward ${SKIP_SECONDS} seconds`}
              tabIndex={showCenter ? 0 : -1}
              onClick={(e) => {
                e.stopPropagation();
                skip(SKIP_SECONDS);
              }}
              className={cn(iconButton, "size-11 bg-black/40 backdrop-blur-md", showCenter && "pointer-events-auto")}
            >
              <RotateCw className="size-5" />
            </button>
          )}
        </div>

        {compact ? (
          <button
            type="button"
            aria-label={muted ? "Unmute video" : "Mute video"}
            onClick={(e) => {
              e.stopPropagation();
              toggleMute();
            }}
            className={cn(iconButton, "pointer-events-auto absolute right-2 top-2 size-8 bg-black/45 backdrop-blur-md hover:bg-black/60")}
          >
            {muted ? <VolumeX className="size-4" /> : <Volume2 className="size-4" />}
          </button>
        ) : (
          <div
            onClick={(e) => e.stopPropagation()}
            onPointerDown={() => {
              if (touchUI) showForAWhile();
            }}
            className={cn(
              "absolute inset-x-0 bottom-0 bg-linear-to-t from-black/80 via-black/40 to-transparent px-2.5 pt-10 transition-opacity duration-200",
              hasDots ? "pb-5" : "pb-1.5",
              visible
                ? "pointer-events-auto opacity-100"
                : // Keyboard focus keeps them up; a clicked button keeping focus must not.
                "opacity-0 has-focus-visible:pointer-events-auto has-focus-visible:opacity-100"
            )}
          >
            <Scrubber
              label="Seek video"
              value={time}
              max={duration}
              buffered={buffered}
              valueText={timeText}
              preview={formatClock}
              onChange={seekTo}
              onScrubStart={() => {
                const video = videoRef.current;
                resumeAfterScrub.current = Boolean(video && !video.paused);
                video?.pause();
              }}
              onScrubEnd={() => {
                if (resumeAfterScrub.current) play();
                resumeAfterScrub.current = false;
              }}
              className="mx-1"
            />
            <div className="flex items-center gap-0.5 text-white">
              <button
                type="button"
                aria-label={playing ? "Pause video" : "Play video"}
                onClick={togglePlay}
                className={iconButton}
              >
                {playing ? <Pause className="size-5 fill-current" /> : <Play className="size-5 translate-x-px fill-current" />}
              </button>
              <div className="group/volume flex items-center">
                <button
                  type="button"
                  aria-label={muted ? "Unmute video" : "Mute video"}
                  onClick={toggleMute}
                  className={iconButton}
                >
                  <VolumeIcon className="size-5" />
                </button>
                {/* Phones set the volume with their buttons, so the slider is for a mouse only. */}
                {!touchUI && (
                  <div className="w-0 overflow-hidden transition-[width] duration-200 group-hover/volume:w-20 group-focus-within/volume:w-20">
                    <Scrubber
                      label="Volume"
                      value={muted ? 0 : volume}
                      max={1}
                      step={0.1}
                      valueText={`${Math.round((muted ? 0 : volume) * 100)}%`}
                      onChange={setLevel}
                      className="mx-2 w-16"
                    />
                  </div>
                )}
              </div>
              <span className="ml-1.5 select-none whitespace-nowrap text-xs font-medium tabular-nums text-white/90">
                {timeText}
              </span>
              <span className="flex-1" />
              <div className="relative" data-speed-menu>
                <button
                  type="button"
                  aria-label={`Playback speed ${speed}x`}
                  aria-haspopup="menu"
                  aria-expanded={menu}
                  onClick={() => setMenu(!menu)}
                  className={cn(iconButton, "w-auto gap-1 px-2 text-xs font-semibold tabular-nums")}
                >
                  <span className="flex items-center gap-1">
                    <Gauge className="size-4" />
                    {speed === 1 ? "1x" : `${speed}x`}
                  </span>
                </button>
                {menu && (
                  <div
                    role="menu"
                    aria-label="Playback speed"
                    className="absolute bottom-11 right-0 w-36 overflow-hidden rounded-xl bg-zinc-900/95 py-1 text-white shadow-2xl ring-1 ring-white/10 backdrop-blur-md"
                  >
                    <p className="px-3 pb-1 pt-1.5 text-[11px] font-medium uppercase tracking-wide text-white/50">Speed</p>
                    {SPEEDS.map((value) => (
                      <button
                        key={value}
                        type="button"
                        role="menuitemradio"
                        aria-checked={value === speed}
                        onClick={() => chooseSpeed(value)}
                        className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-white/10"
                      >
                        {value === 1 ? "Normal" : `${value}x`}
                        {value === speed && <Check className="size-4 text-brand" />}
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <button
                type="button"
                aria-label={fullscreen ? "Exit full screen" : "Full screen"}
                onClick={toggleFullscreen}
                className={iconButton}
              >
                {fullscreen ? <Minimize className="size-5" /> : <Maximize className="size-5" />}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
