import { type RefObject, useLayoutEffect } from "react";

/**
 * Makes a textarea as tall as its text (up to whatever `max-height` it has) as `value` changes.
 * Pass `remountKey` when the textarea can be taken away and brought back with its text: a new
 * element starts one row tall.
 */
export function useAutoGrow(
  ref: RefObject<HTMLTextAreaElement | null>,
  value: string,
  remountKey?: unknown
) {
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [ref, value, remountKey]);
}
