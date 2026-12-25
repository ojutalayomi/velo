/**
 * Real-browser check that Back closes what is open: `npm run check:overlay-back`.
 *
 * jsdom's history is only an approximation, and Base UI's popups behave differently under a real
 * finger. This builds the real dialog, alert, drawer, popover, menu, select and full-screen sheet
 * with the project's Tailwind CSS, opens each by touch in Chrome and goes back.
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
  const message = "No Chrome or Chromium found (set CHROME_PATH). Skipping the overlay back check.";
  console.log(requireBrowser ? `FAIL ${message}` : `SKIP ${message}`);
  process.exit(requireBrowser ? 1 : 0);
}

const out = mkdtempSync(join(tmpdir(), "velo-overlay-back-"));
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
  // lib/utils pulls in Node's crypto for helpers the popups never call; Next's browser build copes, this one stubs it.
  alias: { crypto: join(root, "qa/mini-player/crypto-stub.js") },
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
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const open = async (touch) => {
  const page = await browser.newPage();
  await page.setViewport({ width: 390, height: 844, isMobile: touch, hasTouch: touch });
  await page.goto(`file://${join(out, "index.html")}`);
  await page.waitForSelector("#dialog");
  return page;
};
// Visible, not just present: a closed select keeps its list in the page, hidden.
const shows = (page, name) =>
  page.evaluate((n) => Boolean(document.querySelector(`[data-inside="${n}"]`)?.checkVisibility({ visibilityProperty: true })), name);
const until = async (page, name, visible) => {
  for (let i = 0; i < 40 && (await shows(page, name)) !== visible; i++) await wait(50);
  return (await shows(page, name)) === visible;
};
const show = async (page, name) => {
  await page.tap(`#${name}`);
  const ok = await until(page, name, true);
  await wait(300); // let it finish opening
  return ok;
};
const back = async (page) => {
  await page.evaluate(() => history.back());
  await wait(250);
};
const at = (page) => page.evaluate(() => location.hash);

const kinds = ["dialog", "alert", "drawer", "popover", "menu", "select", "sheet"];
await Promise.all(
  kinds.map(async (name) => {
    const page = await open(true);
    const opened = await show(page, name);
    await back(page);
    const closed = await until(page, name, false);
    check(`${name}: Back closes it and stays on the page`, opened && closed && (await at(page)) === "#page", await at(page));
    await back(page);
    check(`${name}: the next Back leaves the page`, (await at(page)) === "#before", await at(page));
    await page.close();
  })
);

{
  const page = await open(true);
  await show(page, "drawer");
  const opened = await show(page, "nested");
  await back(page);
  check("nested: Back closes only the dialog on top", opened && (await until(page, "nested", false)) && (await shows(page, "drawer")));
  await back(page);
  check("nested: Back again closes the drawer", (await until(page, "drawer", false)) && (await at(page)) === "#page", await at(page));
  await page.close();
}
{
  const page = await open(true);
  await show(page, "dialog");
  await page.keyboard.press("Escape");
  await until(page, "dialog", false);
  await back(page);
  check("closed another way: one Back leaves the page", (await at(page)) === "#before", await at(page));
  await page.close();
}
{
  const page = await open(true);
  await show(page, "menu");
  await page.tap("#go");
  await wait(300);
  const went = await at(page);
  await back(page);
  check("menu item that opens a page: one Back returns", went === "#settings" && (await at(page)) === "#page", `${went} then ${await at(page)}`);
  await page.close();
}
{
  const page = await open(false);
  await page.click("#dialog");
  await until(page, "dialog", true);
  await back(page);
  check("with a mouse: Back is the browser's own", (await at(page)) === "#before", await at(page));
  await page.close();
}

await browser.close();
console.log(failures ? `${failures} failed` : "All good");
process.exit(failures ? 1 : 0);
