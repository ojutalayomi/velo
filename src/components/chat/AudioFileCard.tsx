"use client";

import { AudioPlayer } from "@/components/audio/AudioPlayer";

/** An audio file someone sent (a song, a recording made elsewhere): named, seekable, downloadable. */
export function AudioFileCard({
  url,
  name,
  size,
  onDownload,
}: {
  url: string;
  name: string;
  size?: number;
  onDownload?: () => void;
}) {
  return <AudioPlayer variant="card" url={url} name={name} size={size} onDownload={onDownload} />;
}
