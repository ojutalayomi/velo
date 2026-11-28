/**
 * An in-memory stand-in for the database handle `consumeThrottles` uses. It reproduces the one
 * Mongo behaviour the limiter relies on: a full bucket no longer matches the update, so the
 * upsert collides on `_id` (duplicate key) and the attempt is refused.
 */
export function createThrottleDb(extra: Record<string, unknown> = {}) {
  const buckets = new Map<string, number>();
  const db = {
    client: {},
    databaseName: "test",
    collection: (name: string) =>
      name in extra
        ? extra[name]
        : {
            createIndex: async () => "ok",
            findOneAndUpdate: async (filter: { _id: string; count: { $lt: number } }) => {
              const count = buckets.get(filter._id) ?? 0;
              if (count >= filter.count.$lt) throw Object.assign(new Error("E11000 duplicate key"), { code: 11000 });
              buckets.set(filter._id, count + 1);
              return { count: count + 1 };
            },
          },
  };
  return { db, buckets };
}
