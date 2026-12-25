/**
 * Real-browser layout check for the chat message list: `npm run check:message-list`.
 *
 * jsdom has no layout, so unit tests cannot notice when the list collapses to its content's
 * height (which once left a blank pane and made the list grow instead of scroll). This builds
 * the real MessageList with the project's real Tailwind CSS, opens it in Chrome at phone and
 * desktop sizes, and checks the list fills its space and scrolls from the newest message.
 *
 * Needs a Chrome or Chromium: set CHROME_PATH, or it looks in the usual places. Without one it
 * skips (exit 0), unless --require-browser is passed (then it fails).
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

const CHROME_CANDIDATES = [
  process.env.CHROME_PATH,
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/Applications/Chromium.app/Contents/MacOS/Chromium",
  "/usr/bin/google-chrome",
  "/usr/bin/google-chrome-stable",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
].filter(Boolean);

const chrome = CHROME_CANDIDATES.find((path) => existsSync(path));
if (!chrome) {
  const message = "No Chrome or Chromium found (set CHROME_PATH). Skipping the message list layout check.";
  console.log(requireBrowser ? `FAIL ${message}` : `SKIP ${message}`);
  process.exit(requireBrowser ? 1 : 0);
}

// Build the page: the real component and CSS, with only the message row stubbed.
const out = mkdtempSync(join(tmpdir(), "velo-message-list-"));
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
  // lib/utils pulls in Node's crypto for helpers the list never calls; Next's browser build copes, this one stubs it.
  alias: { crypto: join(root, "qa/mini-player/crypto-stub.js") },
  logLevel: "error",
  plugins: [
    {
      name: "stub-message-tab",
      setup(build) {
        build.onResolve({ filter: /(^|\/)MessageTab$/ }, () => ({ path: join(here, "stub-tab.jsx") }));
      },
    },
  ],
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

const VIEWPORTS = [
  { label: "phone 390x700", width: 390, height: 700, mobile: true },
  { label: "desktop 1280x880", width: 1280, height: 880, mobile: false },
];
const SIZES = [
  { label: "long history", count: 400 },
  { label: "3 messages", count: 3 },
];

try {
  for (const viewport of VIEWPORTS) {
    for (const size of SIZES) {
      const name = `${viewport.label}, ${size.label}`;
      const page = await browser.newPage();
      // Otherwise a list that fails to render only shows up as a timeout below.
      page.on("pageerror", (error) => console.error(`Page error: ${error.message}`));
      await page.setViewport({ width: viewport.width, height: viewport.height, isMobile: viewport.mobile });
      await page.goto(`file://${join(out, "index.html")}#count=${size.count}`);
      await page.reload(); // the hash alone does not reload the page
      await page.waitForSelector("[data-virtuoso-scroller]");
      await new Promise((resolve) => setTimeout(resolve, 700)); // the list measures its rows after mounting

      const m = await page.evaluate((lastId) => {
        const box = document.querySelector("[data-testid='message-list']").getBoundingClientRect();
        const scroller = document.querySelector("[data-virtuoso-scroller]");
        const rect = scroller.getBoundingClientRect();
        const last = document.getElementById(lastId)?.getBoundingClientRect();
        return {
          boxHeight: box.height,
          scrollerHeight: rect.height,
          scrollerBottom: rect.bottom,
          boxBottom: box.bottom,
          scrollable: scroller.scrollHeight > scroller.clientHeight,
          gapToBottom: scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight,
          rows: document.querySelectorAll("[id^='m']").length,
          lastVisible: !!last && last.top >= rect.top - 1 && last.bottom <= rect.bottom + 1,
          pageHeight: innerHeight,
        };
      }, `m${size.count - 1}`);

      // 56 + 40 + 64 px of bars; the list gets everything else.
      const expected = m.pageHeight - 160;
      check(`${name}: the list fills the space left in the page`, Math.abs(m.boxHeight - expected) <= 2, `box ${Math.round(m.boxHeight)}px, expected ${expected}px`);
      check(`${name}: the scroller fills its box`, Math.abs(m.scrollerHeight - m.boxHeight) <= 1 && Math.abs(m.scrollerBottom - m.boxBottom) <= 1, `scroller ${Math.round(m.scrollerHeight)}px in ${Math.round(m.boxHeight)}px`);
      check(`${name}: opens on the newest message`, m.lastVisible, `gap to bottom ${Math.round(m.gapToBottom)}px`);
      if (size.count > 100) {
        check(`${name}: scrolls inside its box`, m.scrollable);
        check(`${name}: mounts only a window of the history`, m.rows > 0 && m.rows < 80, `${m.rows} rows`);
      }
      await page.close();
    }
  }
} finally {
  await browser.close();
}

console.log(failures ? `\n${failures} check(s) failed` : "\nAll layout checks passed");
process.exit(failures ? 1 : 0);
