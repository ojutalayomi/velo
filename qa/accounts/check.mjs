/**
 * Real-browser check for the phone account screens and the logo intro: `npm run check:accounts`.
 *
 * Builds the real Login (welcome screen + form), ForgotPassword wrapper and SplashIntro with the
 * project's real Tailwind CSS (Next, redux and next-auth are stubbed in ./stubs) and drives them in
 * Chrome at phone and desktop sizes: the welcome screen at /accounts and the form at /accounts/login, 48 px touch targets,
 * 16 px inputs (no iOS zoom), no sideways scroll, `backto` carried through, Terms/Privacy links,
 * the intro playing once per session (skipped on a second load, on tap, and for reduced motion), and
 * the desktop card staying as it was. Screenshots go to the temp folder printed at the end.
 *
 * Needs Chrome or Chromium (CHROME_PATH, or the usual places). Skips without one unless
 * --require-browser is passed.
 */
import esbuild from "esbuild";
import http from "node:http";
import { existsSync, mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, extname, join, resolve } from "node:path";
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
].filter(Boolean).find((path) => existsSync(path));
if (!chrome) {
  const message = "No Chrome or Chromium found (set CHROME_PATH). Skipping the accounts check.";
  console.log(requireBrowser ? `FAIL ${message}` : `SKIP ${message}`);
  process.exit(requireBrowser ? 1 : 0);
}

const out = mkdtempSync(join(tmpdir(), "velo-accounts-"));
const stub = (name) => join(here, "stubs", name);
const cssPath = join(root, "src/app/globals.css");
writeFileSync(join(out, "page.css"), (await postcss([tailwind({ base: root })]).process(readFileSync(cssPath, "utf8"), { from: cssPath })).css);
await esbuild.build({
  entryPoints: [join(here, "entry.jsx")], outfile: join(out, "page.js"), bundle: true, jsx: "automatic",
  tsconfig: join(root, "tsconfig.json"), nodePaths: [join(root, "node_modules")],
  define: { "process.env.NODE_ENV": '"production"' },
  loader: { ".css": "empty", ".png": "dataurl" },
  alias: {
    crypto: join(root, "qa/mini-player/crypto-stub.js"),
    "next/navigation": stub("navigation.js"), "next/link": stub("link.jsx"), "next/image": stub("image.jsx"),
    "next-auth/react": stub("nextauth.js"),
    "@/redux/hooks": stub("redux.js"), "@/redux/signupSlice": stub("empty.js"), "@/redux/userSlice": stub("empty.js"),
    "@/lib/signInReset": stub("empty.js"), "@/components/SignInController": stub("empty.js"),
  },
  logLevel: "error",
});
// The same inline script the root layout runs before first paint (src/lib/splashIntro.ts).
writeFileSync(join(out, "index.html"), `<!doctype html><html class="dark"><head><meta name="viewport" content="width=device-width,initial-scale=1"><script>(function(){try{var r=window.matchMedia("(prefers-reduced-motion: reduce)").matches;if(!r&&!sessionStorage.getItem("velo:splash-seen")){document.documentElement.setAttribute("data-splash","1");}}catch(e){}})();</script><link rel="stylesheet" href="/page.css"><style>html,body{margin:0}</style></head><body><div id="root"></div><script src="/page.js"></script></body></html>`);

const isFile = (f) => { try { return statSync(f).isFile(); } catch { return false; } };
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png" };
const server = http.createServer((req, res) => {
  const path = new URL(req.url, "http://x").pathname;
  const file = path !== "/" && isFile(join(out, path)) ? join(out, path) : isFile(join(root, "public", path)) ? join(root, "public", path) : join(out, "index.html");
  res.setHeader("content-type", types[extname(file)] || "text/html");
  res.end(readFileSync(file));
}).listen(0);
const base = `http://localhost:${server.address().port}`;
const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ["--no-sandbox"] });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0; const check = (n, ok, d = "") => { if (!ok) fails++; console.log(`${ok ? "PASS" : "FAIL"} ${n}${d ? " (" + d + ")" : ""}`); };
const open = async (path, vp, opts = {}) => {
  const p = await browser.newPage(); p.on("pageerror", (e) => console.log("PAGEERROR", e.message)); p.on("console", (m) => m.type() === "error" && console.log("CONSOLE", m.text()));
  await p.setViewport(vp); if (opts.reduced) await p.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
  await p.goto(base + path); return p;
};
const phone = { width: 390, height: 844, hasTouch: true, isMobile: true, deviceScaleFactor: 2 };
try {
  // Splash
  let p = await open("/accounts?x=1", phone); await wait(500);
  check("splash visible at start", await p.evaluate(() => { const e = document.getElementById("splash-intro"); return !!e && getComputedStyle(e).display === "flex"; }));
  await p.screenshot({ path: join(out, "splash.png") });
  await wait(3600);
  check("splash gone after it plays", await p.evaluate(() => !document.getElementById("splash-intro")));
  check("seen flag set", await p.evaluate(() => sessionStorage.getItem("velo:splash-seen") === "1"));
  await p.reload(); await wait(400);
  check("second load skips splash", await p.evaluate(() => !document.getElementById("splash-intro")));
  await p.close();
  p = await open("/accounts", phone); await wait(500);
  await p.touchscreen.tap(200, 400); await wait(500);
  check("tap skips splash", await p.evaluate(() => !document.getElementById("splash-intro")));
  await p.close();
  p = await open("/accounts", phone, { reduced: true }); await wait(400);
  check("reduced motion: no splash", await p.evaluate(() => !document.getElementById("splash-intro")));
  await p.close();

  // Welcome
  p = await open("/accounts?backto=%2Fchats", phone); await p.evaluate(() => sessionStorage.setItem("velo:splash-seen", "1")); await p.reload(); await wait(800);
  await p.screenshot({ path: join(out, "welcome.png") });
  const m = await p.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth, texts: [...document.querySelectorAll("a,button")].filter((e) => e.offsetParent).map((e) => [e.textContent.trim(), Math.round(e.getBoundingClientRect().height), e.getAttribute("href")]) }));
  check("welcome: no horizontal overflow", m.sw <= m.cw, `${m.sw}/${m.cw}`);
  const create = m.texts.find((t) => t[0] === "Create an account"), login = m.texts.find((t) => t[0] === "Log in");
  check("welcome: buttons >= 48px", create?.[1] >= 48 && login?.[1] >= 48, JSON.stringify([create, login]));
  check("welcome keeps backto", create?.[2].includes("backto=%2Fchats") && login?.[2] === "/accounts/login?backto=%2Fchats");
  check("welcome: terms and privacy links", m.texts.some((t) => t[2] === "/terms") && m.texts.some((t) => t[2] === "/privacy"));
  check("welcome: form hidden", await p.evaluate(() => !document.querySelector('input[name="password"]')?.offsetParent));
  await p.tap('a[href^="/accounts/login"]'); await wait(800);
  await p.screenshot({ path: join(out, "form.png") });
  const f = await p.evaluate(() => { const i = [...document.querySelectorAll("input")].filter((e) => e.offsetParent); const b = document.querySelector('button[type=submit]'); return { inputs: i.map((e) => [e.name, Math.round(e.getBoundingClientRect().height), getComputedStyle(e).fontSize]), submit: Math.round(b.getBoundingClientRect().height), sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth, back: document.querySelector('a[aria-label=Back]')?.getAttribute("href") }; });
  check("form: inputs >= 48px and 16px text", f.inputs.length >= 2 && f.inputs.every((i) => i[1] >= 48 && parseFloat(i[2]) >= 16), JSON.stringify(f.inputs));
  check("form: submit >= 48px", f.submit >= 48, String(f.submit));
  check("form: no overflow", f.sw <= f.cw);
  check("form: back goes to /accounts with backto", f.back === "/accounts?backto=%2Fchats", f.back);
  await p.close();

  // Light + forgot password on phone
  p = await open("/?page=forgot", phone); await p.evaluate(() => { sessionStorage.setItem("velo:splash-seen", "1"); document.documentElement.classList.remove("dark"); }); await p.reload(); await p.evaluate(() => document.documentElement.classList.remove("dark")); await wait(600);
  await p.screenshot({ path: join(out, "forgot-light.png") });
  await p.close();

  // Desktop unchanged: form visible, card, no hero
  p = await open("/accounts?backto=%2Fchats", { width: 1100, height: 800 }); await p.evaluate(() => sessionStorage.setItem("velo:splash-seen", "1")); await p.reload(); await wait(800);
  check("desktop: /accounts goes on to the login form, keeping backto", await p.evaluate(() => location.pathname === "/accounts/login" && location.search === "?backto=%2Fchats"), await p.evaluate(() => location.pathname + location.search));
  await p.screenshot({ path: join(out, "desktop.png") });
  check("desktop: form visible, welcome hidden", await p.evaluate(() => !!document.querySelector('input[name="password"]')?.offsetParent && ![...document.querySelectorAll("a")].some((a) => a.textContent.trim() === "Create an account" && a.offsetParent)));
  check("desktop: hero hidden", await p.evaluate(() => !document.querySelector('img[src*="logo-animated"]')?.offsetParent));
  await p.close();
} finally { await browser.close(); server.close(); }
console.log(fails ? `${fails} FAILED` : "ALL PASSED", `(screenshots in ${out})`);
process.exit(fails ? 1 : 0);
