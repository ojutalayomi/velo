"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import {
  clampPoint,
  dragPoint,
  nudgePoint,
  parsePoint,
  passedThreshold,
  type Point,
  type Size,
} from "@/lib/floatingPlacement";

const viewportSize = (): Size => ({ width: window.innerWidth, height: window.innerHeight });

function readSaved(key: string): Point | null {
  if (typeof window === "undefined") return null;
  try {
    return parsePoint(localStorage.getItem(key));
  } catch {
    return null;
  }
}

function save(key: string, point: Point) {
  try {
    localStorage.setItem(key, JSON.stringify(point));
  } catch {
    /* not remembered, still moved */
  }
}

/** Parts of the widget that keep their own press (buttons, the seek bar); the drag handle is the exception. */
const OWN_PRESS = "button, input, a, select, textarea, [data-no-drag]";
const HANDLE = "[data-drag-handle]";

/**
 * Lets a fixed-position element be dragged anywhere on screen with a finger or mouse, or moved with
 * the arrow keys from its handle. It stays fully on screen (also when the window is resized or the
 * element changes size) and remembers where it was left. `position` is null until it is first
 * moved: the element keeps its default placement then. Pass `active` false while the element is not
 * rendered, so it is watched again once it appears.
 *
 * While a press is down the moves are followed on `window`, not on the element: a quick flick can
 * leave the element before its first move event arrives, and a release outside it must still end the drag.
 */
export function useDraggable<T extends HTMLElement>(storageKey: string, active = true) {
  const ref = useRef<T>(null);
  const [position, setPosition] = useState<Point | null>(() => readSaved(storageKey));
  const [dragging, setDragging] = useState(false);
  const stopPress = useRef<(() => void) | null>(null);

  const measure = useCallback(() => {
    const rect = ref.current?.getBoundingClientRect();
    return rect
      ? { origin: { x: rect.left, y: rect.top }, size: { width: rect.width, height: rect.height } }
      : null;
  }, []);

  const onPointerDown = useCallback(
    (event: React.PointerEvent<T>) => {
      if (event.button !== 0) return;
      const target = event.target as HTMLElement;
      if (target.closest(OWN_PRESS) && !target.closest(HANDLE)) return;
      const spot = measure();
      if (!spot) return;
      stopPress.current?.(); // a press that never got its release

      const { origin, size } = spot;
      const id = event.pointerId;
      const from = { x: event.clientX, y: event.clientY };
      let moved = false;
      let last: Point | null = null;
      const at = (e: PointerEvent) =>
        dragPoint(origin, from, { x: e.clientX, y: e.clientY }, size, viewportSize());

      const end = () => {
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", up);
        window.removeEventListener("pointercancel", up);
        stopPress.current = null;
        if (!moved) return;
        setDragging(false);
        if (last) save(storageKey, last);
      };
      const move = (e: PointerEvent) => {
        if (e.pointerId !== id) return;
        // The release was missed (let go outside the window, say): the pointer is up, so the drag is over.
        if (e.buttons === 0) {
          end();
          return;
        }
        if (!moved) {
          if (!passedThreshold(from, { x: e.clientX, y: e.clientY })) return;
          moved = true;
          setDragging(true);
        }
        last = at(e);
        setPosition(last);
      };
      const up = (e: PointerEvent) => {
        if (e.pointerId !== id) return;
        if (moved && e.type === "pointerup") {
          last = at(e);
          setPosition(last);
        }
        end();
      };

      window.addEventListener("pointermove", move);
      window.addEventListener("pointerup", up);
      window.addEventListener("pointercancel", up);
      stopPress.current = end;
    },
    [measure, storageKey]
  );

  /** Arrow keys on the handle move the element, for people who can't drag. */
  const onHandleKeyDown = useCallback(
    (event: React.KeyboardEvent) => {
      const spot = measure();
      if (!spot) return;
      const next = nudgePoint(spot.origin, event.key, event.shiftKey, spot.size, viewportSize());
      if (!next) return;
      event.preventDefault();
      setPosition(next);
      save(storageKey, next);
    },
    [measure, storageKey]
  );

  // A moved element must not end up off screen after a rotation, a resize, or when it changes size
  // (for example when it collapses).
  useEffect(() => {
    if (!active) return;
    const reclamp = () => {
      const spot = measure();
      if (!spot) return;
      setPosition((current) => {
        if (!current) return current;
        const fixed = clampPoint(current, spot.size, viewportSize());
        return fixed.x === current.x && fixed.y === current.y ? current : fixed;
      });
    };
    window.addEventListener("resize", reclamp);
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(reclamp);
    if (ref.current) observer?.observe(ref.current);
    return () => {
      window.removeEventListener("resize", reclamp);
      observer?.disconnect();
    };
  }, [measure, active]);

  // Leaving mid-drag must not leave listeners on the window.
  useEffect(() => () => stopPress.current?.(), []);

  return {
    ref,
    position,
    dragging,
    /** Spread on the element that moves. */
    dragProps: { onPointerDown },
    /** Spread on the grip button. */
    handleProps: { onKeyDown: onHandleKeyDown, "data-drag-handle": "" },
  };
}
