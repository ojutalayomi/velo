"use client";

import { AudioPlayer } from "@/components/audio/AudioPlayer";

/** Compact play/pause + progress + speed player for a voice note. */
export function VoiceNotePlayer({
  url,
  name,
  durationHint,
  className,
}: {
  url: string;
  name?: string;
  /** Length in seconds when the file itself doesn't report one (fresh recordings). */
  durationHint?: number;
  className?: string;
}) {
  return <AudioPlayer variant="voice" url={url} name={name} durationHint={durationHint} className={className} />;
}
