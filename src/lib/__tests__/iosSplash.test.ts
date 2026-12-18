/**
 * @jest-environment node
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { iosStartupImages } from "../iosSplash";

const pngSize = (file: string) => {
  const bytes = readFileSync(join(process.cwd(), "public", file));
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
};

describe("iOS startup images", () => {
  const images = iosStartupImages();

  it("has one query per device and orientation, none repeated", () => {
    expect(images.length).toBeGreaterThan(20);
    expect(new Set(images.map((image) => image.media)).size).toBe(images.length);
  });

  it("matches a device by its CSS size, pixel ratio and orientation", () => {
    const iphone = images.find((image) => image.href === "/splash/launch-1170x2532.png");
    expect(iphone?.media).toBe(
      "(device-width: 390px) and (device-height: 844px) and (-webkit-device-pixel-ratio: 3) and (orientation: portrait)"
    );
    const ipadLandscape = images.find((image) => image.href === "/splash/launch-2732x2048.png");
    expect(ipadLandscape?.media).toBe(
      "(device-width: 1366px) and (device-height: 1024px) and (-webkit-device-pixel-ratio: 2) and (orientation: landscape)"
    );
  });

  it("every picture exists and is exactly the size its query promises", () => {
    for (const image of images) {
      expect({ href: image.href, ...pngSize(image.href) }).toEqual({
        href: image.href,
        width: image.width,
        height: image.height,
      });
    }
  });
});
