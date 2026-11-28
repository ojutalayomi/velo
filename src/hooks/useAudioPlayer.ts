"use client";

import { useCallback, useEffect, useRef, useState, type SyntheticEvent } from "react";

import { useCachedMedia } from "@/hooks/useCachedMedia";
import { usePlaybackRate } from "@/hooks/usePlaybackRate";
import { claimPlayback, releasePlayback } from "@/lib/audioRegistry";
import { voiceNoteSeconds } from "@/lib/voiceNote";

/**
 * Everything an audio player needs: play/pause, seek, the shared playback speed, the offline copy,
 * and "only one plays at a time". The caller draws the controls and renders `<audio {...audioProps}>`.
 */
export function useAudioPlayer({
  url,
  name,
  durationHint,
  cache = true,
}: {
  url: string;
  name?: string;
  /** Length in seconds when the file itself doesn't report one (fresh recordings). */
  durationHint?: number;
  /** Play from, and save to, the offline copy. Off for things that must never be kept (view once). */
  cache?: boolean;
}) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const rate = usePlaybackRate();
  const cached = useCachedMedia(cache ? url : undefined, "audio");
  const src = cache ? cached.src : url;
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [loadedDuration, setLoadedDuration] = useState(0);
  // Freshly recorded files often report an infinite length, so the hint and the name's copy are the fallback.
  const duration = loadedDuration || durationHint || voiceNoteSeconds(name) || 0;

  useEffect(() => {
    const element = audioRef.current;
    return () => {
      if (element) releasePlayback(element);
    };
  }, []);

  const toggle = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;
    if (audio.paused) void audio.play().catch(() => setPlaying(false));
    else audio.pause();
  }, []);

  const seek = useCallback((seconds: number) => {
    const audio = audioRef.current;
    if (audio) audio.currentTime = seconds;
    setTime(seconds);
  }, []);

  const audioProps = {
    ref: audioRef,
    src,
    preload: "metadata" as const,
    onPlay: (event: SyntheticEvent<HTMLAudioElement>) => {
      event.currentTarget.playbackRate = rate;
      claimPlayback(event.currentTarget);
      setPlaying(true);
      if (cache) cached.cacheInBackground();
    },
    onPause: (event: SyntheticEvent<HTMLAudioElement>) => {
      releasePlayback(event.currentTarget);
      setPlaying(false);
    },
    onEnded: (event: SyntheticEvent<HTMLAudioElement>) => {
      releasePlayback(event.currentTarget);
      setPlaying(false);
      setTime(0);
    },
    onTimeUpdate: (event: SyntheticEvent<HTMLAudioElement>) => {
      // Keep a playing clip in step with a speed change made on any other player.
      if (event.currentTarget.playbackRate !== rate) event.currentTarget.playbackRate = rate;
      setTime(event.currentTarget.currentTime);
    },
    onLoadedMetadata: (event: SyntheticEvent<HTMLAudioElement>) => {
      event.currentTarget.playbackRate = rate;
      const d = event.currentTarget.duration;
      if (Number.isFinite(d)) setLoadedDuration(d);
    },
  };

  return { playing, time, duration, toggle, seek, audioProps };
}
