"use client";

import { type ChangeEvent, type RefObject } from "react";

/**
 * The two hidden file pickers behind every "add photos" button: the gallery, and on phones the
 * camera. They live in one place so the picker, the thumbnail strip and the tests all reach the
 * same two inputs.
 */
export function MediaInputs({
  galleryRef,
  cameraRef,
  onFiles,
}: {
  galleryRef: RefObject<HTMLInputElement | null>;
  cameraRef: RefObject<HTMLInputElement | null>;
  onFiles: (files: File[]) => void;
}) {
  const picked = (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []);
    event.target.value = ""; // so choosing the same file again still counts
    if (files.length) onFiles(files);
  };

  return (
    <>
      <input
        ref={galleryRef}
        type="file"
        accept="image/*,video/*"
        multiple
        aria-label="Choose photos or videos"
        className="hidden"
        onChange={picked}
      />
      <input
        ref={cameraRef}
        type="file"
        accept="image/*,video/*"
        capture="environment"
        aria-label="Take a photo or video"
        className="hidden"
        onChange={picked}
      />
    </>
  );
}
MediaInputs.displayName = "MediaInputs";
