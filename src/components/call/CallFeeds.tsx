"use client";

import { Maximize2, PhoneOff, VideoOff } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { useDraggable } from "@/hooks/useDraggable";
import { SELF_FEED, showsWhole, type CallFeed } from "@/lib/call/callFeeds";
import { passedThreshold, type Point } from "@/lib/floatingPlacement";
import { cn } from "@/lib/utils";

const CARD_POSITION_KEY = "velo:call-card-position";

export function StreamElement({
  stream,
  kind,
  muted = false,
  className,
  sinkId,
  onSinkError,
}: {
  stream: MediaStream | null;
  kind: "audio" | "video";
  muted?: boolean;
  className?: string;
  /** Speaker to play through ("" = default). Only meaningful for audio. */
  sinkId?: string;
  onSinkError?: () => void;
}) {
  const ref = useRef<HTMLMediaElement>(null);
  useEffect(() => {
    const el = ref.current as (HTMLMediaElement & { setSinkId?: (id: string) => Promise<void> }) | null;
    if (!el?.setSinkId || sinkId === undefined) return;
    let stale = false;
    el.setSinkId(sinkId).catch(() => {
      if (!stale && sinkId) onSinkError?.();
    });
    return () => {
      stale = true;
    };
  }, [sinkId, onSinkError]);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.srcObject = stream;
    if (stream) el.play().catch(() => undefined); // autoplay can be blocked until interaction
  }, [stream]);

  return kind === "video" ? (
    <video
      ref={ref as React.RefObject<HTMLVideoElement>}
      autoPlay
      playsInline
      muted={muted}
      className={className}
    />
  ) : (
    <audio ref={ref as React.RefObject<HTMLAudioElement>} autoPlay muted={muted} />
  );
}

/** A large picture: fills its parent, unless that would crop too much of it (`showsWhole`). */
function LargeVideo({ stream, className }: { stream: MediaStream | null; className?: string }) {
  const boxRef = useRef<HTMLDivElement>(null);
  const [whole, setWhole] = useState(false);
  useEffect(() => {
    const box = boxRef.current;
    const video = box?.querySelector("video");
    if (!box || !video) return;
    const measure = () =>
      setWhole(
        showsWhole(
          { width: video.videoWidth, height: video.videoHeight },
          { width: box.clientWidth, height: box.clientHeight }
        )
      );
    video.addEventListener("resize", measure); // the picture's own shape: first frame, or the phone was turned
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(box);
    return () => {
      video.removeEventListener("resize", measure);
      observer?.disconnect();
    };
  }, []);
  return (
    <div ref={boxRef} className="absolute inset-0">
      <StreamElement
        stream={stream}
        kind="video"
        muted
        className={cn("size-full", whole ? "object-contain" : "object-cover", className)}
      />
    </div>
  );
}

/**
 * Fills its (positioned) parent with a feed: the video, or who it is when there is no video.
 * Always silent; the call's sound is played separately. Our own picture is mirrored.
 * `large` is for the main picture and the grid; small tiles always fill.
 */
export function FeedView({
  feed,
  large = false,
  avatarClassName,
}: {
  feed: CallFeed;
  large?: boolean;
  avatarClassName?: string;
}) {
  if (feed.hasVideo && large) {
    return (
      <LargeVideo
        key={feed.id}
        stream={feed.stream}
        className={feed.id === SELF_FEED ? "-scale-x-100" : undefined}
      />
    );
  }
  if (feed.hasVideo) {
    return (
      <StreamElement
        key={feed.id}
        stream={feed.stream}
        kind="video"
        muted
        className={cn(
          "absolute inset-0 size-full object-cover",
          feed.id === SELF_FEED && "-scale-x-100"
        )}
      />
    );
  }
  return (
    <span className="absolute inset-0 flex items-center justify-center text-white/60">
      {feed.id === SELF_FEED ? (
        <VideoOff size={24} />
      ) : (
        <Avatar className={cn("size-14 border-2 border-white/10", avatarClassName)}>
          <AvatarImage src={feed.avatar} alt="" className="object-cover" />
          <AvatarFallback className="bg-zinc-700 text-xl font-semibold text-white">
            {feed.name.slice(0, 2).toUpperCase()}
          </AvatarFallback>
        </Avatar>
      )}
    </span>
  );
}

/** A feed in the grid, the strip or the corner. With `onFocus`, tapping it makes it the main picture. */
export function FeedTile({
  feed,
  onFocus,
  large,
  showName = true,
  className,
  avatarClassName,
}: {
  feed: CallFeed;
  onFocus?: () => void;
  large?: boolean;
  showName?: boolean;
  className?: string;
  avatarClassName?: string;
}) {
  const classes = cn("relative min-h-0 overflow-hidden rounded-2xl bg-zinc-800/90", className);
  const content = (
    <>
      <FeedView feed={feed} large={large} avatarClassName={avatarClassName} />
      {showName && (
        <span className="absolute bottom-2 left-2 max-w-[80%] truncate rounded-full bg-black/55 px-2.5 py-1 text-xs">
          {feed.name}
        </span>
      )}
      {!feed.connected && (
        <span className="absolute left-2 top-2 rounded-full bg-black/55 px-2.5 py-1 text-xs text-white/80">
          {feed.ringing ? "Ringing…" : "Connecting…"}
        </span>
      )}
    </>
  );
  if (!onFocus || feed.ringing) return <div className={classes}>{content}</div>;
  return (
    <button
      type="button"
      onClick={onFocus}
      aria-label={feed.id === SELF_FEED ? "Focus on your video" : `Focus on ${feed.name}`}
      className={cn(
        classes,
        "focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-white"
      )}
    >
      {content}
    </button>
  );
}

/**
 * A minimized video call: a small card that keeps showing the picture. Drag it anywhere (or use the
 * arrow keys while it is focused); tap it to go back to the call.
 */
export function MinimizedVideoCard({
  feed,
  title,
  status,
  onExpand,
  onEnd,
}: {
  feed: CallFeed;
  title: string;
  status: string;
  onExpand: () => void;
  onEnd: () => void;
}) {
  const { ref, position, dragging, dragProps, handleProps } =
    useDraggable<HTMLDivElement>(CARD_POSITION_KEY);
  const pressedAt = useRef<Point | null>(null);

  return (
    <div
      ref={ref}
      role="group"
      aria-label={`Ongoing video call with ${title}`}
      {...dragProps}
      style={position ? { left: position.x, top: position.y, right: "auto", bottom: "auto" } : undefined}
      className={cn(
        "fixed bottom-20 right-3 z-100 h-48 w-32 touch-none select-none overflow-hidden rounded-2xl bg-zinc-900 text-white shadow-xl ring-1 ring-white/15 sm:h-60 sm:w-40",
        dragging && "cursor-grabbing"
      )}
    >
      <FeedView feed={feed} />
      <span className="pointer-events-none absolute inset-0 bg-linear-to-b from-black/50 via-transparent to-black/75" />
      {/* The whole card is the button and the drag handle, so a press that moved is not a tap. */}
      <button
        type="button"
        {...handleProps}
        onPointerDown={(e) => {
          pressedAt.current = { x: e.clientX, y: e.clientY };
        }}
        onClick={(e) => {
          const from = pressedAt.current;
          pressedAt.current = null;
          // `detail` is 0 for a click made with the keyboard, which has no position.
          if (e.detail > 0 && from && passedThreshold(from, { x: e.clientX, y: e.clientY })) return;
          onExpand();
        }}
        aria-label="Return to call"
        className="absolute inset-0 rounded-2xl focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-white"
      >
        <Maximize2 size={16} className="absolute right-2.5 top-2.5 text-white/90" aria-hidden />
        <span className="absolute bottom-2.5 left-2.5 right-12 text-left leading-tight">
          <span className="block truncate text-xs font-medium">{title}</span>
          <span className="block truncate text-[11px] text-green-400">{status}</span>
        </span>
      </button>
      <button
        type="button"
        onClick={onEnd}
        aria-label="End call"
        className="absolute bottom-2 right-2 flex size-9 items-center justify-center rounded-full bg-red-600 hover:bg-red-500"
      >
        <PhoneOff size={16} />
      </button>
    </div>
  );
}
