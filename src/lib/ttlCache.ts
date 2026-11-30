/**
 * Remembers one value per key for `ttlMs`. Concurrent callers share one load, a failed load is not
 * kept, and at most `maxEntries` keys are held (oldest dropped first), so callers who vary the key
 * cannot grow memory without limit.
 */
export function createTtlCache<V>(
  ttlMs: number,
  clock: () => number = Date.now,
  maxEntries: number = Number.POSITIVE_INFINITY,
  /** Return false for a value that should not be remembered (for example "not found"). */
  keep: (value: V) => boolean = () => true
) {
  const entries = new Map<string, { expiresAt: number; value: Promise<V> }>();
  return (key: string, load: () => Promise<V>): Promise<V> => {
    const hit = entries.get(key);
    if (hit && clock() < hit.expiresAt) return hit.value;
    entries.delete(key);
    const value = Promise.resolve()
      .then(load)
      .then((result) => {
        if (!keep(result) && entries.get(key)?.value === value) entries.delete(key);
        return result;
      })
      .catch((error: unknown) => {
        if (entries.get(key)?.value === value) entries.delete(key);
        throw error;
      });
    entries.set(key, { expiresAt: clock() + ttlMs, value });
    while (entries.size > maxEntries) {
      const oldest = entries.keys().next().value;
      if (oldest === undefined) break;
      entries.delete(oldest);
    }
    return value;
  };
}

/**
 * Callers who ask for the same key while a load is running share it; nothing is kept afterwards,
 * so every later call reads fresh data. For counts that must be exact but are asked for in bursts.
 */
export function createSingleFlight<V>() {
  const running = new Map<string, Promise<V>>();
  return (key: string, load: () => Promise<V>): Promise<V> => {
    const existing = running.get(key);
    if (existing) return existing;
    const started = Promise.resolve()
      .then(load)
      .finally(() => running.delete(key));
    running.set(key, started);
    return started;
  };
}
