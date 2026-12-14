/**
 * Real-browser check for the mini audio player: `npm run check:mini-player`.
 *
 * jsdom has no layout and no real pointer events, so unit tests can only fake dragging. This builds
 * the real MiniPlayer with the project's real Tailwind CSS and drives it in Chrome with a mouse and
 * a touchscreen: where it starts, dragging, staying on screen, remembering its place, minimising,
 * and not drifting off screen when it grows back or the window shrinks.
 *
 * Needs Chrome or Chromium (CHROME_PATH, or the usual places). Skips without one unless
 * --require-browser is passed.
 */
import esbuild from "esbuild";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import postcss from "postcss";
import tailwind from "@tailwindcss/postcss";
import puppeteer from "puppeteer-core";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../..");
const requireBrowser = process.argv.includes("--require-browser");

const chrome = [
  process.env.CHROME_PATH,
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/Applications/Chromium.app/Contents/MacOS/Chromium",
  "/usr/bin/google-chrome",
  "/usr/bin/google-chrome-stable",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
]
  .filter(Boolean)
  .find((path) => existsSync(path));
if (!chrome) {
  const message = "No Chrome or Chromium found (set CHROME_PATH). Skipping the mini player check.";
  console.log(requireBrowser ? `FAIL ${message}` : `SKIP ${message}`);
  process.exit(requireBrowser ? 1 : 0);
}

const out = mkdtempSync(join(tmpdir(), "velo-mini-player-"));
const cssPath = join(root, "src/app/globals.css");
const css = await postcss([tailwind({ base: root })]).process(readFileSync(cssPath, "utf8"), { from: cssPath });
writeFileSync(join(out, "page.css"), css.css);
await esbuild.build({
  entryPoints: [join(here, "entry.jsx")],
  outfile: join(out, "page.js"),
  bundle: true,
  jsx: "automatic",
  tsconfig: join(root, "tsconfig.json"),
  nodePaths: [join(root, "node_modules")],
  define: { "process.env.NODE_ENV": '"production"' },
  loader: { ".css": "empty" },
  // lib/utils pulls in Node's crypto for helpers the player never calls; Next's browser build copes, this one stubs it.
  alias: { crypto: join(here, "crypto-stub.js") },
  logLevel: "error",
});
writeFileSync(
  join(out, "index.html"),
  `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="stylesheet" href="page.css"><style>html,body{margin:0}</style></head>
<body><div id="root"></div><script src="page.js"></script></body></html>`
);

const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ["--no-sandbox"] });
let failures = 0;
const check = (name, ok, detail = "") => {
  if (!ok) failures++;
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` (${detail})` : ""}`);
};
const near = (a, b, tolerance = 2) => Math.abs(a - b) <= tolerance;
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const open = async (viewport) => {
  const page = await browser.newPage();
  await page.setViewport(viewport);
  await page.goto(`file://${join(out, "index.html")}`);
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.waitForSelector("section[aria-label='Now playing']");
  await wait(150);
  return page;
};
const box = (page) =>
  page.evaluate(() => {
    const r = document.querySelector("section[aria-label='Now playing']").getBoundingClientRect();
    return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height, vw: innerWidth, vh: innerHeight };
  });
const onScreen = (b) => b.left >= 7 && b.top >= 7 && b.right <= b.vw - 7 && b.bottom <= b.vh - 7;
const centre = async (page, selector) =>
  page.evaluate((s) => {
    const r = document.querySelector(s).getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }, selector);
const mouseDrag = async (page, from, to) => {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 4 });
  await page.mouse.move(to.x, to.y, { steps: 4 });
  await page.mouse.up();
  await wait(80);
};
const TITLE = "section[aria-label='Now playing'] p";

try {
  // ---- desktop, mouse
  {
    const page = await open({ width: 1280, height: 800 });
    let b = await box(page);
    check("desktop: starts centred at the top", near(b.left + b.width / 2, 640, 3) && b.top < 40, `left ${Math.round(b.left)}, top ${Math.round(b.top)}`);

    const start = await centre(page, TITLE);
    await mouseDrag(page, start, { x: start.x - 300, y: start.y + 400 });
    b = await box(page);
    check("desktop: drags by its body", near(b.left, 640 - b.width / 2 - 300, 3) && near(b.top, 10 + 400, 12), `left ${Math.round(b.left)}, top ${Math.round(b.top)}`);

    await mouseDrag(page, await centre(page, TITLE), { x: 1279, y: 799 });
    b = await box(page);
    check("desktop: can't be dragged off the bottom-right", onScreen(b) && near(b.right, b.vw - 8, 2) && near(b.bottom, b.vh - 8, 2), `right ${Math.round(b.right)}/${b.vw}, bottom ${Math.round(b.bottom)}/${b.vh}`);

    await mouseDrag(page, await centre(page, TITLE), { x: 1, y: 1 });
    b = await box(page);
    check("desktop: can't be dragged off the top-left", near(b.left, 8, 2) && near(b.top, 8, 2), `left ${Math.round(b.left)}, top ${Math.round(b.top)}`);

    // The seek bar and the buttons keep their own press: dragging the slider seeks, it doesn't move the player.
    const before = await box(page);
    const slider = await centre(page, "input[type=range]");
    await mouseDrag(page, slider, { x: slider.x + 60, y: slider.y + 120 });
    const after = await box(page);
    check("desktop: dragging the seek bar doesn't move the player", near(before.left, after.left, 1) && near(before.top, after.top, 1));

    // A tap on Play/Pause toggles and doesn't move it.
    const toggle = "section[aria-label='Now playing'] button[aria-label='Play'], section[aria-label='Now playing'] button[aria-label='Pause']";
    const labelBefore = await page.$eval(toggle, (el) => el.getAttribute("aria-label"));
    await page.click(toggle);
    await wait(150);
    const labelAfter = await page.$eval(toggle, (el) => el.getAttribute("aria-label"));
    const tapped = await box(page);
    check("desktop: a tap on play/pause doesn't move it", near(tapped.left, after.left, 1) && near(tapped.top, after.top, 1));
    check("desktop: a tap on play/pause still works", labelBefore !== labelAfter, `${labelBefore} -> ${labelAfter}`);

    // Keyboard: focus the grip and use the arrow keys.
    await page.focus("button[aria-label='Move player']");
    const keyBefore = await box(page);
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowDown");
    const keyAfter = await box(page);
    check("desktop: the grip moves it with the arrow keys", near(keyAfter.left - keyBefore.left, 16, 1) && near(keyAfter.top - keyBefore.top, 16, 1), `dx ${Math.round(keyAfter.left - keyBefore.left)}, dy ${Math.round(keyAfter.top - keyBefore.top)}`);

    // It is remembered.
    const placed = await box(page);
    await page.reload();
    await page.waitForSelector("section[aria-label='Now playing']");
    await wait(150);
    const restored = await box(page);
    check("desktop: stays where it was left after a reload", near(restored.left, placed.left, 2) && near(restored.top, placed.top, 2), `${Math.round(restored.left)},${Math.round(restored.top)} vs ${Math.round(placed.left)},${Math.round(placed.top)}`);

    // Minimise in the far corner, grow back: it must not poke off screen.
    await mouseDrag(page, await centre(page, TITLE), { x: 1279, y: 799 });
    await page.click("button[aria-label='Minimise player']");
    await wait(150);
    let bubble = await box(page);
    check("desktop: minimised it is a 56px round button", near(bubble.width, 56, 1) && near(bubble.height, 56, 1), `${Math.round(bubble.width)}x${Math.round(bubble.height)}`);
    await page.click("button[aria-label='Expand player']");
    await wait(200);
    const grown = await box(page);
    check("desktop: growing back in a corner keeps it on screen", onScreen(grown), `right ${Math.round(grown.right)}/${grown.vw}, bottom ${Math.round(grown.bottom)}/${grown.vh}`);

    // The window gets smaller than where it was left.
    await page.setViewport({ width: 500, height: 400 });
    await wait(250);
    const small = await box(page);
    check("desktop: a smaller window pulls it back on screen", onScreen(small), `right ${Math.round(small.right)}/${small.vw}, bottom ${Math.round(small.bottom)}/${small.vh}`);
    await page.close();
  }

  // ---- phone, touch
  {
    const page = await open({ width: 390, height: 780, isMobile: true, hasTouch: true });
    let b = await box(page);
    check("phone: fits the width with a margin", b.width <= 390 - 15 && b.left >= 7 && b.right <= 383, `${Math.round(b.width)}px wide`);

    const start = await centre(page, TITLE);
    const touchDrag = async (from, to) => {
      await page.touchscreen.touchStart(from.x, from.y);
      await page.touchscreen.touchMove((from.x + to.x) / 2, (from.y + to.y) / 2);
      await page.touchscreen.touchMove(to.x, to.y);
      await page.touchscreen.touchEnd();
      await wait(100);
    };
    const scrollBefore = await page.evaluate(() => scrollY);
    await touchDrag(start, { x: start.x, y: start.y + 500 });
    b = await box(page);
    check("phone: a finger drags it down the screen", near(b.top, 10 + 500, 20), `top ${Math.round(b.top)}`);
    check("phone: dragging it doesn't scroll the page", (await page.evaluate(() => scrollY)) === scrollBefore);

    await touchDrag(await centre(page, TITLE), { x: 20, y: 5000 });
    b = await box(page);
    check("phone: can't be dragged off the screen", onScreen(b), `left ${Math.round(b.left)}, bottom ${Math.round(b.bottom)}/${b.vh}`);

    // Minimised, the play button is also the handle: drag it, and tap it.
    await page.tap("button[aria-label='Minimise player']");
    await wait(150);
    const bubble = await box(page);
    const play = "section[aria-label='Now playing'] button[aria-label='Play'], section[aria-label='Now playing'] button[aria-label='Pause']";
    const handle = await centre(page, play);
    await touchDrag(handle, { x: handle.x + 100, y: handle.y - 300 });
    const moved = await box(page);
    check("phone: the minimised button can be dragged by the play button", near(moved.left - bubble.left, 100, 6) && near(moved.top - bubble.top, -300, 6), `dx ${Math.round(moved.left - bubble.left)}, dy ${Math.round(moved.top - bubble.top)}`);
    const labelBefore = await page.$eval(play, (el) => el.getAttribute("aria-label"));
    await page.tap(play);
    await wait(150);
    const labelAfter = await page.$eval(play, (el) => el.getAttribute("aria-label"));
    check("phone: a tap on the minimised button plays or pauses", labelBefore !== labelAfter, `${labelBefore} -> ${labelAfter}`);
    await page.close();
  }
} finally {
  await browser.close();
}

console.log(failures ? `\n${failures} check(s) failed` : "\nAll mini player checks passed");
process.exit(failures ? 1 : 0);
