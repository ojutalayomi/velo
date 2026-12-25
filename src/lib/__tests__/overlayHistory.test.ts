import { openOverlay, resetOverlayHistory } from "@/lib/overlayHistory";

/** Waits for jsdom's (asynchronous) history steps, including the ones the module takes itself. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 60));
const back = async () => {
  window.history.back();
  await settle();
};
/** What Next's router does for `router.push` / `router.replace`. */
const push = (url: string) => window.history.pushState({ __NA: true }, "", url);
const replace = (url: string) => window.history.replaceState({ __NA: true }, "", url);
const at = () => window.location.pathname;

let n = 0;
/** Two pages, standing on the second. */
function pages() {
  n += 1;
  push(`/first${n}`);
  push(`/page${n}`);
  return { first: `/first${n}`, page: `/page${n}` };
}

function open(url?: string) {
  const overlay = { closed: 0, release: () => {} };
  const release = openOverlay({
    url,
    close: () => {
      overlay.closed += 1;
      release();
    },
  });
  overlay.release = release;
  return overlay;
}

beforeEach(() => resetOverlayHistory());

describe("overlayHistory", () => {
  it("closes the overlay on Back and stays on the page", async () => {
    const { first, page } = pages();
    const menu = open();
    expect(at()).toBe(page);
    await back();
    expect(menu.closed).toBe(1);
    expect(at()).toBe(page);
    await back();
    expect(at()).toBe(first);
  });

  it("closes nested overlays one at a time, top first", async () => {
    const { page } = pages();
    const drawer = open();
    const dialog = open();
    await back();
    expect([drawer.closed, dialog.closed]).toEqual([0, 1]);
    await back();
    expect([drawer.closed, dialog.closed]).toEqual([1, 1]);
    expect(at()).toBe(page);
  });

  it("leaves the page with one Back after an overlay was closed another way", async () => {
    const { first } = pages();
    open().release();
    await back();
    expect(at()).toBe(first);
  });

  it("closes the outer overlay with one Back after the inner one was closed another way", async () => {
    const { page } = pages();
    const drawer = open();
    open().release();
    await back();
    expect(drawer.closed).toBe(1);
    expect(at()).toBe(page);
  });

  it("reuses the entry left by a closed overlay", async () => {
    pages();
    open().release();
    const length = window.history.length;
    const second = open();
    expect(window.history.length).toBe(length);
    await back();
    expect(second.closed).toBe(1);
  });

  it("puts a page opened from a menu in the menu's place", async () => {
    const { first, page } = pages();
    open().release();
    push("/settings");
    await back();
    expect(at()).toBe(page);
    await back();
    expect(at()).toBe(first);
  });

  it("does not stop on entries buried under a page opened from a nested overlay", async () => {
    const { first, page } = pages();
    const drawer = open();
    const dialog = open();
    push("/settings");
    dialog.release();
    drawer.release();
    await back();
    expect(at()).toBe(page);
    await back();
    expect(at()).toBe(first);
  });

  it("skips the page when it was replaced from an overlay", async () => {
    const { first } = pages();
    open().release();
    replace("/chats");
    await back();
    expect(at()).toBe(first);
  });

  it("keeps its place when Next rewrites the state of the same address", async () => {
    const { page } = pages();
    const menu = open();
    replace(window.location.href);
    await back();
    expect(menu.closed).toBe(1);
    expect(at()).toBe(page);
  });

  it("gives an overlay that refuses to close its entry back", async () => {
    const { page } = pages();
    let refuse = true;
    let closed = 0;
    const release = openOverlay({
      close: () => {
        if (refuse) return;
        closed += 1;
        release();
      },
    });
    await back();
    await settle();
    await settle();
    refuse = false;
    await back();
    expect(closed).toBe(1);
    expect(at()).toBe(page);
  });

  it("does not leave the page when Forward meets an old entry", async () => {
    const { first, page } = pages();
    open();
    await back();
    window.history.forward();
    await settle();
    expect(at()).toBe(page);
    await back();
    expect(at()).toBe(first);
  });

  it("shows an overlay's own address while it is open, and the page's again after", async () => {
    const { first, page } = pages();
    const status = open("/status");
    expect(at()).toBe("/status");
    const dialog = open();
    await back();
    expect([status.closed, dialog.closed]).toEqual([0, 1]);
    expect(at()).toBe("/status");
    status.release();
    expect(at()).toBe(page);
    await back();
    expect(at()).toBe(first);
  });

  it("ignores entries from before a reload", async () => {
    const { page } = pages();
    open();
    resetOverlayHistory();
    const menu = open();
    await back();
    expect(menu.closed).toBe(1);
    await settle();
    expect(at()).toBe(page);
  });
});
