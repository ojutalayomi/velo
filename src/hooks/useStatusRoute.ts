"use client";

import { useCallback, useEffect, useRef } from "react";

import { openOverlay } from "@/lib/overlayHistory";

export const STATUS_PATH = "/status";

/**
 * Puts /status in the address bar while `active` (viewing or adding a status), and calls `onClose`
 * when the person navigates back. The page underneath stays mounted, so closing returns to exactly
 * where they were. It is one more overlay on the shared stack (`lib/overlayHistory.ts`), so a dialog
 * opened from inside a status closes first.
 *
 * Returns `close`, for every in-app way out (the X button, a drag down, the last story ending).
 */
export function useStatusRoute(active: boolean, onClose: () => void): () => void {
  const onCloseRef = useRef(onClose);
  const releaseRef = useRef<(() => void) | null>(null);
  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    if (!active) return;
    const release = openOverlay({ url: STATUS_PATH, close: () => onCloseRef.current() });
    releaseRef.current = release;
    return release;
  }, [active]);

  return useCallback(() => {
    // The address goes back first, so the screen that closes (or the page it opens) sees the real one.
    releaseRef.current?.();
    onCloseRef.current();
  }, []);
}
