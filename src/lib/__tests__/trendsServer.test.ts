/** @jest-environment node */
import type { Db } from "mongodb";

import { getHiddenTrendKeys } from "../hiddenTrends";
import { MongoDBClient } from "../mongodb";
import { TREND_CACHE_TTL_MS, type TrendsResponse } from "../trends";
import {
  createTrendsCache,
  eligiblePostsFilter,
  ensureTrendIndexes,
  getPublicTrends,
  getTrendsSnapshot,
  loadTrendsSnapshot,
  resetTrendBaseline,
  TREND_BASELINE_SCAN_LIMIT,
  TREND_INDEX_NAME,
  TREND_QUERY_MAX_TIME_MS,
  TREND_SCAN_LIMIT,
} from "../trendsServer";

jest.mock("../mongodb", () => ({ MongoDBClient: jest.fn() }));
jest.mock("../hiddenTrends", () => ({
  ...jest.requireActual("../hiddenTrends"),
  getHiddenTrendKeys: jest.fn(),
}));

const now = new Date("2026-11-02T12:00:00.000Z");
const snapshot: TrendsResponse = {
  data: [{ tag: "velo", postCount: 4, authorCount: 3 }],
  windowHours: 24,
  generatedAt: now.toISOString(),
};

/** A cursor that can be read to an array or iterated, like the driver's. */
function cursorOf(docs: unknown[]) {
  return {
    toArray: jest.fn().mockResolvedValue(docs),
    async *[Symbol.asyncIterator]() {
      yield* docs;
    },
  };
}

function database(client = {}, databaseName = "trends") {
  const createIndex = jest.fn().mockResolvedValue(TREND_INDEX_NAME);
  const find = jest.fn().mockImplementation(() => cursorOf([]));
  const collection = jest.fn().mockReturnValue({ createIndex, find });
  const db = { client, databaseName, collection } as unknown as Db;
  return { db, createIndex, collection, find };
}

const tagged = (author: string, tag: string) => ({
  UserId: author,
  Caption: `#${tag}`,
  TimeOfPost: "2026-11-02T11:00:00.000Z",
});

describe("which posts take part in trends", () => {
  it("matches only public, published, original posts that a moderator has not hidden", () => {
    const filter = eligiblePostsFilter({ from: new Date(now.getTime() - 86_400_000), to: now, includeEnd: true });
    expect(filter).toEqual({
      Visibility: "everyone",
      scheduledFor: { $exists: false },
      hidden: { $ne: true },
      Type: "post",
      UserId: { $type: "string" },
      TimeOfPost: { $gte: "2026-11-01T12:00:00.000Z", $lte: now.toISOString() },
    });
    expect(JSON.stringify(filter)).not.toMatch(/unionWith|lookup|Analytics|Likes|Bookmarks|Shares|Comments/);
  });

  it("leaves out the end of a half-open range, so the baseline never overlaps the last 24 hours", () => {
    const filter = eligiblePostsFilter({ from: new Date(0), to: now });
    expect(filter.TimeOfPost).toEqual({ $gte: new Date(0).toISOString(), $lt: now.toISOString() });
  });
});

describe("loading a snapshot", () => {
  beforeEach(() => {
    resetTrendBaseline();
    jest.spyOn(console, "error").mockImplementation(() => {});
    jest.spyOn(console, "warn").mockImplementation(() => {});
  });
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  function connect(handle: ReturnType<typeof database>) {
    const init = jest.fn().mockResolvedValue({ getDb: async () => handle.db });
    jest.mocked(MongoDBClient).mockImplementation(() => ({ init }) as unknown as MongoDBClient);
  }

  it("reads only Posts, newest first through the index, with only the fields trends use", async () => {
    const handle = database();
    connect(handle);
    await loadTrendsSnapshot();
    expect(handle.collection.mock.calls.every(([name]) => name === "Posts")).toBe(true);
    const [window, baseline] = handle.find.mock.calls;
    for (const [, options] of [window, baseline]) {
      expect(options).toMatchObject({
        projection: { _id: 0, UserId: 1, Caption: 1, TimeOfPost: 1 },
        sort: { TimeOfPost: -1 },
        hint: TREND_INDEX_NAME,
        collation: { locale: "simple" },
        maxTimeMS: TREND_QUERY_MAX_TIME_MS,
      });
    }
    expect(window[1].limit).toBe(TREND_SCAN_LIMIT);
    expect(baseline[1].limit).toBe(TREND_BASELINE_SCAN_LIMIT);
    // The two ranges meet at the start of the window and do not overlap.
    expect(baseline[0].TimeOfPost.$lt).toBe(window[0].TimeOfPost.$gte);
  });

  describe("the history and the last 24 hours never overlap", () => {
    // Only the clock is faked: nothing here waits on a timer.
    const clockOnly: Parameters<typeof jest.useFakeTimers>[0] = {
      now,
      doNotFake: [
        "hrtime",
        "nextTick",
        "performance",
        "queueMicrotask",
        "requestAnimationFrame",
        "cancelAnimationFrame",
        "requestIdleCallback",
        "cancelIdleCallback",
        "setImmediate",
        "clearImmediate",
        "setInterval",
        "clearInterval",
        "setTimeout",
        "clearTimeout",
      ],
    };

    it("ends the history where the window starts, however long the reads take", async () => {
      jest.useFakeTimers(clockOnly);
      const handle = database();
      // Every read takes five milliseconds, so a history that looked at the clock for itself, after
      // the window had been asked for, would end later than the window starts.
      handle.find.mockImplementation(() => {
        jest.setSystemTime(Date.now() + 5);
        return cursorOf([]);
      });
      connect(handle);
      await loadTrendsSnapshot();
      const [window, history] = handle.find.mock.calls;
      expect(history[0].TimeOfPost.$lt).toBe(window[0].TimeOfPost.$gte);
    });

    it("keeps a history read earlier for the hour, and it still ends before a later window starts", async () => {
      jest.useFakeTimers(clockOnly);
      const handle = database();
      connect(handle);
      await loadTrendsSnapshot();
      jest.setSystemTime(now.getTime() + 30 * 60_000);
      await loadTrendsSnapshot();
      // Two window reads, one history read, and the second window starts after the history ends.
      expect(handle.find).toHaveBeenCalledTimes(3);
      const [, history, laterWindow] = handle.find.mock.calls;
      expect(laterWindow[0].TimeOfPost.$gte > history[0].TimeOfPost.$lt).toBe(true);
    });
  });

  it("ranks hashtags from the window and describes the result", async () => {
    const handle = database();
    handle.find.mockImplementationOnce(() =>
      cursorOf([tagged("a", "velo"), tagged("b", "velo"), tagged("c", "velo"), tagged("a", "solo")])
    );
    connect(handle);
    const result = await loadTrendsSnapshot();
    expect(result.data).toEqual([{ tag: "velo", kind: "hashtag", postCount: 3, authorCount: 3 }]);
    expect(result.windowHours).toBe(24);
    expect(new Date(result.generatedAt).toISOString()).toBe(result.generatedAt);
    expect(result.inference).toEqual({ enabled: false, baselineDays: 0, baselinePosts: 0 });
  });

  it("trims authors, so ' a ' and 'a' are one person, and skips posts without a usable author", async () => {
    const handle = database();
    handle.find.mockImplementationOnce(() =>
      cursorOf([tagged("a", "velo"), tagged(" a ", "velo"), tagged("b", "velo"), tagged("   ", "velo")])
    );
    connect(handle);
    expect((await loadTrendsSnapshot()).data).toEqual([]);
  });

  it("still shows hashtags when the history cannot be read", async () => {
    const handle = database();
    handle.find.mockImplementationOnce(() =>
      cursorOf([tagged("a", "velo"), tagged("b", "velo"), tagged("c", "velo")])
    );
    handle.find.mockImplementationOnce(() => {
      throw new Error("baseline offline");
    });
    connect(handle);
    const result = await loadTrendsSnapshot();
    expect(result.data).toHaveLength(1);
    expect(result.inference.enabled).toBe(false);
    expect(console.error).toHaveBeenCalled();
  });

  it("does not keep a failed history read: the next snapshot tries again", async () => {
    const handle = database();
    handle.find.mockImplementationOnce(() => cursorOf([]));
    handle.find.mockImplementationOnce(() => {
      throw new Error("baseline offline");
    });
    connect(handle);
    await loadTrendsSnapshot();
    handle.find.mockClear();
    await loadTrendsSnapshot();
    expect(handle.find).toHaveBeenCalledTimes(2);
  });

  it("reads the history once an hour, not on every snapshot", async () => {
    const handle = database();
    connect(handle);
    await loadTrendsSnapshot();
    await loadTrendsSnapshot();
    // Two window reads, one history read.
    expect(handle.find).toHaveBeenCalledTimes(3);
  });

  it("warns when the newest posts alone fill the scan limit", async () => {
    const handle = database();
    handle.find.mockImplementationOnce(() =>
      cursorOf(Array.from({ length: TREND_SCAN_LIMIT }, (_, i) => tagged(`u${i}`, "x")))
    );
    connect(handle);
    await loadTrendsSnapshot();
    expect(console.warn).toHaveBeenCalledWith(expect.stringContaining(String(TREND_SCAN_LIMIT)));
  });

  it("fails, rather than returning an empty list, when the posts cannot be read", async () => {
    const handle = database();
    handle.find.mockImplementationOnce(() => {
      throw new Error("posts offline");
    });
    connect(handle);
    await expect(loadTrendsSnapshot()).rejects.toThrow("posts offline");
  });
});

describe("the list the public sees", () => {
  it("leaves out hidden terms, and sends only the public fields", async () => {
    const handle = database();
    handle.find.mockImplementation(() =>
      cursorOf(["velo", "oops"].flatMap((tag) => ["a", "b", "c"].map((u) => tagged(u, tag))))
    );
    jest.mocked(MongoDBClient).mockImplementation(
      () => ({ init: async () => ({ getDb: async () => handle.db }) }) as unknown as MongoDBClient
    );
    jest.mocked(getHiddenTrendKeys).mockResolvedValue(new Set(["oops"]));
    resetTrendBaseline();
    getTrendsSnapshot.reset();
    const result = await getPublicTrends();
    expect(result.data.map((trend) => trend.tag)).toEqual(["velo"]);
    expect(Object.keys(result).sort()).toEqual(["data", "generatedAt", "windowHours"]);
  });
});

describe("trends index initialization", () => {
  it("coalesces per actual Mongo client/database, across wrapper instances", async () => {
    const first = database();
    const same = database(first.db.client);
    const pending = ensureTrendIndexes(first.db);
    expect(ensureTrendIndexes(same.db)).toBe(pending);
    await pending;
    await ensureTrendIndexes(first.db);
    expect(first.createIndex).toHaveBeenCalledTimes(1);
    expect(first.createIndex).toHaveBeenCalledWith(
      { Visibility: 1, Type: 1, TimeOfPost: -1 },
      expect.objectContaining({ name: TREND_INDEX_NAME, maxTimeMS: TREND_QUERY_MAX_TIME_MS })
    );
    expect(same.createIndex).not.toHaveBeenCalled();
    const otherDatabase = database(first.db.client, "other");
    const otherClient = database();
    await Promise.all([ensureTrendIndexes(otherDatabase.db), ensureTrendIndexes(otherClient.db)]);
    expect(otherDatabase.createIndex).toHaveBeenCalledTimes(1);
    expect(otherClient.createIndex).toHaveBeenCalledTimes(1);
  });

  it("retries failed index setup instead of retaining a rejected promise", async () => {
    const { db, createIndex } = database();
    createIndex.mockRejectedValueOnce(new Error("index unavailable"));
    await expect(ensureTrendIndexes(db)).rejects.toThrow("index unavailable");
    await ensureTrendIndexes(db);
    expect(createIndex).toHaveBeenCalledTimes(2);
  });
});

describe("process snapshot cache", () => {
  it("coalesces concurrent requests, reuses a full snapshot, and refreshes at exactly five minutes", async () => {
    let time = 0;
    const load = jest.fn().mockResolvedValue(snapshot);
    const get = createTrendsCache(load, () => time);
    const first = get();
    expect(get()).toBe(first);
    expect(await first).toBe(snapshot);
    time = TREND_CACHE_TTL_MS - 1;
    expect(await get()).toBe(snapshot);
    expect(load).toHaveBeenCalledTimes(1);
    time++;
    const refresh = get();
    expect(get()).toBe(refresh);
    await refresh;
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("coalesces failures but allows retries, including after an expired snapshot", async () => {
    let time = 0;
    const load = jest.fn().mockRejectedValueOnce(new Error("offline")).mockResolvedValue(snapshot);
    const get = createTrendsCache(load, () => time);
    const failure = get();
    expect(get()).toBe(failure);
    await expect(failure).rejects.toThrow("offline");
    await expect(get()).resolves.toBe(snapshot);
    time = TREND_CACHE_TTL_MS;
    load.mockRejectedValueOnce(new Error("refresh failed"));
    await expect(get()).rejects.toThrow("refresh failed");
    await expect(get()).resolves.toBe(snapshot);
    expect(load).toHaveBeenCalledTimes(4);
  });

  it("also clears in-flight state when the loader throws synchronously", async () => {
    const load = jest
      .fn()
      .mockImplementationOnce(() => {
        throw new Error("sync");
      })
      .mockResolvedValue(snapshot);
    const get = createTrendsCache(load);
    await expect(get()).rejects.toThrow("sync");
    await expect(get()).resolves.toBe(snapshot);
  });
});
