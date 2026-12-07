/**
 * @jest-environment node
 *
 * Runs the real trends aggregation (`loadTrendsSnapshot`) against a real MongoDB, which the other
 * trends tests mock. It starts its own throwaway `mongod` on a random localhost port with a temp
 * data directory, so it never touches `.env.local`, Atlas or any database you already have.
 *
 * Needs a `mongod` binary: on PATH, or point `MONGOD_PATH` at it. Without one the suite is
 * skipped (shown as skipped, not passed). `REQUIRE_MONGOD=1` makes a missing binary a failure.
 *
 *   NODE_ENV=test npx jest --forceExit src/lib/__tests__/trendsMongo.integration.test.ts
 */
import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import net from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { type Collection, type Db, MongoClient, ObjectId } from "mongodb";

import { TREND_MAX_LIMIT, TREND_MIN_AUTHORS, TREND_WINDOW_HOURS } from "../trends";
import {
  buildTrendsPipeline,
  ensureTrendIndexes,
  loadTrendsSnapshot,
  TREND_INDEX_NAME,
} from "../trendsServer";

// loadTrendsSnapshot opens its own connection through MongoDBClient; hand it the test database.
const mockHarness: { db?: Db } = {};
jest.mock("../mongodb", () => ({
  MongoDBClient: class {
    async init() {
      return { getDb: async () => mockHarness.db };
    }
  },
}));

const MONGOD = process.env.MONGOD_PATH || "mongod";
const hasMongod = spawnSync(MONGOD, ["--version"], { stdio: "ignore", timeout: 10_000 }).status === 0;

if (!hasMongod && process.env.REQUIRE_MONGOD) {
  it("finds a mongod binary (REQUIRE_MONGOD is set)", () => {
    throw new Error(`Could not run "${MONGOD} --version". Install MongoDB or set MONGOD_PATH.`);
  });
}

const describeWithMongo = hasMongod ? describe : describe.skip;

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address() as net.AddressInfo;
      server.close(() => resolve(port));
    });
  });
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function startMongod() {
  const dbPath = mkdtempSync(join(tmpdir(), "velo-trends-mongo-"));
  const port = await freePort();
  const child: ChildProcess = spawn(
    MONGOD,
    [
      "--dbpath", dbPath,
      "--port", String(port),
      "--bind_ip", "127.0.0.1",
      "--nounixsocket",
      "--wiredTigerCacheSizeGB", "0.25",
    ],
    { stdio: "ignore" }
  );
  let exitCode: number | null | undefined;
  child.once("exit", (code) => {
    exitCode = code;
  });
  // Last resort if jest is killed before afterAll runs.
  const killOnExit = () => child.kill("SIGKILL");
  process.once("exit", killOnExit);

  const stop = async (client?: MongoClient) => {
    await client?.close().catch(() => undefined);
    if (exitCode === undefined) {
      const exited = new Promise<void>((resolve) => child.once("exit", () => resolve()));
      child.kill("SIGTERM");
      await Promise.race([exited, sleep(10_000)]);
    }
    process.off("exit", killOnExit);
    rmSync(dbPath, { recursive: true, force: true });
  };

  const url = `mongodb://127.0.0.1:${port}`;
  const deadline = Date.now() + 30_000;
  for (;;) {
    if (exitCode !== undefined) {
      await stop();
      throw new Error(`mongod exited during startup with code ${exitCode}`);
    }
    try {
      const client = await MongoClient.connect(url, { serverSelectionTimeoutMS: 500 });
      return { client, stop: () => stop(client) };
    } catch (error) {
      if (Date.now() > deadline) {
        await stop();
        throw error;
      }
      await sleep(200);
    }
  }
}

const HOUR = 3_600_000;
const MINUTE = 60_000;
/** Times are relative to the real clock because loadTrendsSnapshot reads `new Date()` itself. */
const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * MINUTE).toISOString();

type Doc = Record<string, unknown>;
let sequence = 0;
/** A post that qualifies for trends unless `override` breaks one rule. */
function post(author: unknown, caption: unknown, override: Doc = {}): Doc {
  sequence += 1;
  const doc: Doc = {
    PostID: `post-${sequence}`,
    UserId: author,
    Caption: caption,
    Visibility: "everyone",
    Type: "post",
    TimeOfPost: minutesAgo(60),
    ...override,
  };
  // Lets a test drop a field entirely, e.g. { Caption: undefined }.
  for (const key of Object.keys(doc)) if (doc[key] === undefined) delete doc[key];
  return doc;
}

/** `count` authors each posting `caption`, so a tag reaches `count` distinct authors. */
function authors(count: number, caption: string, override: Doc = {}, prefix = "u") {
  return Array.from({ length: count }, (_, i) => post(`${prefix}${i + 1}`, caption, override));
}

describeWithMongo("trends aggregation against a real MongoDB", () => {
  let client: MongoClient;
  let stopMongod: () => Promise<void>;
  let db: Db;
  let posts: Collection<Doc>;

  beforeAll(async () => {
    ({ client, stop: stopMongod } = await startMongod());
    db = client.db(`velo_trends_${Date.now()}`);
    mockHarness.db = db;
    posts = db.collection<Doc>("Posts");
    await ensureTrendIndexes(db);
  }, 60_000);

  afterAll(async () => {
    mockHarness.db = undefined;
    await stopMongod?.();
  }, 30_000);

  beforeEach(async () => {
    await posts.deleteMany({});
  });

  const insert = async (...docs: Array<Doc | Doc[]>) => {
    const flat = docs.flat();
    if (flat.length) await posts.insertMany(flat);
  };
  const trends = async () => (await loadTrendsSnapshot()).data;
  const find = async (tag: string) => (await trends()).find((trend) => trend.tag === tag);

  describe("what counts toward a trend", () => {
    it("needs three different authors, not three posts", async () => {
      await insert(
        ...Array.from({ length: 5 }, () => post("a", "#music")),
        ...Array.from({ length: 4 }, () => post("b", "#music"))
      );
      expect(await find("music")).toBeUndefined();

      await insert(post("c", "#music"));
      expect(await find("music")).toEqual({ tag: "music", postCount: 10, authorCount: 3 });
    });

    it("trends at exactly TREND_MIN_AUTHORS and not at one fewer", async () => {
      await insert(authors(TREND_MIN_AUTHORS - 1, "#velo"));
      expect(await find("velo")).toBeUndefined();
      await insert(post("another", "#velo"));
      expect((await find("velo"))?.authorCount).toBe(TREND_MIN_AUTHORS);
    });

    // Each exclusion is checked against a control: two valid authors plus a third post that
    // differs only by `override`. If the override did not matter, the tag would trend.
    const exclusions: Array<[string, Doc]> = [
      ["friends-only", { Visibility: "friends" }],
      ["private (me)", { Visibility: "me" }],
      ["a comment", { Type: "comment" }],
      ["a repost", { Type: "repost" }],
      ["a quote", { Type: "quote" }],
      ["still scheduled", { scheduledFor: new Date(Date.now() + HOUR).toISOString() }],
      ["older than the window", { TimeOfPost: minutesAgo(TREND_WINDOW_HOURS * 60 + 1) }],
      ["dated in the future", { TimeOfPost: minutesAgo(-5) }],
      ["stored with a Date instead of an ISO string", { TimeOfPost: new Date() }],
      ["missing a time", { TimeOfPost: undefined }],
      ["by an author stored as an ObjectId", { UserId: new ObjectId() }],
      ["by a whitespace-only author", { UserId: "   " }],
      ["by an empty author", { UserId: "" }],
      ["missing an author", { UserId: undefined }],
      ["missing a visibility", { Visibility: undefined }],
    ];

    it.each(exclusions)("ignores a post that is %s", async (_label, override) => {
      await insert(post("a", "#probe"), post("b", "#probe"), post("z", "#probe", override));
      expect(await find("probe")).toBeUndefined();
    });

    it("trends once that same third post is valid (control for the exclusions above)", async () => {
      await insert(post("a", "#probe"), post("b", "#probe"), post("z", "#probe"));
      expect(await find("probe")).toEqual({ tag: "probe", postCount: 3, authorCount: 3 });
    });

    it("keeps posts at the edges of the 24 hour window", async () => {
      await insert(
        post("a", "#edge", { TimeOfPost: minutesAgo(TREND_WINDOW_HOURS * 60 - 1) }),
        post("b", "#edge", { TimeOfPost: minutesAgo(1) }),
        post("c", "#edge", { TimeOfPost: minutesAgo(0) })
      );
      expect((await find("edge"))?.authorCount).toBe(3);
    });

    it("counts a scheduled post once publishing has removed scheduledFor", async () => {
      // The socket server publishes with $unset: { scheduledFor }, not by setting it to null.
      await insert(post("a", "#later"), post("b", "#later"), post("c", "#later"));
      expect((await find("later"))?.authorCount).toBe(3);
      await posts.updateOne({ UserId: "c" }, { $set: { scheduledFor: minutesAgo(-10) } });
      expect(await find("later")).toBeUndefined();
      await posts.updateOne({ UserId: "c" }, { $unset: { scheduledFor: "" } });
      expect((await find("later"))?.authorCount).toBe(3);
    });
  });

  describe("reading hashtags", () => {
    it("merges #Tech, #TECH and #tech, and counts a post once even if it repeats the tag", async () => {
      await insert(post("a", "#Tech"), post("b", "#TECH #tech #Tech"), post("c", "so #tech"));
      expect(await find("tech")).toEqual({ tag: "tech", postCount: 3, authorCount: 3 });
    });

    it("counts one author once, even with stray whitespace around their id", async () => {
      await insert(
        post("u1", "#trim"),
        post(" u1 ", "#trim"),
        post("u2", "#trim"),
        post("u3", "#trim")
      );
      expect(await find("trim")).toEqual({ tag: "trim", postCount: 4, authorCount: 3 });
    });

    it("reads tags embedded in text and punctuation, and ASCII-only tags", async () => {
      await insert(
        post("a", "love#velo"),
        post("b", "(#velo!)"),
        post("c", "#velo_2026 and #velo"),
        post("a", "#café"),
        post("b", "#café"),
        post("c", "#café")
      );
      const data = await trends();
      expect(data.find((trend) => trend.tag === "velo")?.authorCount).toBe(3);
      expect(data.find((trend) => trend.tag === "velo_2026")).toBeUndefined();
      // The renderer's #\w+ stops at the é, so #café contributes "caf".
      expect(data.find((trend) => trend.tag === "caf")?.authorCount).toBe(3);
    });

    it("does not count a lone # or a # followed by a space", async () => {
      await insert(authors(3, "# velo and # and #"));
      expect(await trends()).toEqual([]);
    });

    it("survives captions that are missing or not text", async () => {
      await insert(
        post("a", null),
        post("b", undefined),
        post("c", 123),
        post("d", { text: "#velo" }),
        post("e", ["#velo"]),
        authors(3, "#velo", {}, "ok")
      );
      expect(await find("velo")).toEqual({ tag: "velo", postCount: 3, authorCount: 3 });
    });
  });

  describe("ranking and limits", () => {
    it("orders by authors, then posts, then newest post, then tag name", async () => {
      const at = (minutes: number) => ({ TimeOfPost: minutesAgo(minutes) });
      await insert(
        // alpha: most authors wins regardless of everything else.
        ...["a", "b", "c", "d"].map((u) => post(u, "#alpha", at(300))),
        // beta: 3 authors, most posts.
        ...["a", "b", "c"].flatMap((u) => [post(u, "#beta", at(400)), post(u, "#beta", at(401))]),
        // gamma / epsilon: same authors and posts and same newest post; tag name breaks the tie.
        ...["a", "b", "c"].map((u, i) => post(u, "#gamma", at(60 + i * 100))),
        ...["a", "b", "c"].map((u, i) => post(u, "#epsilon", at(60 + i * 100))),
        // delta: same counts but an older newest post.
        ...["a", "b", "c"].map((u, i) => post(u, "#delta", at(120 + i * 100)))
      );
      const data = await trends();
      expect(data.map((trend) => trend.tag)).toEqual(["alpha", "beta", "epsilon", "gamma", "delta"]);
      expect(data[0]).toEqual({ tag: "alpha", postCount: 4, authorCount: 4 });
      expect(data[1]).toEqual({ tag: "beta", postCount: 6, authorCount: 3 });
    });

    it("returns at most TREND_MAX_LIMIT trends and keeps the best ranked", async () => {
      const when = minutesAgo(30);
      const tags = Array.from({ length: TREND_MAX_LIMIT + 5 }, (_, i) => `t${String(i).padStart(2, "0")}`);
      await insert(...tags.map((tag) => authors(3, `#${tag}`, { TimeOfPost: when })));
      const data = await trends();
      expect(data).toHaveLength(TREND_MAX_LIMIT);
      // Everything ties on counts and time, so the tag name decides who is cut.
      expect(data.map((trend) => trend.tag)).toEqual(tags.slice(0, TREND_MAX_LIMIT));
    });

    it("returns an empty list, not an error, when nothing qualifies", async () => {
      expect(await trends()).toEqual([]);
      await insert(post("a", "#solo"), post("a", "#solo"));
      expect(await trends()).toEqual([]);
    });
  });

  describe("snapshot and index", () => {
    it("returns only tag, postCount and authorCount plus the window metadata", async () => {
      await insert(authors(3, "#velo"));
      const before = Date.now();
      const snapshot = await loadTrendsSnapshot();
      const after = Date.now();
      expect(snapshot.windowHours).toBe(TREND_WINDOW_HOURS);
      expect(Object.keys(snapshot.data[0]).sort()).toEqual(["authorCount", "postCount", "tag"]);
      const generated = new Date(snapshot.generatedAt);
      expect(generated.toISOString()).toBe(snapshot.generatedAt);
      expect(generated.getTime()).toBeGreaterThanOrEqual(before);
      expect(generated.getTime()).toBeLessThanOrEqual(after);
    });

    it("creates the compound index and the query is served by it", async () => {
      const indexes = await posts.listIndexes().toArray();
      const index = indexes.find((candidate) => candidate.name === TREND_INDEX_NAME);
      expect(index?.key).toEqual({ Visibility: 1, Type: 1, TimeOfPost: -1 });

      await insert(authors(3, "#velo"));
      const explain = await posts
        .aggregate(buildTrendsPipeline(new Date()), {
          hint: TREND_INDEX_NAME,
          collation: { locale: "simple" },
        })
        .explain("queryPlanner");
      const plan = JSON.stringify(explain);
      expect(plan).toContain("IXSCAN");
      expect(plan).toContain(TREND_INDEX_NAME);
    });
  });
});
