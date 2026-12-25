/**
 * Keeps the chat screen inside the part of the page the on-screen keyboard leaves visible.
 *
 * A phone keyboard covers the page without resizing it (`100vh` and `100dvh` stay the same), so the
 * browser slides a full-height page up to show the input, and the chat's header goes off the top.
 * This measures the visible part and publishes it on <html> for the `chat-screen` rules in globals.css:
 *   --chat-h     height left above the keyboard (only while it is open)
 *   --chat-top   how far the browser has slid the page anyway
 *   --kb-inset   height the keyboard covers (only while it is open)
 *   --kb-height  the last keyboard's height, kept between visits: the panel under the input copies it
 */

const HEIGHT_KEY = "velo:keyboard-height";
/** Less than this is a browser bar coming or going, not a keyboard. */
const MIN_KEYBOARD_PX = 120;
/** The keyboard slides in over several resizes; only its resting height is worth keeping. */
const SETTLED_AFTER_MS = 300;
/** With a hardware keyboard nothing slides in: stop waiting for it. */
const NO_KEYBOARD_AFTER_MS = 800;

/** How much of the page the keyboard covers; 0 when it is closed or the page is pinch-zoomed. */
export function keyboardInset(innerHeight: number, viewport: { height: number; scale: number }): number {
  if (viewport.scale > 1.01) return 0;
  const covered = Math.round(innerHeight - viewport.height);
  return covered >= MIN_KEYBOARD_PX ? covered : 0;
}

let shown = false;
const waiting = new Set<() => void>();

/** Calls back once the keyboard is up, or after a moment if none appears. Returns a cancel function. */
export function whenKeyboardShows(callback: () => void): () => void {
  if (shown) {
    callback();
    return () => {};
  }
  const cancel = () => {
    clearTimeout(timer);
    waiting.delete(done);
  };
  const done = () => {
    cancel();
    callback();
  };
  const timer = setTimeout(done, NO_KEYBOARD_AFTER_MS);
  waiting.add(done);
  return cancel;
}

/** Starts measuring. Call the result to stop. */
export function trackKeyboard(): () => void {
  const viewport = window.visualViewport;
  if (!viewport) return () => {};
  const { style } = document.documentElement;
  let settle: ReturnType<typeof setTimeout> | undefined;

  try {
    const saved = Number(localStorage.getItem(HEIGHT_KEY));
    if (saved >= MIN_KEYBOARD_PX) style.setProperty("--kb-height", `${saved}px`);
  } catch {
    // Storage is blocked: the panel uses its default height.
  }

  const clear = () => {
    shown = false;
    clearTimeout(settle);
    for (const name of ["--chat-h", "--chat-top", "--kb-inset"]) style.removeProperty(name);
  };

  const update = () => {
    const inset = keyboardInset(window.innerHeight, viewport);
    const focused = document.activeElement;
    // Only for typing in a chat: a drawer or dialog above it deals with the keyboard itself.
    if (!inset || !(shown || focused?.closest("[data-chat-screen]"))) {
      if (shown) clear();
      return;
    }
    const opening = !shown;
    shown = true;
    style.setProperty("--chat-h", `${Math.round(viewport.height)}px`);
    style.setProperty("--kb-inset", `${inset}px`);
    if (opening) {
      window.scrollTo(0, 0); // undo the slide; whatever is left of it is followed below
      focused?.scrollIntoView?.({ block: "nearest" }); // a field low on a settings page
      [...waiting].forEach((done) => done());
    }
    style.setProperty("--chat-top", `${Math.max(0, Math.round(viewport.pageTop))}px`);

    clearTimeout(settle);
    settle = setTimeout(() => {
      style.setProperty("--kb-height", `${inset}px`);
      try {
        localStorage.setItem(HEIGHT_KEY, String(inset));
      } catch {
        // Not kept for next time; nothing else depends on it.
      }
    }, SETTLED_AFTER_MS);
  };

  viewport.addEventListener("resize", update);
  viewport.addEventListener("scroll", update);
  document.addEventListener("focusin", update);
  return () => {
    viewport.removeEventListener("resize", update);
    viewport.removeEventListener("scroll", update);
    document.removeEventListener("focusin", update);
    clear();
  };
}
