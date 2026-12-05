import { useEffect } from "react";

// Tailwind's `overscroll-y-none` (overscroll-behavior-y: none). Spelled out here so it is generated.
const BLOCK = "overscroll-y-none";

// Pages can overlap while one leaves and another arrives, so count them: the last one out restores it.
let holders = 0;

/**
 * Stops the browser reloading the page when the reader drags down at the top of it. The installed app
 * (and Chrome on Android) treats that gesture as "pull to refresh", which fights any pull of our own and
 * throws away what is on screen. It has to be set on the page itself (`html` and `body`): on an element
 * inside the page it does nothing when that element has nothing to scroll, so a short page still reloaded.
 */
export function useBlockPullToRefresh() {
  useEffect(() => {
    const { documentElement, body } = document;
    if (holders++ === 0) {
      documentElement.classList.add(BLOCK);
      body.classList.add(BLOCK);
    }
    return () => {
      if (--holders === 0) {
        documentElement.classList.remove(BLOCK);
        body.classList.remove(BLOCK);
      }
    };
  }, []);
}
