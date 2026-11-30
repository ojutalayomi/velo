/**
 * Jumping to a message in the open chat (tapping a quote, a pinned message, a search result).
 *
 * The message list is virtualized, so an off-screen message has no DOM element to scroll to. The
 * list registers a function that scrolls it by index; this module then flashes the row once it has
 * been rendered. Callers just use `jumpToMessage(id)`.
 */
type Jumper = (id: string) => boolean;

let jumper: Jumper | null = null;

/** Called by the message list while it is mounted. Returns the cleanup. */
export function registerMessageJumper(fn: Jumper): () => void {
  jumper = fn;
  return () => {
    if (jumper === fn) jumper = null;
  };
}

const FLASH_CLASSES = ["bg-brand/20", "py-2", "rounded-lg"];
/** The row may need a moment to mount after the list scrolls to it. */
const WAIT_FOR_ROW_MS = 1500;
const FLASH_MS = 2000;

function flash(id: string) {
  const started = Date.now();
  const tryFlash = () => {
    const el = document.getElementById(id);
    if (el) {
      el.classList.add(...FLASH_CLASSES);
      setTimeout(() => el.classList.remove(...FLASH_CLASSES), FLASH_MS);
    } else if (Date.now() - started < WAIT_FOR_ROW_MS) {
      requestAnimationFrame(tryFlash);
    }
  };
  requestAnimationFrame(tryFlash);
}

/** Scrolls to the message and flashes it. False if it isn't loaded in this chat. */
export function jumpToMessage(id: string): boolean {
  if (!id) return false;
  if (jumper) {
    if (!jumper(id)) return false;
  } else {
    const el = document.getElementById(id);
    if (!el) return false;
    el.scrollIntoView({ behavior: "smooth", block: "center" });
  }
  flash(id);
  return true;
}
