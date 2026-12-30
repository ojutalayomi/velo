"use client";
import { useEffect, useState } from "react";

import { captionLimitFor, DEFAULT_POST_LIMITS, readPostLimits, type PostLimits } from "@/lib/postLimits";

/** The last answer, so a composer opened again starts from the real numbers. */
let known: PostLimits = DEFAULT_POST_LIMITS;

/**
 * How many characters this person may write, as set by the admin. Asked again each time a composer
 * opens (`active`); the socket server is what enforces it.
 */
export function useCaptionLimit(verified: unknown, active = true): number {
  const [limits, setLimits] = useState(known);

  useEffect(() => {
    if (!active) return;
    let stopped = false;
    fetch("/api/site-status", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (!json?.postLimits) return;
        known = readPostLimits(json.postLimits);
        if (!stopped) setLimits(known);
      })
      .catch(() => {});
    return () => {
      stopped = true;
    };
  }, [active]);

  return captionLimitFor(verified, limits);
}
