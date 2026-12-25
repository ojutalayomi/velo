/**
 * Real-browser check of the chat input on phones: `npm run check:chat-composer`.
 *
 * Desktop Chrome has no on-screen keyboard, so this fakes one the way phones report it: focusing a
 * field shrinks `visualViewport` a moment later (and slides the page up), nothing else changes.
 * It checks that the header stays on screen, that the emoji and attach panels take the keyboard's
 * place without moving the input, that Back closes them, and that the camera (Chrome's test one) takes
 * a photo into the preview and is switched off afterwards.
 *
 * Needs Chrome or Chromium (CHROME_PATH, or the usual places). Skips without one unless
 * --require-browser is passed.
 */
import esbuild from "esbuild";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import http from "node:http";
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
  const message = "No Chrome or Chromium found (set CHROME_PATH). Skipping the chat composer check.";
  console.log(requireBrowser ? `FAIL ${message}` : `SKIP ${message}`);
  process.exit(requireBrowser ? 1 : 0);
}

const out = mkdtempSync(join(tmpdir(), "velo-chat-composer-"));
const cssPath = join(root, "src/app/globals.css");
const [css] = await Promise.all([
  postcss([tailwind({ base: root })]).process(readFileSync(cssPath, "utf8"), { from: cssPath }),
  esbuild.build({
    entryPoints: [join(here, "entry.jsx")],
    outfile: join(out, "page.js"),
    bundle: true,
    jsx: "automatic",
    tsconfig: join(root, "tsconfig.json"),
    nodePaths: [join(root, "node_modules")],
    define: {
      "process.env.NODE_ENV": '"production"',
      "process.env.NEXT_PUBLIC_KLIPY_APP_KEY": '"test"',
      "process.env": "{}",
    },
    loader: { ".css": "empty", ".png": "dataurl" },
    alias: {
      crypto: join(root, "qa/mini-player/crypto-stub.js"),
      "next/navigation": join(root, "qa/accounts/stubs/navigation.js"),
    },
    logLevel: "error",
    plugins: [
      {
        name: "stub-message-tab",
        setup(build) {
          build.onResolve({ filter: /(^|\/)MessageTab$/ }, () => ({ path: join(root, "qa/message-list/stub-tab.jsx") }));
        },
      },
    ],
  }),
]);
const inputCss = readFileSync(join(root, "node_modules/@ojutalayomi/react-textarea-enhanced/dist/index.css"), "utf8");
writeFileSync(join(out, "page.css"), css.css + inputCss);

const KEYBOARD = 340;
const fakeKeyboard = `(() => {
  const vv = Object.assign(new EventTarget(), { height: innerHeight, scale: 1, pageTop: 0, offsetTop: 0 });
  Object.defineProperty(window, "visualViewport", { value: vv });
  window.__slide = 0;
  let timer;
  const later = (open) => { clearTimeout(timer); timer = setTimeout(() => {
    vv.height = innerHeight - (open ? ${KEYBOARD} : 0);
    vv.pageTop = vv.offsetTop = open ? window.__slide : 0;
    vv.dispatchEvent(new Event("resize"));
  }, 200); };
  const typing = (el) => el?.matches?.("textarea,input:not([type=file])");
  document.addEventListener("focusin", (e) => typing(e.target) && later(true));
  document.addEventListener("focusout", () => setTimeout(() => typing(document.activeElement) || later(false)));
})();`;
const html = `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><script>${fakeKeyboard}</script>
<link rel="stylesheet" href="/page.css"><style>html,body{margin:0}</style></head>
<body><div id="root" class="overflow-hidden"></div><script src="/page.js"></script></body></html>`;
const server = http
  .createServer((req, res) => {
    const path = new URL(req.url, "http://x").pathname;
    const type = { "/page.js": "text/javascript", "/page.css": "text/css" }[path];
    res.setHeader("content-type", type ?? "text/html");
    res.end(type ? readFileSync(join(out, path)) : html);
  })
  .listen(0);

const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ["--no-sandbox", "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] });
let failures = 0;
const check = (name, ok, detail = "") => {
  if (!ok) failures++;
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` (${detail})` : ""}`);
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const HEIGHT = 844;
const EMOJI = 'button[aria-label="Emoji, GIFs and stickers"]';
const near = (a, b) => Math.abs(a - b) <= 2;

const open = async () => {
  const context = await browser.createBrowserContext(); // own storage: the keyboard height is remembered
  const page = await context.newPage();
  page.on("pageerror", (error) => { failures++; console.error(`Page error: ${error.message}`); });
  await page.setViewport({ width: 390, height: HEIGHT, isMobile: true, hasTouch: true });
  // The result must not depend on the network (emoji pictures, GIFs). SHOTS=<folder> saves
  // screenshots, and those do load them.
  await page.setRequestInterception(true);
  page.on("request", (r) => (process.env.SHOTS || r.url().startsWith("http://localhost") ? r.continue() : r.abort()));
  await page.goto(`http://localhost:${server.address().port}/before`);
  await page.goto(`http://localhost:${server.address().port}/chats/c1`);
  await page.waitForSelector("textarea");
  await wait(600);
  return page;
};
const measure = (page) =>
  page.evaluate(() => {
    const rect = (s) => document.querySelector(s)?.getBoundingClientRect();
    const scroller = document.querySelector("[data-virtuoso-scroller]");
    return {
      header: rect("#header").top,
      input: rect("textarea").bottom,
      button: rect("#scroll-button").bottom,
      panel: rect(".composer-panel")?.height ?? null,
      gap: scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight,
      path: location.pathname,
    };
  });
/** Records every position the input takes, frame by frame, while `action` plays out. */
const inputTravel = async (page, action, ms = 700) => {
  await page.evaluate(() => {
    window.__seen = [];
    const tick = () => {
      window.__seen.push(document.querySelector("textarea").getBoundingClientRect().bottom);
      window.__raf = requestAnimationFrame(tick);
    };
    tick();
  });
  await action();
  await wait(ms);
  return page.evaluate(() => {
    cancelAnimationFrame(window.__raf);
    return Math.max(...window.__seen) - Math.min(...window.__seen);
  });
};

const flows = [
  async () => {
    const page = await open();
    await page.tap("textarea");
    await wait(900);
    let m = await measure(page);
    check("keyboard: header stays at the top", near(m.header, 0), `${m.header}px`);
    check("keyboard: input sits just above it", m.input <= HEIGHT - KEYBOARD && m.input > HEIGHT - KEYBOARD - 40, `${m.input}px`);
    check("keyboard: still on the newest message", m.gap <= 2, `${m.gap}px away`);
    if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, "keyboard.png") });

    const up = await inputTravel(page, () => page.tap(EMOJI));
    m = await measure(page);
    check("keyboard to emoji: input does not move", up <= 2, `${up}px`);
    check("emoji: panel is as tall as the keyboard", near(m.panel, KEYBOARD), `${m.panel}px`);
    check("emoji: header stays, list on the newest message", near(m.header, 0) && m.gap <= 2, `${m.header}px, ${m.gap}px`);
    check("emoji: jump-to-bottom button is above the panel", m.button <= HEIGHT - KEYBOARD, `${m.button}px`);
    await page.waitForSelector(".composer-panel .epr-emoji-native, .composer-panel [data-unified]", { timeout: 5000 }).catch(() => {});
    if (process.env.SHOTS) { await wait(3000); await page.screenshot({ path: join(process.env.SHOTS, "emoji.png") }); }

    const swap = await inputTravel(page, () => page.tap('button[aria-label="Attach"]'));
    check("emoji to attach: input does not move", swap <= 2, `${swap}px`);
    if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, "attach.png") });

    const down = await inputTravel(page, () => page.tap("textarea"));
    m = await measure(page);
    check("panel to keyboard: input does not move", down <= 2, `${down}px`);
    check("panel to keyboard: panel is gone", m.panel === null);
  },
  async () => {
    const page = await open();
    await page.tap(EMOJI);
    await wait(500);
    const opened = (await measure(page)).panel;
    await page.evaluate(() => history.back());
    await wait(400);
    const m = await measure(page);
    check("Back closes the panel and stays in the chat", opened > 100 && m.panel === null && m.path === "/chats/c1", `${opened}, ${m.panel}, ${m.path}`);
    await page.evaluate(() => history.back());
    await wait(400);
    check("the next Back leaves the chat", await page.evaluate(() => location.pathname === "/before"));
  },
  async () => {
    const page = await open();
    await page.tap(EMOJI);
    await wait(400);
    await page.evaluate(() => [...document.querySelectorAll(".composer-panel button")].find((b) => b.textContent === "GIFs").click());
    await page.waitForSelector(".composer-panel input");
    await page.tap(".composer-panel input");
    await wait(900);
    const box = await page.evaluate(() => document.querySelector(".composer-panel input").getBoundingClientRect().toJSON());
    const m = await measure(page);
    check("GIF search: its box is visible above the keyboard", box.top > m.input && box.bottom <= HEIGHT - KEYBOARD, `${box.top} to ${box.bottom}`);
    check("GIF search: header and panel stay", near(m.header, 0) && m.panel > 150, `${m.header}, ${m.panel}`);
  },
  async () => {
    const page = await open();
    // Keep hold of every camera stream, to see that none is left running.
    await page.evaluate(() => {
      window.__tracks = [];
      const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
      navigator.mediaDevices.getUserMedia = async (c) => {
        const stream = await real(c);
        window.__tracks.push(...stream.getTracks());
        return stream;
      };
    });
    const live = () => page.evaluate(() => window.__tracks.filter((t) => t.readyState === "live").length);
    const shutter = 'button[aria-label="Take photo"]:not([disabled])';
    await page.tap('button[aria-label="Open camera"]');
    await page.waitForSelector(shutter, { timeout: 8000 });
    await wait(400);
    if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, "camera.png") });
    check("camera: running while its screen is open", (await live()) === 1);
    await page.evaluate(() => history.back());
    await wait(500);
    check("camera: Back closes it and switches it off", !(await page.$(shutter)) && (await live()) === 0);

    await page.tap('button[aria-label="Open camera"]');
    await page.waitForSelector(shutter, { timeout: 8000 });
    await wait(400);
    await page.tap(shutter);
    await page.waitForSelector('img[alt^="photo-"]', { timeout: 5000 });
    await wait(500);
    const size = await page.evaluate(() => { const i = document.querySelector('img[alt^="photo-"]'); return [i.naturalWidth, i.naturalHeight]; });
    check("camera: the photo opens in the preview", size[0] > 0 && size[1] > 0, size.join("x"));
    check("camera: off after the photo", (await live()) === 0);

    // A second one, from inside the preview: the first must still be there.
    await page.evaluate(() => [...document.querySelectorAll("[role=dialog] button")].find((b) => b.querySelector(".lucide-plus")).click());
    await wait(500);
    await page.evaluate(() => [...document.querySelectorAll("button")].filter((b) => b.textContent.trim() === "Camera").pop().click());
    await page.waitForSelector(shutter, { timeout: 8000 });
    await wait(400);
    await page.tap(shutter);
    await wait(900);
    const count = await page.evaluate(() => document.querySelectorAll('button[aria-label^="Show photo-"]').length);
    check("camera: a second photo joins the first", count === 2, `${count}`);
    if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, "preview.png") });
  },
  async () => {
    // A browser that slides the page up and will not slide it back: the chat follows the visible part.
    const page = await open();
    await page.evaluate(() => { window.__slide = 200; });
    await page.tap("textarea");
    await wait(700);
    const m = await measure(page);
    check("page slid by the browser: header is at the top of the visible part", near(m.header, 200), `${m.header}px`);
    await page.evaluate(() => document.activeElement.blur());
    await wait(500);
    const after = await measure(page);
    check("keyboard closed: back to the full screen", near(after.header, 0) && after.input > HEIGHT - 40, `${after.header}, ${after.input}`);
  },
];
try {
  // One after another: a page in the background gets no animation frames.
  for (const flow of flows) await flow();
} finally {
  await browser.close();
  server.close();
}
console.log(failures ? `\n${failures} check(s) failed` : "\nAll chat composer checks passed");
process.exit(failures ? 1 : 0);
