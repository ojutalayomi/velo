/**
 * Gives overlays (dialogs, drawers, menus, the status viewer) a step in the browser history, so the
 * phone's Back button or back swipe closes the one on top instead of leaving the page.
 *
 * Opening an overlay pushes an entry for the same address, marked with its depth. Closing it any
 * other way (X, a tap outside, a menu item) deliberately does NOT call `history.back()`: a menu item
 * often closes its menu and navigates in the same tap, and the two would race. The entry is left
 * behind ("spent") and dealt with when it matters:
 *   - the next overlay takes it over;
 *   - the next page pushed replaces it;
 *   - a Back press that finds nothing to close steps over it.
 *
 * `history.pushState`/`replaceState` are wrapped for that when this file loads, which is before
 * Next's router wraps them again, so every navigation of Next's ends up here too.
 */

type Overlay = {
  /** Asks the overlay to close. It may refuse (a delete in progress): it then keeps its entry. */
  close: () => void;
  /** An address to show while it is open (the status viewer's `/status`). */
  url?: string;
  /** The address to put back when it closes. */
  returnUrl?: string;
};

const MARK = "veloOverlay";
const BASE = "veloBase";
/** Long enough for React to apply a close; an overlay still there afterwards refused. */
const REFUSED_AFTER_MS = 100;
/** `history.back()` on the first entry does nothing and fires no event: stop waiting for one. */
const STEP_TIMEOUT_MS = 1000;

/** Open overlays, oldest first. */
let stack: Overlay[] = [];
/** How many overlay entries sit on top of the current page's own entry. */
let depth = 0;
let baseId = 0;
/** Pages that were replaced while an overlay entry was on top of them: Back must skip them. */
const obsolete = new Set<number>();
/** Set while we are stepping back ourselves. `leave`: carry on past the page's own entry. */
let stepping: { leave: boolean } | null = null;
let stepTimer: ReturnType<typeof setTimeout> | undefined;
/** True while this file writes to the history, so the wrappers let it through. */
let ours = false;

const read = (key: string): number => {
  const value = (window.history.state as Record<string, unknown> | null)?.[key];
  return typeof value === "number" ? value : 0;
};

function write(method: "pushState" | "replaceState", mark: Record<string, unknown>, url?: string) {
  ours = true;
  try {
    // Without a url Next only copies its own state across; its router is not involved.
    if (method === "pushState") window.history.pushState(mark, "", url);
    else window.history.replaceState({ ...window.history.state, ...mark }, "", url);
  } finally {
    ours = false;
  }
}

function endStep() {
  stepping = null;
  clearTimeout(stepTimer);
}

function step(leave: boolean) {
  endStep();
  stepping = { leave };
  stepTimer = setTimeout(endStep, STEP_TIMEOUT_MS);
  window.history.back();
}

function pushMark(overlay: Overlay) {
  if (depth === 0) write("replaceState", { [BASE]: ++baseId });
  depth += 1;
  write("pushState", { [MARK]: depth }, overlay.url);
}

/** Registers an open overlay. Call the result when it has closed, however that happened. */
export function openOverlay(overlay: Overlay): () => void {
  endStep();
  overlay.returnUrl = window.location.href;
  stack.push(overlay);
  if (depth < stack.length) pushMark(overlay);
  // Taking over a spent entry: it only needs the address. Not copied over the old state by hand:
  // Next has to hear about the new address, and it ignores writes that carry its own state.
  else if (overlay.url) showUrl(overlay.url);

  return () => {
    const at = stack.indexOf(overlay);
    if (at === -1) return;
    stack.splice(at, 1);
    // Still showing its address (not closed by Back, no page opened since): put the page's back.
    if (overlay.url && depth > 0 && window.location.pathname === overlay.url) {
      showUrl(overlay.returnUrl!);
    }
  };
}

function showUrl(url: string) {
  ours = true;
  try {
    window.history.replaceState({ [MARK]: depth }, "", url);
  } finally {
    ours = false;
  }
}

function onPopState() {
  const leave = stepping ? stepping.leave : depth > 0;
  endStep();
  depth = read(MARK);

  if (stack.length > depth) {
    const top = stack[stack.length - 1];
    top.close();
    setTimeout(() => {
      if (stack.includes(top) && depth < stack.length) pushMark(top);
    }, REFUSED_AFTER_MS);
    return;
  }
  // An overlay's entry with nothing (left) to close: step over it.
  if (depth > 0) return step(leave);

  const base = read(BASE);
  if (base && obsolete.delete(base)) return step(false);
  // Came off spent entries onto the page they belonged to: Back was meant to leave this page.
  if (leave && base === baseId) step(false);
}

/** Wraps the history methods and listens for Back. Runs once, on import. */
export function installOverlayHistory(): () => void {
  const { history } = window;
  const push = history.pushState;
  const replace = history.replaceState;

  history.pushState = function (data, unused, url) {
    if (ours || depth === 0) return push.call(history, data, unused, url);
    // A page opened from an overlay, or after one closed: it takes the overlay's place.
    depth = 0;
    endStep();
    return replace.call(history, data, unused, url);
  };

  history.replaceState = function (data, unused, url) {
    if (ours || depth === 0) return replace.call(history, data, unused, url);
    if (url == null || new URL(url, window.location.href).href === window.location.href) {
      // Next rewrites the state of the current entry now and then: keep the mark on it.
      return replace.call(history, { ...data, [MARK]: depth }, unused, url);
    }
    // The page itself was meant to be replaced, but its own entry is further down.
    obsolete.add(baseId);
    depth = 0;
    return replace.call(history, data, unused, url);
  };

  window.addEventListener("popstate", onPopState);
  return () => {
    history.pushState = push;
    history.replaceState = replace;
    window.removeEventListener("popstate", onPopState);
  };
}

/** Test hook: forget everything left over from another test. */
export function resetOverlayHistory() {
  stack = [];
  depth = 0;
  obsolete.clear();
  endStep();
}

if (typeof window !== "undefined") installOverlayHistory();
