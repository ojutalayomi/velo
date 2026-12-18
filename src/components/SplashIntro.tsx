"use client";

import { useEffect, useRef, useState } from "react";

import {
  markSplashSeen,
  SPLASH_FADE_MS,
  SPLASH_IMAGE_WAIT_MS,
  SPLASH_MS,
} from "@/lib/splashIntro";

/**
 * A short logo animation right after the OS splash (which is black, like this). The server always
 * renders the black box; CSS shows it only when the inline script in the root layout marked the
 * session as new (`<html data-splash>`), so a visitor who already saw it never sees the app flash
 * under it. The animated logo is only requested once it is going to play. Tap to skip.
 */
export function SplashIntro() {
  const [phase, setPhase] = useState<"idle" | "playing" | "leaving" | "done">("idle");
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);

  const clear = () => {
    timers.current.forEach(clearTimeout);
    timers.current = [];
  };

  const finish = () => {
    clear();
    markSplashSeen();
    document.documentElement.removeAttribute("data-splash");
    setPhase("done");
  };

  const leave = () => {
    clear();
    setPhase("leaving");
    timers.current.push(setTimeout(finish, SPLASH_FADE_MS));
  };

  useEffect(() => {
    if (!document.documentElement.hasAttribute("data-splash")) {
      // Not playing this session: nothing to show, and the box stays hidden by CSS.
      const frame = requestAnimationFrame(() => setPhase("done"));
      return () => cancelAnimationFrame(frame);
    }
    const frame = requestAnimationFrame(() => setPhase("playing"));
    // Don't hold the app hostage if the image never arrives.
    timers.current.push(setTimeout(leave, SPLASH_IMAGE_WAIT_MS + SPLASH_MS));
    return () => {
      cancelAnimationFrame(frame);
      clear();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (phase === "done") return null;

  return (
    <div
      id="splash-intro"
      aria-hidden="true"
      onClick={phase === "playing" ? leave : undefined}
      className="fixed inset-0 z-[9999] items-center justify-center bg-black px-[max(1.5rem,env(safe-area-inset-left))] pb-[env(safe-area-inset-bottom)] pt-[env(safe-area-inset-top)] transition-opacity ease-out"
      style={{ opacity: phase === "leaving" ? 0 : 1, transitionDuration: `${SPLASH_FADE_MS}ms` }}
    >
      {phase !== "idle" && (
        // eslint-disable-next-line @next/next/no-img-element -- an SVG that animates itself
        <img
          src="/oyagist-animated/oyagist-logo-name-dark.svg"
          alt=""
          draggable={false}
          className="w-[min(78vw,340px)] select-none"
          onLoad={() => {
            // The entrance starts when the image is on screen, so the clock starts here.
            clear();
            timers.current.push(setTimeout(leave, SPLASH_MS));
          }}
        />
      )}
    </div>
  );
}
