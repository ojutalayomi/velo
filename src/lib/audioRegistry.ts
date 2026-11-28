/*
 * One thing plays at a time. Every player calls `claimPlayback` when it starts, which pauses
 * whichever player was going before, so two voice notes (or a voice note and a post's audio)
 * never talk over each other.
 */
let current: HTMLMediaElement | null = null;

export function claimPlayback(element: HTMLMediaElement) {
  if (current && current !== element && !current.paused) current.pause();
  current = element;
}

export function releasePlayback(element: HTMLMediaElement) {
  if (current === element) current = null;
}
