"use client";

import { type ChangeEvent, type RefObject } from "react";

/**
 * The hidden file picker behind every "add from the gallery" button, so the picker, the thumbnail
 * strip and the tests all reach the same input. The camera is `CameraCapture`.
 */
export function MediaInputs({
  galleryRef,
  onFiles,
}: {
  galleryRef: RefObject<HTMLInputElement | null>;
  onFiles: (files: File[]) => void;
}) {
  const picked = (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []);
    event.target.value = ""; // so choosing the same file again still counts
    if (files.length) onFiles(files);
  };

  return (
    <input
      ref={galleryRef}
      type="file"
      accept="image/*,video/*"
      multiple
      aria-label="Choose photos or videos"
      className="hidden"
      onChange={picked}
    />
  );
}
MediaInputs.displayName = "MediaInputs";
