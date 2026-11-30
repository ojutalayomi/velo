/**
 * Runs `run` once, a random moment after the first `trigger()`; triggers that arrive while it is
 * waiting are folded into that one run. After a server restart every connected client reconnects
 * at the same instant, and each one asks for the same thing; spreading those asks over a couple of
 * seconds keeps the burst from landing on the database together.
 */
export function createJitteredRunner(
  run: () => void,
  maxDelayMs: number,
  random: () => number = Math.random
) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return {
    trigger() {
      if (timer !== undefined) return;
      timer = setTimeout(() => {
        timer = undefined;
        run();
      }, Math.floor(random() * maxDelayMs));
    },
    cancel() {
      if (timer !== undefined) clearTimeout(timer);
      timer = undefined;
    },
  };
}
