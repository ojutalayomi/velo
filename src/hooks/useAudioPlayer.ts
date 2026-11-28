"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";

import { useCachedMedia } from "@/hooks/useCachedMedia";
import {
  isTrackLoaded,
  isTrackPlaying,
  playTrack,
  probeDuration,
  seekAudio,
  stopIfEphemeral,
  subscribeAudio,
  toggleAudio,
  trackDuration,
  trackTime,
} from "@/lib/globalAudio";
import { voiceNoteSeconds } from "@/lib/voiceNote";

/**
 * A remote control for the app's one audio player (`lib/globalAudio.ts`). The player on screen
 * draws the controls; the sound itself keeps going when it leaves the screen.
 */
export function useAudioPlayer({
  url,
  name,
  title,
  durationHint,
  cache = true,
  ephemeral = false,
  probe = true,
  autoPlay = false,
  onError,
}: {
  url: string;
  name?: string;
  /** Shown on the mini player and lock screen. */
  title: string;
  /** Length in seconds when the file itself doesn't report one (fresh recordings). */
  durationHint?: number;
  /** Play from, and save to, the offline copy. Off for things that must never be kept (view once). */
  cache?: boolean;
  /** Stops when this player goes away, and is kept off the mini player and lock screen. */
  ephemeral?: boolean;
  /** Read the file's length before it is played. */
  probe?: boolean;
  autoPlay?: boolean;
  onError?: () => void;
}) {
  const cached = useCachedMedia(cache ? url : undefined, "audio");
  const src = cache ? cached.src : url;
  const playing = useSyncExternalStore(subscribeAudio, () => isTrackPlaying(url), () => false);
  const time = useSyncExternalStore(subscribeAudio, () => trackTime(url), () => 0);
  const loaded = useSyncExternalStore(subscribeAudio, () => trackDuration(url), () => 0);
  const [probed, setProbed] = useState(0);
  // Freshly recorded files often report an infinite length, so the hint and the name's copy are the fallback.
  const knownLength = durationHint || voiceNoteSeconds(name) || 0;

  useEffect(() => {
    if (!probe || knownLength || !url) return;
    let cancelled = false;
    void probeDuration(url).then((seconds) => {
      if (!cancelled && seconds) setProbed(seconds);
    });
    return () => {
      cancelled = true;
    };
  }, [probe, knownLength, url]);

  useEffect(() => () => stopIfEphemeral(url), [url]);

  const latest = useRef({ src, title, ephemeral, onError, cacheInBackground: cached.cacheInBackground, cache });
  useEffect(() => {
    latest.current = { src, title, ephemeral, onError, cacheInBackground: cached.cacheInBackground, cache };
  });

  const toggle = useCallback(() => {
    if (isTrackLoaded(url)) return toggleAudio();
    const current = latest.current;
    playTrack({ id: url, src: current.src, title: current.title, ephemeral: current.ephemeral, onError: current.onError });
    if (current.cache) current.cacheInBackground();
  }, [url]);

  const started = useRef(false);
  useEffect(() => {
    if (!autoPlay || started.current) return;
    started.current = true;
    const current = latest.current;
    playTrack({ id: url, src: current.src, title: current.title, ephemeral: current.ephemeral, onError: current.onError });
  }, [autoPlay, url]);

  const seek = useCallback(
    (seconds: number) => {
      // Only the loaded track can be moved; an unstarted one starts from the beginning.
      if (isTrackLoaded(url)) seekAudio(seconds);
    },
    [url]
  );

  return { playing, time, duration: loaded || probed || knownLength, toggle, seek };
}
