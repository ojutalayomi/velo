/**
 * Writes the iOS launch pictures into public/splash/: `npm run gen:splash`.
 *
 * One solid black PNG per device size in src/lib/iosSplashDevices.json (portrait, and landscape for
 * iPads). They are black on purpose: the logo intro (SplashIntro) starts on black and animates the
 * logo in, so a launch picture with the logo on it would vanish and pop again. Black also matches
 * the manifest's background_color. Uses `sharp`, which Next already installs.
 *
 * Add a device to the JSON, run this, and commit the new files. src/lib/iosSplash.ts builds the
 * <link> tags from the same list.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const devices = JSON.parse(readFileSync(join(root, "src/lib/iosSplashDevices.json"), "utf8"));
const out = join(root, "public/splash");
mkdirSync(out, { recursive: true });

const sizes = new Set();
for (const { w, h, ratio, landscape } of devices) {
  sizes.add(`${w * ratio}x${h * ratio}`);
  if (landscape) sizes.add(`${h * ratio}x${w * ratio}`);
}
for (const size of sizes) {
  const [width, height] = size.split("x").map(Number);
  const png = await sharp({ create: { width, height, channels: 3, background: "#000000" } })
    .png({ palette: true, compressionLevel: 9 })
    .toBuffer();
  writeFileSync(join(out, `launch-${size}.png`), png);
}
console.log(`Wrote ${sizes.size} launch pictures to public/splash/`);
