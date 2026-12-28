"use client";

import {
  Check,
  ChevronDown,
  LayoutGrid,
  Mic,
  MicOff,
  Phone,
  PhoneOff,
  SwitchCamera,
  UserPlus,
  Video,
  VideoOff,
  Volume2,
  X,
} from "lucide-react";
import { useEffect, useState } from "react";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { buildFeeds, pickMainFeed, SELF_FEED, type CallFeed } from "@/lib/call/callFeeds";
import {
  callTitle,
  canAddPeople,
  endReasonLabel,
  formatDuration,
  isWaitingOnLink,
  MAX_CALL_PEOPLE,
  type CallState,
} from "@/lib/call/callState";
import { useMediaDevices } from "@/hooks/useMediaDevices";
import { cn } from "@/lib/utils";

import AskingBanner from "./AskingBanner";
import { useCall } from "./callContext";
import { FeedTile, FeedView, MinimizedVideoCard, StreamElement } from "./CallFeeds";
import CallLinkShare from "./CallLinkShare";
import PeoplePicker from "./PeoplePicker";

function PeerAvatar({
  name,
  src,
  className,
  ring = false,
}: {
  name: string;
  src?: string;
  className?: string;
  ring?: boolean;
}) {
  return (
    <div className="relative">
      {ring && (
        <>
          <span className="absolute inset-0 animate-ping rounded-full bg-brand/30" />
          <span
            className="absolute -inset-3 animate-ping rounded-full bg-brand/15"
            style={{ animationDelay: "400ms" }}
          />
        </>
      )}
      <Avatar className={cn("relative size-28 border-4 border-white/10", className)}>
        <AvatarImage src={src} alt={name} className="object-cover" />
        <AvatarFallback className="bg-zinc-700 text-3xl font-semibold text-white">
          {name.slice(0, 2).toUpperCase()}
        </AvatarFallback>
      </Avatar>
    </div>
  );
}

function RoundButton({
  label,
  onClick,
  active = false,
  danger = false,
  accept = false,
  large = false,
  children,
}: {
  label: string;
  onClick: () => void;
  active?: boolean;
  danger?: boolean;
  accept?: boolean;
  large?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center gap-1.5">
      <button
        type="button"
        onClick={onClick}
        aria-label={label}
        aria-pressed={active || undefined}
        className={cn(
          "flex items-center justify-center rounded-full text-white shadow-lg transition-transform active:scale-95",
          large ? "size-16" : "size-14",
          danger && "bg-red-600 hover:bg-red-500",
          accept && "bg-green-600 hover:bg-green-500",
          !danger && !accept && (active ? "bg-white text-zinc-900" : "bg-white/15 hover:bg-white/25")
        )}
      >
        {children}
      </button>
      <span className="text-xs text-white/80">{label}</span>
    </div>
  );
}

function DeviceOption({
  label,
  selected,
  onSelect,
}: {
  label: string;
  selected: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      onClick={onSelect}
      className="flex w-full items-center justify-between gap-3 rounded-xl px-3 py-3 text-left text-sm hover:bg-white/10"
    >
      <span className="truncate">{label}</span>
      {selected && <Check size={16} className="shrink-0 text-green-400" />}
    </button>
  );
}

function statusText(state: CallState, seconds: number) {
  const others = Object.keys(state.participants).length;
  if (state.status !== "connecting" && isWaitingOnLink(state)) return "Waiting for people to join";
  switch (state.status) {
    case "outgoing":
      return state.call?.callId ? "Ringing…" : "Calling…";
    case "connecting":
      return "Connecting…";
    case "connected":
      return state.call?.chatType === "Group" && others > 0
        ? `${formatDuration(seconds)} · ${others + 1} in call`
        : formatDuration(seconds);
    default:
      return "";
  }
}

function useElapsedSeconds(connectedAt: number | null) {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    if (!connectedAt) return;
    const tick = () => setSeconds((Date.now() - connectedAt) / 1000);
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [connectedAt]);
  return connectedAt ? seconds : 0;
}

export default function CallOverlay() {
  const {
    state,
    localStream,
    remoteStreams,
    acceptCall,
    declineCall,
    endCall,
    toggleMute,
    toggleCamera,
    setMinimized,
    focusFeed,
    addPeople,
    cameraId,
    outputId,
    switchCamera,
    setOutputDevice,
    onOutputError,
  } = useCall();
  const seconds = useElapsedSeconds(state.connectedAt);
  const { status, call } = state;
  const [picking, setPicking] = useState<"camera" | "output" | null>(null);
  /** The call the "add people" panel was opened in, so it never carries over to the next one. */
  const [addingTo, setAddingTo] = useState<string | null>(null);
  const { cameras, outputs } = useMediaDevices(status !== "idle", localStream);
  const outputPicker = outputs.length > 1;
  // A speaker that was unplugged is gone from the list: fall back to the system's.
  const output = outputs.some((d) => d.deviceId === outputId) ? outputId : "";
  const cameraPicker = call?.callType === "video" && cameras.length > 1;

  if (status === "idle" || !call) return null;

  const isVideo = call.callType === "video";
  const kindLabel = isVideo ? "video call" : "voice call";
  const title = callTitle(state);
  const where = call.people
    ? call.others
      ? ` · with ${call.others} other${call.others === 1 ? "" : "s"}`
      : ""
    : call.chatType === "Group"
      ? " · Group"
      : "";

  const isGroup = call.chatType === "Group";
  const feeds = buildFeeds({
    participants: state.participants,
    ringing: state.ringing,
    remoteStreams,
    localStream,
    cameraOff: state.cameraOff,
    isVideo,
  });
  const selfFeed = feeds.find((feed) => feed.id === SELF_FEED);
  const others = feeds.filter((feed) => feed !== selfFeed);
  const focused = feeds.find((feed) => feed.id === state.focusedFeed);

  // Remote audio keeps playing whatever the UI is showing (full screen, minimized, or ended).
  const remoteAudio = (
    <>
      {Object.entries(remoteStreams).map(([id, stream]) => (
        <StreamElement key={id} stream={stream} kind="audio" sinkId={output} onSinkError={onOutputError} />
      ))}
    </>
  );

  if (status === "incoming") {
    return (
      <div
        role="alertdialog"
        aria-modal="true"
        aria-label={`Incoming ${kindLabel} from ${call.peer.name}`}
        className="fixed inset-0 z-100 flex items-center justify-center bg-black/80 p-4 backdrop-blur-md"
      >
        <div className="flex w-full max-w-sm flex-col items-center gap-8 rounded-3xl bg-zinc-900 px-6 py-10 text-white shadow-2xl ring-1 ring-white/10">
          <PeerAvatar name={call.peer.name} src={call.peer.avatar} ring />
          <div className="text-center">
            <h2 className="text-2xl font-semibold">{call.peer.name}</h2>
            <p className="mt-1 flex items-center justify-center gap-1.5 text-sm text-white/70">
              {isVideo ? <Video size={14} /> : <Phone size={14} />}
              Incoming {kindLabel}
              {where}
            </p>
          </div>
          <div className="flex items-center gap-12">
            <RoundButton label="Decline" danger large onClick={declineCall}>
              <PhoneOff size={26} />
            </RoundButton>
            <RoundButton label="Accept" accept large onClick={() => void acceptCall()}>
              {isVideo ? <Video size={26} /> : <Phone size={26} />}
            </RoundButton>
          </div>
        </div>
      </div>
    );
  }

  if (status === "ended") {
    return (
      <>
        {remoteAudio}
        <div
          role="status"
          className="fixed inset-x-0 bottom-24 z-100 mx-auto flex w-fit items-center gap-2 rounded-full bg-zinc-900 px-5 py-3 text-sm text-white shadow-xl ring-1 ring-white/10"
        >
          <PhoneOff size={16} className="text-red-400" />
          {endReasonLabel(state.endReason, call.direction)}
        </div>
      </>
    );
  }

  const minimizedFeed = isVideo ? pickMainFeed(feeds, state.focusedFeed) : null;
  if (state.minimized && minimizedFeed) {
    return (
      <>
        {remoteAudio}
        <AskingBanner />
        <MinimizedVideoCard
          feed={minimizedFeed}
          title={title}
          status={statusText(state, seconds)}
          onExpand={() => setMinimized(false)}
          onEnd={endCall}
        />
      </>
    );
  }

  if (state.minimized) {
    return (
      <>
        {remoteAudio}
        <AskingBanner />
        <div className="fixed bottom-20 right-3 z-100 flex items-center gap-3 rounded-full bg-zinc-900 py-2 pl-2 pr-3 text-white shadow-xl ring-1 ring-white/10">
          <button
            type="button"
            onClick={() => setMinimized(false)}
            aria-label="Return to call"
            className="flex items-center gap-3 text-left"
          >
            <Avatar className="size-10">
              <AvatarImage src={call.peer.avatar} alt="" className="object-cover" />
              <AvatarFallback className="bg-zinc-700 text-xs">
                {call.peer.name.slice(0, 2).toUpperCase()}
              </AvatarFallback>
            </Avatar>
            <span className="leading-tight">
              <span className="block max-w-[120px] truncate text-sm font-medium">
                {title}
              </span>
              <span className="block text-xs text-green-400">{statusText(state, seconds)}</span>
            </span>
          </button>
          <button
            type="button"
            onClick={endCall}
            aria-label="End call"
            className="flex size-9 items-center justify-center rounded-full bg-red-600"
          >
            <PhoneOff size={16} />
          </button>
        </div>
      </>
    );
  }

  // A group shows everyone in a grid until one feed is picked; that one then fills the space and the
  // rest move to a strip. Otherwise one feed fills the screen and the other sits in the corner.
  const showGroup = isGroup && others.length > 0;
  const groupFocus = showGroup ? focused : undefined;
  const selfIsMain = !showGroup && !!selfFeed && focused === selfFeed;
  const peerFeed: CallFeed = others[0] ?? {
    id: "",
    name: call.peer.name,
    avatar: call.peer.avatar,
    stream: null,
    hasVideo: false,
    connected: true, // still ringing: the header says so
  };
  const mainFeed = showGroup ? undefined : selfIsMain ? selfFeed : peerFeed;
  const cornerFeed = groupFocus ? undefined : selfIsMain ? peerFeed : selfFeed;
  const gridCols =
    others.length <= 1
      ? "grid-cols-1"
      : others.length <= 3
        ? "grid-cols-1 sm:grid-cols-2"
        : "grid-cols-2 sm:grid-cols-3";

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${title} ${kindLabel}`}
      className="fixed inset-0 z-100 flex flex-col bg-zinc-950 text-white"
    >
      {remoteAudio}
      {mainFeed?.hasVideo && <FeedView feed={mainFeed} large />}
      <div className="pointer-events-none absolute inset-0 bg-linear-to-b from-black/60 via-transparent to-black/70" />

      {/* Header */}
      <div className="relative flex items-center justify-between gap-2 px-4 pt-[max(1rem,env(safe-area-inset-top))]">
        <div className="flex w-22 shrink-0">
          <button
            type="button"
            onClick={() => setMinimized(true)}
            aria-label="Minimize call"
            className="rounded-full bg-white/10 p-2 hover:bg-white/20"
          >
            <ChevronDown size={22} />
          </button>
        </div>
        <div className="min-w-0 text-center">
          <p className="truncate text-base font-semibold">{title}</p>
          <p className="text-sm text-white/70" aria-live="polite">
            {statusText(state, seconds)}
          </p>
        </div>
        <div className="flex w-22 shrink-0 justify-end gap-2">
          {canAddPeople(state) && (
            <button
              type="button"
              onClick={() => setAddingTo(call.callId)}
              aria-label="Add people"
              className="rounded-full bg-white/10 p-2 hover:bg-white/20"
            >
              <UserPlus size={22} />
            </button>
          )}
          {groupFocus && (
            <button
              type="button"
              onClick={() => focusFeed(null)}
              aria-label="Show everyone"
              className="rounded-full bg-white/10 p-2 hover:bg-white/20"
            >
              <LayoutGrid size={22} />
            </button>
          )}
        </div>
      </div>

      {/* Body */}
      <div className="relative flex min-h-0 flex-1 items-center justify-center">
        {groupFocus ? (
          <div className="flex size-full min-h-0 flex-col gap-2 p-3">
            <FeedTile feed={groupFocus} large className="flex-1" avatarClassName="size-28" />
            <div className="flex shrink-0 gap-2 overflow-x-auto" role="group" aria-label="Other people">
              {feeds
                .filter((feed) => feed !== groupFocus)
                .map((feed) => (
                  <FeedTile
                    key={feed.id}
                    feed={feed}
                    onFocus={() => focusFeed(feed.id)}
                    className="h-32 w-24 shrink-0"
                  />
                ))}
            </div>
          </div>
        ) : showGroup ? (
          <div className={cn("grid size-full auto-rows-fr gap-2 p-3", gridCols)}>
            {others.map((feed) => (
              <FeedTile
                key={feed.id}
                feed={feed}
                large
                onFocus={isVideo ? () => focusFeed(feed.id) : undefined}
                avatarClassName="size-20 sm:size-24"
              />
            ))}
          </div>
        ) : isWaitingOnLink(state) && status !== "connecting" && !mainFeed?.hasVideo ? (
          <div className="w-full max-w-sm px-6">
            <CallLinkShare />
          </div>
        ) : (
          !mainFeed?.hasVideo &&
          (selfIsMain ? (
            <VideoOff size={48} className="text-white/60" aria-label="Your camera is off" />
          ) : (
            <PeerAvatar
              name={call.peer.name}
              src={call.peer.avatar}
              className="size-36"
              ring={status === "outgoing"}
            />
          ))
        )}
        {cornerFeed && (
          <FeedTile
            feed={cornerFeed}
            showName={false}
            onFocus={() => focusFeed(selfIsMain ? null : SELF_FEED)}
            className="absolute right-4 top-4 h-40 w-28 border border-white/20 bg-zinc-800 shadow-lg sm:h-48 sm:w-36"
          />
        )}
      </div>

      {/* Controls */}
      <div className="relative flex items-start justify-center gap-3 px-2 sm:gap-6 pb-[max(2rem,env(safe-area-inset-bottom))] pt-4">
        <RoundButton
          label={state.muted ? "Unmute" : "Mute"}
          active={state.muted}
          onClick={toggleMute}
        >
          {state.muted ? <MicOff size={22} /> : <Mic size={22} />}
        </RoundButton>
        {isVideo && (
          <RoundButton
            label={state.cameraOff ? "Camera on" : "Camera off"}
            active={state.cameraOff}
            onClick={toggleCamera}
          >
            {state.cameraOff ? <VideoOff size={22} /> : <Video size={22} />}
          </RoundButton>
        )}
        {cameraPicker && (
          <RoundButton label="Cameras" active={picking === "camera"} onClick={() => setPicking("camera")}>
            <SwitchCamera size={22} />
          </RoundButton>
        )}
        {outputPicker && (
          <RoundButton label="Sound" active={picking === "output"} onClick={() => setPicking("output")}>
            <Volume2 size={22} />
          </RoundButton>
        )}
        <RoundButton label="End" danger onClick={endCall}>
          <PhoneOff size={22} />
        </RoundButton>
      </div>

      {canAddPeople(state) && addingTo === call.callId && (
        <div className="absolute inset-0 z-10 flex items-end bg-black/50 sm:items-center" onClick={() => setAddingTo(null)}>
          <div
            role="group"
            aria-label="Add people"
            onClick={(e) => e.stopPropagation()}
            className="flex h-full w-full flex-col gap-3 bg-zinc-900 px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-[max(1rem,env(safe-area-inset-top))] sm:mx-auto sm:h-[70dvh] sm:max-w-md sm:rounded-3xl sm:ring-1 sm:ring-white/10"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold">Add people</h2>
              <button
                type="button"
                onClick={() => setAddingTo(null)}
                aria-label="Close"
                className="rounded-full bg-white/10 p-2 hover:bg-white/20"
              >
                <X size={20} />
              </button>
            </div>
            <CallLinkShare />
            <PeoplePicker
              max={MAX_CALL_PEOPLE - 1 - others.length}
              exclude={others.map((feed) => feed.id)}
              actions={(picked) => (
                <button
                  type="button"
                  disabled={picked.length === 0}
                  onClick={() => {
                    addPeople(picked);
                    setAddingTo(null);
                  }}
                  className="rounded-full bg-brand py-3 text-sm font-medium text-white hover:bg-tomatom disabled:opacity-40"
                >
                  Add to call
                </button>
              )}
            />
          </div>
        </div>
      )}

      <AskingBanner />

      {((picking === "camera" && cameraPicker) || (picking === "output" && outputPicker)) && (
        <div className="absolute inset-0 z-10 flex items-end bg-black/50" onClick={() => setPicking(null)}>
          <div
            role="group"
            aria-label={picking === "camera" ? "Choose a camera" : "Choose where to hear the call"}
            onClick={(e) => e.stopPropagation()}
            className="max-h-[75dvh] w-full overflow-y-auto rounded-t-3xl bg-zinc-900 px-3 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-4 ring-1 ring-white/10 sm:mx-auto sm:max-w-md"
          >
            {picking === "camera" ? (
              <div role="radiogroup" aria-label="Camera" className="mb-2">
                <p className="px-3 pb-1 text-xs font-medium uppercase tracking-wide text-white/50">Camera</p>
                {cameras.map((d, i) => (
                  <DeviceOption
                    key={d.deviceId || i}
                    label={d.label || `Camera ${i + 1}`}
                    selected={d.deviceId === cameraId}
                    onSelect={() => void switchCamera(d.deviceId)}
                  />
                ))}
              </div>
            ) : (
              <div role="radiogroup" aria-label="Hear the call on">
                <p className="px-3 pb-1 text-xs font-medium uppercase tracking-wide text-white/50">Hear the call on</p>
                {outputs.map((d, i) => (
                  <DeviceOption
                    key={d.deviceId || i}
                    label={d.label || (d.deviceId === "default" ? "Default" : `Speaker ${i + 1}`)}
                    selected={d.deviceId === (output || "default")}
                    onSelect={() => setOutputDevice(d.deviceId)}
                  />
                ))}
              </div>
            )}
            <button
              type="button"
              onClick={() => setPicking(null)}
              className="mt-3 w-full rounded-xl bg-white/10 py-3 text-sm font-medium hover:bg-white/20"
            >
              Done
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
