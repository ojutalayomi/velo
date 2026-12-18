/**
 * The logo intro after the OS splash: once per browser session, never for someone who asked their
 * system for less motion. The root layout's inline script applies the same rule before first paint
 * (it can't import this file), so keep the two in step.
 */
export const SPLASH_KEY = "velo:splash-seen";
/** About the length of the logo's entrance animation. */
export const SPLASH_MS = 2800;
export const SPLASH_FADE_MS = 250;
/** If the logo image hasn't loaded by then, play anyway. */
export const SPLASH_IMAGE_WAIT_MS = 1500;

export function shouldPlaySplash({ seen, reducedMotion }: { seen: boolean; reducedMotion: boolean }): boolean {
  return !seen && !reducedMotion;
}

/** The inline script for <head>: marks <html data-splash> when the intro should play. */
export const splashInitScript = `(function(){try{var r=window.matchMedia("(prefers-reduced-motion: reduce)").matches;if(!r&&!sessionStorage.getItem("${SPLASH_KEY}")){document.documentElement.setAttribute("data-splash","1");}}catch(e){}})();`;

export function readSplashSeen(): boolean {
  try {
    return sessionStorage.getItem(SPLASH_KEY) === "1";
  } catch {
    return false;
  }
}

export function markSplashSeen(): void {
  try {
    sessionStorage.setItem(SPLASH_KEY, "1");
  } catch {
    /* it will play again next load; harmless */
  }
}
