import { markSplashSeen, readSplashSeen, shouldPlaySplash, SPLASH_KEY, splashInitScript } from "../splashIntro";

describe("splash intro rules", () => {
  it("plays once per session and never with reduced motion", () => {
    expect(shouldPlaySplash({ seen: false, reducedMotion: false })).toBe(true);
    expect(shouldPlaySplash({ seen: true, reducedMotion: false })).toBe(false);
    expect(shouldPlaySplash({ seen: false, reducedMotion: true })).toBe(false);
  });

  it("remembers it for the session", () => {
    sessionStorage.clear();
    expect(readSplashSeen()).toBe(false);
    markSplashSeen();
    expect(readSplashSeen()).toBe(true);
  });

  it("the inline script uses the same key and reduced-motion rule", () => {
    expect(splashInitScript).toContain(SPLASH_KEY);
    expect(splashInitScript).toContain("prefers-reduced-motion: reduce");
  });
});
