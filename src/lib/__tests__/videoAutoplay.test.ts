import { autoplayAllowed, getVideoAutoplay, parseVideoAutoplay, setVideoAutoplay } from "../videoAutoplay";

describe("video autoplay", () => {
  it("defaults to Wi-Fi only and ignores junk", () => {
    expect(parseVideoAutoplay(null)).toBe("wifi");
    expect(parseVideoAutoplay("sometimes")).toBe("wifi");
    expect(parseVideoAutoplay("never")).toBe("never");
  });

  it("decides from the choice and the connection", () => {
    expect(autoplayAllowed("never", { type: "wifi" })).toBe(false);
    expect(autoplayAllowed("always", { type: "cellular" })).toBe(true);
    expect(autoplayAllowed("always", { saveData: true })).toBe(false);
    expect(autoplayAllowed("wifi", { type: "wifi" })).toBe(true);
    expect(autoplayAllowed("wifi", { type: "cellular" })).toBe(false);
    expect(autoplayAllowed("wifi", { effectiveType: "2g" })).toBe(false);
    expect(autoplayAllowed("wifi", { effectiveType: "4g" })).toBe(true);
    // Safari has no connection info.
    expect(autoplayAllowed("wifi", undefined)).toBe(true);
  });

  it("remembers the choice on this device", () => {
    setVideoAutoplay("never");
    expect(getVideoAutoplay()).toBe("never");
  });
});
