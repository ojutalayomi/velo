/**
 * Keeps one loaded value for `ttlMs`. Callers who arrive while it loads share that load, a failed
 * load is not kept (the next call tries again), and an expired value is never served instead of an
 * error. `reset()` forgets the value now, and a load that started before the reset cannot put its
 * older answer back.
 *
 * `get(arg)` hands `arg` to `load`, for a load that needs to know something only the caller has
 * (such as the time the caller is working to). Only the call that starts a load is heard: calls
 * served from the kept value, or from a load already running, ignore theirs.
 */
export function createRefreshCache<T, A = void>(
  load: (arg: A) => Promise<T>,
  ttlMs: number,
  clock: () => number = Date.now
) {
  let cached: { value: T; expiresAt: number } | undefined;
  let inFlight: Promise<T> | undefined;
  let generation = 0;

  const get = (arg: A): Promise<T> => {
    if (cached && clock() < cached.expiresAt) return Promise.resolve(cached.value);
    if (inFlight) return inFlight;
    const startedIn = generation;
    const pending: Promise<T> = Promise.resolve()
      .then(() => load(arg))
      .then((value) => {
        if (startedIn === generation) cached = { value, expiresAt: clock() + ttlMs };
        return value;
      })
      .finally(() => {
        if (inFlight === pending) inFlight = undefined;
      });
    inFlight = pending;
    return pending;
  };
  get.reset = () => {
    generation++;
    cached = undefined;
    inFlight = undefined;
  };
  return get;
}
