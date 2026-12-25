"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { openOverlay } from "@/lib/overlayHistory";

export type BackToCloseProps = {
  /**
   * On touch devices Back closes this instead of leaving the page. Pass `false` when the overlay has
   * an address of its own (`/compose/post`), where Back already closes it.
   */
  backToClose?: boolean;
};

type Actions = { close: () => void; unmount: () => void };

type RootProps<Details> = {
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean, details: Details) => void;
};

const isTouch = () => Boolean(window.matchMedia?.("(pointer: coarse)")?.matches);

/**
 * For the root of a Base UI popup: returns the props that let Back close it. Works whether the popup
 * is controlled (`open`) or keeps its own state. See `lib/overlayHistory.ts` for how.
 */
export function useBackToClose<Details extends { isCanceled: boolean }>(
  { open, defaultOpen = false, onOpenChange }: RootProps<Details>,
  enabled = true
) {
  const actionsRef = useRef<Actions | null>(null);
  const [ownOpen, setOwnOpen] = useState(defaultOpen);
  const isOpen = open ?? ownOpen;

  const handleOpenChange = useCallback(
    (next: boolean, details: Details) => {
      onOpenChange?.(next, details);
      if (!details.isCanceled) setOwnOpen(next);
    },
    [onOpenChange]
  );

  useEffect(() => {
    if (!isOpen || !enabled || !isTouch()) return;
    return openOverlay({ close: () => actionsRef.current?.close() });
  }, [isOpen, enabled]);

  return { actionsRef, onOpenChange: handleOpenChange };
}
