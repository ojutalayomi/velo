"use client";

import { useEffect, useState } from "react";

import { AudioPlayer } from "@/components/audio/AudioPlayer";

/** Plays a file the person has picked but not uploaded yet. */
export function LocalAudioPreview({ file }: { file: File }) {
  const [url] = useState(() => URL.createObjectURL(file));
  useEffect(() => () => URL.revokeObjectURL(url), [url]);
  return <AudioPlayer variant="post" url={url} name={file.name} size={file.size} cache={false} ephemeral />;
}
