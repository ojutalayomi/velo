import { getPlaybackRate, subscribePlaybackRate } from "@/hooks/usePlaybackRate";
import { SUSPENDED_EVENT } from "@/lib/suspendedEvent";

/*
 * The app's one audio player. A single <audio> element that is never part of a page, so it keeps
 * playing while the person moves around the app and while the tab is in the background or the
 * screen is locked. Every player on screen (a voice note, a post's audio) is a remote control for it.
 * That also means only one thing plays at a time.
 *
 * It tells the browser what is playing (Media Session), so lock screens and headsets can pause,
 * seek and show the title.
 */
export interface AudioTrack {
  /** Which player owns it: the file's link. Players with the same id show the same state. */
  id: string;
  /** What to load: the link, or its offline copy. */
  src: string;
  title: string;
  /** Stops when the player that started it goes away, and gets no mini player or lock-screen entry (view once, a preview). */
  ephemeral?: boolean;
  onError?: () => void;
}

interface AudioState {
  track: AudioTrack | null;
  playing: boolean;
  time: number;
  duration: number;
}

const IDLE: AudioState = { track: null, playing: false, time: 0, duration: 0 };
let state: AudioState = IDLE;
let audio: HTMLAudioElement | null = null;
const listeners = new Set<() => void>();

function set(next: Partial<AudioState>) {
  state = { ...state, ...next };
  listeners.forEach((listener) => listener());
}

export const subscribeAudio = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export const getAudioTrack = () => state.track;
/** This id is the loaded track (playing or paused). */
export const isTrackLoaded = (id: string) => state.track?.id === id;
export const isTrackPlaying = (id: string) => state.track?.id === id && state.playing;
export const trackTime = (id: string) => (state.track?.id === id ? state.time : 0);
export const trackDuration = (id: string) => (state.track?.id === id ? state.duration : 0);
export const getAudioPlaying = () => state.playing;
export const getAudioTime = () => state.time;
export const getAudioDuration = () => state.duration;
export const getAudioTitle = () => (state.track && !state.track.ephemeral ? state.track.title : "");

function session(): MediaSession | null {
  return typeof navigator !== "undefined" && "mediaSession" in navigator ? navigator.mediaSession : null;
}

function updateSession() {
  const media = session();
  if (!media || !audio) return;
  const track = state.track;
  if (!track || track.ephemeral) {
    media.metadata = null;
    media.playbackState = "none";
    return;
  }
  if (typeof MediaMetadata !== "undefined") {
    media.metadata = new MediaMetadata({ title: track.title, artist: "OyaGist", artwork: [{ src: "/web-app-manifest-512x512.png", sizes: "512x512", type: "image/png" }] });
  }
  media.playbackState = state.playing ? "playing" : "paused";
}

function updatePosition() {
  const media = session();
  if (!media || !audio || !state.track || state.track.ephemeral || !Number.isFinite(audio.duration) || audio.duration <= 0) return;
  try {
    media.setPositionState({ duration: audio.duration, position: Math.min(audio.currentTime, audio.duration), playbackRate: audio.playbackRate || 1 });
  } catch {
    /* some browsers reject odd values; the lock screen just shows no position */
  }
}

function applyRate() {
  if (!audio) return;
  const rate = getPlaybackRate();
  audio.defaultPlaybackRate = rate;
  if (audio.playbackRate !== rate) audio.playbackRate = rate;
}

function element(): HTMLAudioElement {
  if (audio) return audio;
  const a = new Audio();
  audio = a;
  a.preload = "metadata";

  a.addEventListener("play", () => {
    applyRate();
    set({ playing: true });
    updateSession();
  });
  a.addEventListener("pause", () => {
    set({ playing: false });
    updateSession();
  });
  a.addEventListener("ended", () => {
    set({ playing: false, time: 0 });
    updateSession();
  });
  a.addEventListener("timeupdate", () => {
    // Keep a playing clip in step with a speed change made anywhere.
    if (a.playbackRate !== getPlaybackRate()) applyRate();
    set({ time: a.currentTime });
    updatePosition();
  });
  const onLength = () => {
    applyRate();
    if (Number.isFinite(a.duration)) set({ duration: a.duration });
    updatePosition();
  };
  a.addEventListener("loadedmetadata", onLength);
  a.addEventListener("durationchange", onLength);
  a.addEventListener("error", () => {
    const failed = state.track;
    set({ playing: false });
    failed?.onError?.();
  });

  subscribePlaybackRate(applyRate);
  if (typeof window !== "undefined") window.addEventListener(SUSPENDED_EVENT, stopAudio);

  const media = session();
  if (media) {
    const handlers: [MediaSessionAction, MediaSessionActionHandler][] = [
      ["play", () => void a.play().catch(() => {})],
      ["pause", () => a.pause()],
      ["stop", () => stopAudio()],
      ["seekbackward", (details) => seekAudio(Math.max(0, a.currentTime - (details.seekOffset ?? 10)))],
      ["seekforward", (details) => seekAudio(Math.min(a.duration || Infinity, a.currentTime + (details.seekOffset ?? 10)))],
      ["seekto", (details) => typeof details.seekTime === "number" && seekAudio(details.seekTime)],
    ];
    for (const [action, handler] of handlers) {
      try {
        media.setActionHandler(action, handler);
      } catch {
        /* this browser doesn't support that action */
      }
    }
  }
  return a;
}

/** Starts a track, or resumes it if it is the one already loaded. Anything else playing stops. */
export function playTrack(track: AudioTrack) {
  const a = element();
  if (state.track?.id === track.id) {
    if (a.paused) void a.play().catch(() => set({ playing: false }));
    return;
  }
  set({ track, playing: false, time: 0, duration: 0 });
  a.src = track.src;
  updateSession();
  void a.play().catch(() => set({ playing: false }));
}

/** Play or pause whatever is loaded. */
export function toggleAudio() {
  if (!audio || !state.track) return;
  if (audio.paused) void audio.play().catch(() => set({ playing: false }));
  else audio.pause();
}

export function seekAudio(seconds: number) {
  if (!audio || !state.track) return;
  audio.currentTime = seconds;
  set({ time: seconds });
}

/** Stops and forgets the track (the mini player closes, the lock screen entry goes). */
export function stopAudio() {
  if (!audio) {
    state = IDLE;
    return;
  }
  audio.pause();
  audio.removeAttribute("src");
  audio.load();
  set({ ...IDLE });
  updateSession();
}

/** A player that started an ephemeral track is going away: take the track with it. */
export function stopIfEphemeral(id: string) {
  if (state.track?.id === id && state.track.ephemeral) stopAudio();
}

const lengths = new Map<string, Promise<number>>();

/**
 * How long a file is, without playing it (a throwaway element reads just the header). Remembered,
 * so a list of voice notes asks once each.
 */
export function probeDuration(url: string): Promise<number> {
  const known = lengths.get(url);
  if (known) return known;
  const pending = new Promise<number>((resolve) => {
    if (typeof Audio === "undefined") return resolve(0);
    const probe = new Audio();
    const done = (seconds: number) => {
      probe.removeAttribute("src");
      resolve(Number.isFinite(seconds) ? seconds : 0);
    };
    probe.preload = "metadata";
    probe.addEventListener("loadedmetadata", () => done(probe.duration), { once: true });
    probe.addEventListener("error", () => done(0), { once: true });
    probe.src = url;
  });
  lengths.set(url, pending);
  return pending;
}

/** Test hook: forget everything. */
export function resetGlobalAudio() {
  audio?.pause();
  state = IDLE;
  lengths.clear();
  listeners.forEach((listener) => listener());
}
