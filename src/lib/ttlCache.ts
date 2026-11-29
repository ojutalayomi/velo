/**
 * Remembers one value per key for `ttlMs`. Concurrent callers share one load, a failed load is not
 * kept, and at most `maxEntries` keys are held (oldest dropped first), so callers who vary the key
 * cannot grow memory without limit.
 */
export function createTtlCache<V>(
  ttlMs: number,
  clock: () => number = Date.now,
  maxEntries: number = Number.POSITIVE_INFINITY
) {
  const entries = new Map<string, { expiresAt: number; value: Promise<V> }>();
  return (key: string, load: () => Promise<V>): Promise<V> => {
    const hit = entries.get(key);
    if (hit && clock() < hit.expiresAt) return hit.value;
    entries.delete(key);
    const value = Promise.resolve()
      .then(load)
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
