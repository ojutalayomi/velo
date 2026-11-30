import { TouchEvent, useCallback, useEffect, useRef } from "react";

/** A finger that drifts further than this (px) is scrolling or swiping, not holding. */
const MOVE_TOLERANCE = 10;

/**
 * Fires `onLongPress` when a finger stays on the element for `delay` ms.
 *
 * Spread the returned handlers on the element. Everything is cleaned up with the element: no
 * listeners are added to `document`, and the timer is cleared on lift, cancel, movement and unmount.
 */
export function useLongPress(onLongPress: () => void, delay = 1000) {
  const latest = useRef(onLongPress);
  useEffect(() => {
    latest.current = onLongPress;
  });
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const origin = useRef({ x: 0, y: 0 });

  const cancel = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  }, []);

  useEffect(() => cancel, [cancel]);

  const onTouchStart = useCallback(
    (event: TouchEvent) => {
      cancel();
      if (event.touches.length !== 1) return;
      origin.current = { x: event.touches[0].clientX, y: event.touches[0].clientY };
      timer.current = setTimeout(() => {
        timer.current = null;
        latest.current();
      }, delay);
    },
    [cancel, delay]
  );

  const onTouchMove = useCallback(
    (event: TouchEvent) => {
      if (!timer.current) return;
      const touch = event.touches[0];
      if (
        Math.abs(touch.clientX - origin.current.x) > MOVE_TOLERANCE ||
        Math.abs(touch.clientY - origin.current.y) > MOVE_TOLERANCE
      ) {
        cancel();
      }
    },
    [cancel]
  );

  return { onTouchStart, onTouchMove, onTouchEnd: cancel, onTouchCancel: cancel };
}
