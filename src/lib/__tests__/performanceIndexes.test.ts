/** @jest-environment node */
import { ensurePerformanceIndexes, isCovered, PERFORMANCE_INDEXES } from "@/lib/performanceIndexes";

const fakeDb = (existing: Record<string, { key: Record<string, number>; collation?: object }[]>) => {
  const created: string[] = [];
  const db = {
    listCollections: ({ name }: { name: string }) => ({ toArray: async () => (name in existing ? [{ name }] : []) }),
    collection: (name: string) => ({
      indexes: async () => existing[name] ?? [],
      createIndex: async (_key: unknown, opts: { name: string }) => {
        created.push(`${name}.${opts.name}`);
      },
    }),
  };
  return { db: db as never, created };
};

it("has unique names and no duplicate key per collection", () => {
  const names = PERFORMANCE_INDEXES.map((i) => i.name);
  expect(new Set(names).size).toBe(names.length);
  const keys = PERFORMANCE_INDEXES.map((i) => `${i.collection}:${JSON.stringify(i.key)}`);
  expect(new Set(keys).size).toBe(keys.length);
});

it("treats an existing index with the same keys as covering, whatever its name or uniqueness", () => {
  const wanted = { collection: "Followers", key: { followerId: 1, followedId: 1 }, name: "x" } as const;
  expect(isCovered(wanted, [{ key: { followerId: 1, followedId: 1 } }])).toBe(true);
  expect(isCovered(wanted, [{ key: { followedId: 1, followerId: 1 } }])).toBe(false);
  expect(isCovered(wanted, [{ key: { followerId: 1 } }])).toBe(false);
});

it("needs the matching collation for a case-insensitive index", () => {
  const wanted = PERFORMANCE_INDEXES.find((i) => i.collation)!;
  expect(isCovered(wanted, [{ key: wanted.key }])).toBe(false);
  expect(isCovered(wanted, [{ key: wanted.key, collation: wanted.collation }])).toBe(true);
});

it("builds only what is missing, and builds nothing on a dry run", async () => {
  const existing = { Followers: [{ key: { followerId: 1, followedId: 1 } }] };
  const dry = fakeDb(existing);
  const dryReport = await ensurePerformanceIndexes(dry.db, { dryRun: true });
  expect(dry.created).toEqual([]);
  expect(dryReport.find((r) => r.name === "perf_followers_pair")?.status).toBe("exists");
  expect(dryReport.find((r) => r.name === "perf_posts_postid")?.status).toBe("would-create");

  const real = fakeDb(existing);
  await ensurePerformanceIndexes(real.db);
  expect(real.created).toContain("Posts.perf_posts_postid");
  expect(real.created).not.toContain("Followers.perf_followers_pair");
});

it("reports a failing index and keeps going", async () => {
  const { db } = fakeDb({});
  const broken = {
    ...(db as object),
    collection: (name: string) => ({
      indexes: async () => [],
      createIndex: async () => {
        if (name === "Posts") throw new Error("boom");
      },
    }),
  } as never;
  const reports = await ensurePerformanceIndexes(broken);
  expect(reports.some((r) => r.status === "failed" && r.error === "boom")).toBe(true);
  expect(reports.some((r) => r.status === "created")).toBe(true);
});

it("indexes explore's kind tabs with the kind first and newest after it", () => {
  const kinds = PERFORMANCE_INDEXES.filter((i) => Object.keys(i.key)[0] === "MediaKind");
  expect(kinds.map((i) => i.collection).sort()).toEqual(["Posts", "Posts_Shares"]);
  for (const index of kinds) expect(Object.keys(index.key)).toEqual(["MediaKind", "TimeOfPost", "_id"]);
});
