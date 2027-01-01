/**
 * Real-browser check for the video call screen: `npm run check:call-feeds`.
 *
 * Builds the real CallOverlay with the project's Tailwind CSS and plays fake video feeds in Chrome:
 * switching the main picture in a one-to-one and a group call, and the minimized card (shows the
 * picture, drags with mouse and finger without opening the call, stays on screen, opens on a tap).
 * Then a real connection between two people, one of them without a camera (`peers.js`).
 *
 * Needs Chrome or Chromium (CHROME_PATH, or the usual places). Skips without one unless
 * --require-browser is passed. SHOTS=<folder> saves screenshots.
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
  const message = "No Chrome or Chromium found (set CHROME_PATH). Skipping the call feeds check.";
  console.log(requireBrowser ? `FAIL ${message}` : `SKIP ${message}`);
  process.exit(requireBrowser ? 1 : 0);
}

const out = mkdtempSync(join(tmpdir(), "velo-call-feeds-"));
const cssPath = join(root, "src/app/globals.css");
const css = await postcss([tailwind({ base: root })]).process(readFileSync(cssPath, "utf8"), { from: cssPath });
writeFileSync(join(out, "page.css"), css.css);
await esbuild.build({
  entryPoints: { page: join(here, "entry.jsx"), peers: join(here, "peers.js") },
  outdir: out,
  entryNames: "[name]",
  bundle: true,
  jsx: "automatic",
  tsconfig: join(root, "tsconfig.json"),
  nodePaths: [join(root, "node_modules")],
  define: { "process.env.NODE_ENV": '"production"' },
  loader: { ".css": "empty" },
  // lib/utils pulls in Node's crypto for helpers the call screen never calls; Next's browser build copes, this one stubs it.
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

const open = async (viewport, query = "") => {
  const page = await browser.newPage();
  await page.setViewport(viewport);
  await page.goto(`file://${join(out, "index.html")}${query}`);
  await page.evaluate(() => localStorage.clear());
  await page.waitForSelector("[role=dialog] video");
  await playing(page);
  return page;
};
/** Waits until every visible video has a picture. */
const playing = (page) =>
  page.waitForFunction(
    () => {
      const all = [...document.querySelectorAll("video")];
      return all.length > 0 && all.every((v) => v.videoWidth > 0 && !v.paused);
    },
    { timeout: 8000 }
  );
const feeds = (page) =>
  page.evaluate(() =>
    [...document.querySelectorAll("video")]
      .map((v) => {
        const r = v.getBoundingClientRect();
        return { fit: getComputedStyle(v).objectFit, color: v.srcObject.color, area: r.width * r.height, inside: r.left >= 0 && r.right <= innerWidth + 1 };
      })
      .sort((a, b) => b.area - a.area)
  );
const tap = async (page, label, touch) => {
  const selector = `[aria-label="${label}"]`;
  await page.waitForSelector(selector);
  await (touch ? page.tap(selector) : page.click(selector));
  await wait(150);
};
const shot = (page, name) =>
  process.env.SHOTS ? page.screenshot({ path: join(process.env.SHOTS, `${name}.png`) }) : undefined;
const CARD = "[aria-label^='Ongoing video call']";
const box = (page) =>
  page.$eval(CARD, (el) => {
    const r = el.getBoundingClientRect();
    return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, x: r.left + r.width / 2, y: r.top + r.height / 2, vw: innerWidth, vh: innerHeight };
  });
const onScreen = (b) => b.left >= 7 && b.top >= 7 && b.right <= b.vw - 7 && b.bottom <= b.vh - 7;
const BLUE = "#1d4ed8", GREEN = "#15803d", RED = "#be123c";

try {
  for (const [name, viewport] of [
    ["phone", { width: 390, height: 844, isMobile: true, hasTouch: true }],
    ["desktop", { width: 1280, height: 800 }],
  ]) {
    const touch = !!viewport.hasTouch;
    const page = await open(viewport);
    let f = await feeds(page);
    check(`${name}: the other person fills the screen`, f[0].color === BLUE && near(f[0].area, viewport.width * viewport.height, 50));
    // Tall pictures (from phones) fit a phone; a computer's window would crop them to a strip, and the reverse.
    check(`${name}: a phone's picture ${touch ? "fills the screen" : "is shown whole"}`, f[0].fit === (touch ? "cover" : "contain") && f[1].fit === "cover", f[0].fit);
    for (const query of ["?landscape", "?landscape&group", "?group"]) {
      const s = await open(viewport, query);
      await wait(150);
      await shot(s, `${name}-shape${query.replace(/\W/g, "-")}`);
      if (query === "?landscape") {
        const [main] = await feeds(s);
        check(`${name}: a computer's picture ${touch ? "is shown whole" : "fills the screen"}`, main.fit === (touch ? "contain" : "cover"), main.fit);
        await s.setViewport(touch ? { ...viewport, width: 844, height: 390 } : { width: 500, height: 900 });
        await wait(200);
        const [turned] = await feeds(s);
        check(`${name}: it follows when the ${touch ? "phone is turned" : "window is reshaped"}`, turned.fit === (touch ? "cover" : "contain"), turned.fit);
      }
      await s.close();
    }
    for (const [kind, query, pick] of [["speakers", "", "Headphones"], ["Android routes", "?android", "Speakerphone"]]) {
      const s = await open(touch ? { ...viewport, width: 360 } : viewport, query);
      await s.waitForSelector('[aria-label="Sound"]');
      const ends = await s.$$eval("[aria-label=Mute],[aria-label='Camera off'],[aria-label=Cameras],[aria-label=Sound],[aria-label=End]", (all) =>
        all.map((e) => e.parentElement.getBoundingClientRect()).map((r) => [r.left, r.right])
      );
      check(`${name}, ${kind}: all five buttons fit side by side`, ends.length === 5 && ends[0][0] >= 0 && ends[4][1] <= (touch ? 360 : viewport.width) && ends.every((e, i) => !i || e[0] >= ends[i - 1][1]));
      await tap(s, "Sound", touch);
      const choose = `::-p-xpath(//button[@role='radio'][contains(., '${pick}')])`;
      const options = await s.$$eval("[role=radio]", (all) => all.length);
      await (touch ? s.tap(choose) : s.click(choose));
      await wait(150);
      const picked = await s.$$eval("[role=radio][aria-checked=true]", (all) => all.map((e) => e.textContent).join());
      const sink = await s.evaluate(() => window.sinks?.at(-1));
      check(`${name}, ${kind}: the sound can be moved`, options === 2 && picked === pick && (kind !== "speakers" || sink === "hp"), `${options} ${picked} ${sink}`);
      await shot(s, `${name}-sound-${query ? "android" : "speakers"}`);
      await s.close();
    }
    await tap(page, "Focus on your video", touch);
    await playing(page);
    f = await feeds(page);
    check(`${name}: tapping the corner swaps the feeds`, f[0].color === RED && f[1].color === BLUE);
    await shot(page, `${name}-dm-self`);
    await tap(page, "Focus on Ada", touch);
    await playing(page);
    f = await feeds(page);
    check(`${name}: tapping it again swaps back`, f[0].color === BLUE && f[1].color === RED);

    await tap(page, "Minimize call", touch);
    await playing(page);
    f = await feeds(page);
    let b = await box(page);
    check(`${name}: the minimized card plays the feed`, f.length === 1 && f[0].color === BLUE && onScreen(b));
    await shot(page, `${name}-card`);

    const to = { x: 120, y: 200 };
    if (touch) {
      const client = await page.createCDPSession();
      const send = (type, p) => client.send("Input.dispatchTouchEvent", { type, touchPoints: p ? [p] : [] });
      await send("touchStart", { x: b.x, y: b.y });
      for (let i = 1; i <= 8; i++) await send("touchMove", { x: b.x + ((to.x - b.x) * i) / 8, y: b.y + ((to.y - b.y) * i) / 8 });
      await send("touchEnd");
    } else {
      await page.mouse.move(b.x, b.y);
      await page.mouse.down();
      await page.mouse.move(to.x, to.y, { steps: 8 });
      await page.mouse.up();
    }
    await wait(200);
    check(`${name}: dragging the card does not open the call`, !!(await page.$(CARD)));
    b = await box(page);
    check(`${name}: the card follows the drag`, near(b.x, to.x) && near(b.y, to.y), `${Math.round(b.x)},${Math.round(b.y)}`);

    await tap(page, "Return to call", touch);
    check(`${name}: a tap returns to the call`, !!(await page.$("[role=dialog]")));
    await tap(page, "Minimize call", touch);
    const again = await box(page);
    check(`${name}: the card remembers its place`, near(again.x, b.x) && near(again.y, b.y));
    await page.focus(`${CARD} [aria-label="Return to call"]`);
    await page.keyboard.press("Enter");
    await wait(100);
    check(`${name}: Enter returns to the call`, !!(await page.$("[role=dialog]")));
    await page.close();

    const g = await open(viewport, "?group");
    await shot(g, `${name}-group-grid`);
    await tap(g, "Focus on Bola", touch);
    await playing(g);
    f = await feeds(g);
    check(`${name}: a group member can be focused`, f.length === 4 && f[0].color === GREEN && f[0].area > 3 * f[1].area);
    await shot(g, `${name}-group-focus`);
    await tap(g, "Focus on your video", touch);
    f = await feeds(g);
    check(`${name}: your own feed can be focused in a group`, f[0].color === RED);
    await tap(g, "Show everyone", touch);
    check(`${name}: back to the grid`, !(await g.$('[aria-label="Show everyone"]')));
    await g.close();
  }
} finally {
  await browser.close();
}

const media = await puppeteer.launch({
  executablePath: chrome,
  headless: true,
  args: ["--no-sandbox", "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", "--autoplay-policy=no-user-gesture-required"],
});
try {
  writeFileSync(join(out, "peers.html"), `<!doctype html><script src="peers.js"></script>`);
  const page = await media.newPage();
  await page.goto(`file://${join(out, "peers.html")}`);
  for (const who of ["caller", "joiner"]) {
    const r = await page.evaluate((name) => window.callBetween(name), who);
    check(`${who} without a camera: is told why`, /No camera was found/.test(r.why), r.why);
    check(`${who} without a camera: both hear each other`, r.sound);
    check(`${who} without a camera: still sees the other`, r.sees);
    check(`${who} without a camera: can turn one on later`, r.later);
  }
} finally {
  await media.close();
}
console.log(failures ? `${failures} failed` : "All good");
process.exit(failures ? 1 : 0);
