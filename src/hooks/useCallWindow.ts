"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/**
 * Lets the service worker find the window a call is running in, so that tapping a notification
 * never reloads it (that would hang up): it is brought to the front, and moves to the
 * notification's page by itself. See `callClient` in serviceworker/index.js.
 */
export function useCallWindow(inCall: boolean): void {
  const router = useRouter();
  useEffect(() => {
    if (!inCall || typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
    const onMessage = (event: MessageEvent) => {
      if (event.data?.type === "in-call?") event.ports[0]?.postMessage(true);
      if (event.data?.type === "open-url" && typeof event.data.url === "string") router.push(event.data.url);
    };
    navigator.serviceWorker.addEventListener("message", onMessage);
    return () => navigator.serviceWorker.removeEventListener("message", onMessage);
  }, [inCall, router]);
}
