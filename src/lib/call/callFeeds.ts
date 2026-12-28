import type { CallParticipant, CallPerson } from "./callState";

/** Id of our own camera feed, wherever a feed id is expected. Never a user id. */
export const SELF_FEED = "self";

/** One picture in a call: a person, and their video when they have one to show. */
export interface CallFeed {
  id: string;
  name: string;
  avatar?: string;
  stream: MediaStream | null;
  hasVideo: boolean;
  /** Media connection is up (always true for ourselves). */
  connected: boolean;
  /** Hasn't answered yet. */
  ringing?: boolean;
}

/** Everyone else in the call, then ourselves when our camera is part of it. */
export function buildFeeds({
  participants,
  ringing = [],
  remoteStreams,
  localStream,
  cameraOff,
  isVideo,
}: {
  participants: Record<string, CallParticipant>;
  ringing?: CallPerson[];
  remoteStreams: Record<string, MediaStream>;
  localStream: MediaStream | null;
  cameraOff: boolean;
  isVideo: boolean;
}): CallFeed[] {
  const feeds: CallFeed[] = Object.entries(participants).map(([id, person]) => {
    const stream = remoteStreams[id] ?? null;
    return {
      id,
      name: person.name,
      avatar: person.avatar,
      stream,
      hasVideo: isVideo && !person.cameraOff && !!stream && stream.getVideoTracks().length > 0,
      connected: person.connected,
    };
  });
  for (const person of ringing) {
    if (person.id in participants) continue;
    feeds.push({ ...person, stream: null, hasVideo: false, connected: false, ringing: true });
  }
  if (isVideo && localStream) {
    feeds.push({
      id: SELF_FEED,
      name: "You",
      stream: localStream,
      hasVideo: !cameraOff,
      connected: true,
    });
  }
  return feeds;
}

/**
 * The feed to show when there is room for only one: the one the user picked, else someone whose
 * video is on, else anyone. Our own feed is only the answer when picked or when nobody else is there.
 */
export function pickMainFeed(feeds: CallFeed[], focusedId: string | null): CallFeed | null {
  const others = feeds.filter((feed) => feed.id !== SELF_FEED);
  return (
    feeds.find((feed) => feed.id === focusedId) ??
    others.find((feed) => feed.hasVideo) ??
    others[0] ??
    feeds[0] ??
    null
  );
}

export interface Size {
  width: number;
  height: number;
}

/** Filling a box crops the picture; below this visible share it is shown whole, with bars, instead. */
const MIN_VISIBLE = 0.6;

/** Whether filling `box` would crop too much of `picture`: a phone's tall picture in a wide window, or the reverse. */
export function showsWhole(picture: Size, box: Size): boolean {
  if (!picture.width || !picture.height || !box.width || !box.height) return false;
  const ratio = picture.width / picture.height / (box.width / box.height);
  return Math.min(ratio, 1 / ratio) < MIN_VISIBLE;
}
