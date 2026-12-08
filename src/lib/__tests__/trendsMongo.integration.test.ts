/**
 * @jest-environment node
 *
 * Runs the real trends code (`loadTrendsSnapshot`, `getPublicTrends`, the hide list) against a
 * real MongoDB, which the other trends tests mock. It starts its own throwaway `mongod` on a
 * random localhost port with a temp data directory, so it never touches `.env.local`, Atlas or any
 * database you already have.
 *
 * Needs a `mongod` binary: on PATH, or point `MONGOD_PATH` at it. Without one the suite is
 * skipped (shown as skipped, not passed). `REQUIRE_MONGOD=1` makes a missing binary a failure.
 *
 *   NODE_ENV=test npx jest --forceExit src/lib/__tests__/trendsMongo.integration.test.ts
 */
import { type Collection, type Db, MongoClient, ObjectId } from "mongodb";

import { canRunMongod, MONGOD, startThrowawayMongod } from "../devtools/throwawayMongod";
import {
  forgetHiddenTrendKeys,
  getHiddenTrendKeys,
  hideTrendTerm,
  unhideTrendKey,
} from "../hiddenTrends";
import { TREND_CANDIDATE_LIMIT, TREND_TOPIC_MIN_LIFT } from "../trendRanking";
import {
  TREND_MIN_AUTHORS,
  TREND_TOPIC_MIN_AUTHORS,
  TREND_WINDOW_HOURS,
  type Trend,
} from "../trends";
import {
  eligiblePostsFilter,
  ensureTrendIndexes,
  getPublicTrends,
  getTrendsSnapshot,
  loadTrendsSnapshot,
  resetTrendBaseline,
  TREND_INDEX_NAME,
} from "../trendsServer";

// The code under test opens its own connection through MongoDBClient; hand it the test database.
const mockHarness: { db?: Db } = {};
jest.mock("../mongodb", () => ({
  MongoDBClient: class {
    async init() {
      return {
        getDb: async () => mockHarness.db,
        hiddenTrends: () => mockHarness.db!.collection("Hidden_Trends"),
      };
    }
  },
}));

const hasMongod = canRunMongod();

if (!hasMongod && process.env.REQUIRE_MONGOD) {
  it("finds a mongod binary (REQUIRE_MONGOD is set)", () => {
    throw new Error(`Could not run "${MONGOD} --version". Install MongoDB or set MONGOD_PATH.`);
  });
}

const describeWithMongo = hasMongod ? describe : describe.skip;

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

/**
 * A week of ordinary life before the last 24 hours: `perDay` posts a day for `days` days, each
 * saying `caption`, so there is something to compare today with. Day 0 is the 24 hours before the
 * window, so these never overlap with posts made "now".
 */
function history(days: number, perDay: number, caption: string): Doc[] {
  return Array.from({ length: days * perDay }, (_, i) => {
    const day = Math.floor(i / perDay);
    return post(`h${i}`, caption, {
      TimeOfPost: minutesAgo(TREND_WINDOW_HOURS * 60 + day * 24 * 60 + 30 + (i % perDay)),
    });
  });
}

const hashtag = (tag: string, postCount: number, authorCount: number): Trend => ({
  tag,
  kind: "hashtag",
  postCount,
  authorCount,
});

describeWithMongo("trends against a real MongoDB", () => {
  let client: MongoClient;
  let stopMongod: () => Promise<void>;
  let db: Db;
  let posts: Collection<Doc>;

  beforeAll(async () => {
    ({ client, stop: stopMongod } = await startThrowawayMongod("velo-trends-mongo-"));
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
    await db.collection("Hidden_Trends").deleteMany({});
    // Everything the code under test remembers between calls.
    resetTrendBaseline();
    getTrendsSnapshot.reset();
    forgetHiddenTrendKeys();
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
      expect(await find("music")).toEqual(hashtag("music", 10, 3));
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
      ["hidden by a moderator", { hidden: true }],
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
      expect(await find("probe")).toEqual(hashtag("probe", 3, 3));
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
      expect(await find("tech")).toEqual(hashtag("tech", 3, 3));
    });

    it("counts one author once, even with stray whitespace around their id", async () => {
      await insert(
        post("u1", "#trim"),
        post(" u1 ", "#trim"),
        post("u2", "#trim"),
        post("u3", "#trim")
      );
      expect(await find("trim")).toEqual(hashtag("trim", 4, 3));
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
      expect(await find("velo")).toEqual(hashtag("velo", 3, 3));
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
      expect(data[0]).toEqual(hashtag("alpha", 4, 4));
      expect(data[1]).toEqual(hashtag("beta", 6, 3));
    });

    it("keeps at most TREND_CANDIDATE_LIMIT trends (more than the 20 shown) and cuts the lowest ranked", async () => {
      const when = minutesAgo(30);
      const tags = Array.from(
        { length: TREND_CANDIDATE_LIMIT + 5 },
        (_, i) => `t${String(i).padStart(2, "0")}`
      );
      await insert(...tags.map((tag) => authors(3, `#${tag}`, { TimeOfPost: when })));
      const data = await trends();
      expect(data).toHaveLength(TREND_CANDIDATE_LIMIT);
      // Everything ties on counts and time, so the tag name decides who is cut.
      expect(data.map((trend) => trend.tag)).toEqual(tags.slice(0, TREND_CANDIDATE_LIMIT));
    });

    it("returns an empty list, not an error, when nothing qualifies", async () => {
      expect(await trends()).toEqual([]);
      await insert(post("a", "#solo"), post("a", "#solo"));
      expect(await trends()).toEqual([]);
    });
  });

  describe("snapshot and index", () => {
    it("returns only tag, kind, postCount and authorCount plus the window metadata", async () => {
      await insert(authors(3, "#velo"));
      const before = Date.now();
      const snapshot = await loadTrendsSnapshot();
      const after = Date.now();
      expect(snapshot.windowHours).toBe(TREND_WINDOW_HOURS);
      expect(Object.keys(snapshot.data[0]).sort()).toEqual(["authorCount", "kind", "postCount", "tag"]);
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
      const now = new Date();
      const explain = await posts
        .find(
          eligiblePostsFilter({
            from: new Date(now.getTime() - TREND_WINDOW_HOURS * HOUR),
            to: now,
            includeEnd: true,
          }),
          { hint: TREND_INDEX_NAME, collation: { locale: "simple" }, sort: { TimeOfPost: -1 } }
        )
        .explain("queryPlanner");
      const plan = JSON.stringify(explain);
      expect(plan).toContain("IXSCAN");
      expect(plan).toContain(TREND_INDEX_NAME);
      // The index already returns posts newest first: nothing is sorted in memory.
      expect(plan).not.toContain('"stage":"SORT"');
    });
  });

  describe("plain-text topics (people who do not use hashtags)", () => {
    const WEEK = 5;

    it("shows nothing from plain text until there is history to compare with, and says so", async () => {
      await insert(authors(8, "fuel price is up again", {}, "p"));
      const snapshot = await loadTrendsSnapshot();
      expect(snapshot.data).toEqual([]);
      expect(snapshot.inference).toEqual({ enabled: false, baselineDays: 0, baselinePosts: 0 });
    });

    it("lets people who never type a # make a topic trend", async () => {
      await insert(history(WEEK, 20, "lol"), authors(6, "Fuel price is up again, abeg", {}, "p"));
      const snapshot = await loadTrendsSnapshot();
      expect(snapshot.inference).toEqual({ enabled: true, baselineDays: WEEK, baselinePosts: WEEK * 20 });
      expect(snapshot.data).toEqual([
        { tag: "Fuel price", kind: "topic", postCount: 6, authorCount: 6 },
      ]);
    });

    it(`needs ${TREND_TOPIC_MIN_AUTHORS} people for a topic, not the ${TREND_MIN_AUTHORS} that a hashtag needs`, async () => {
      await insert(history(WEEK, 20, "lol"));
      await insert(authors(TREND_TOPIC_MIN_AUTHORS - 1, "fuel price", {}, "p"), authors(TREND_MIN_AUTHORS, "#velo", {}, "t"));
      expect((await trends()).map((trend) => trend.tag)).toEqual(["velo"]);
      await insert(post("one-more", "fuel price"));
      expect(await find("fuel price")).toMatchObject({ kind: "topic", authorCount: TREND_TOPIC_MIN_AUTHORS });
    });

    it("does not trend what is always popular, but does trend what is new beside it", async () => {
      // Every day, 20 people say "God is good". Today 25 do, and 7 people mention a concert.
      await insert(
        history(WEEK, 20, "God is good"),
        authors(25, "God is good", {}, "g"),
        authors(7, "Burna Boy concert tonight", {}, "b")
      );
      const found = (await trends()).map((trend) => trend.tag);
      expect(found).toEqual(expect.arrayContaining(["Burna Boy"]));
      expect(found.join(" ").toLowerCase()).not.toMatch(/\bgod\b|\bgood\b/);
    });

    it("adds up people who tag and people who write it out", async () => {
      await insert(
        history(WEEK, 20, "lol"),
        authors(2, "#fuelprice", {}, "t"),
        authors(3, "fuel price is crazy", {}, "p")
      );
      expect(await find("fuel price")).toEqual({
        tag: "fuel price",
        kind: "topic",
        postCount: 5,
        authorCount: 5,
      });
    });

    it("reads text in other languages, and does not depend on MongoDB lowercasing it", async () => {
      // $toLower in MongoDB would leave "É" alone; the text is read and folded in JavaScript.
      await insert(
        history(WEEK, 20, "lol"),
        ["École ouverte", "ÉCOLE OUVERTE", "école ouverte", "École Ouverte", "ÉCOLE ouverte"].map((caption, i) =>
          post(`p${i}`, caption)
        )
      );
      // Five spellings, one topic. (They tie on how many people used each, so which one is
      // shown is not what this checks.)
      const topics = (await trends()).filter((trend) => trend.kind === "topic");
      expect(topics).toHaveLength(1);
      expect(topics[0].tag.toLowerCase()).toBe("école ouverte");
      expect(topics[0]).toMatchObject({ authorCount: 5, postCount: 5 });
    });

    it("compares only with posts before the last 24 hours, and only the last 7 days of them", async () => {
      await insert(
        history(WEEK, 20, "lol"),
        // Too old to count as history.
        post("old", "lol", { TimeOfPost: minutesAgo(TREND_WINDOW_HOURS * 60 + 8 * 24 * 60) }),
        // Inside the window: part of today, not of history.
        post("today", "lol"),
        // History posts that are not public do not describe what the public normally says.
        post("private", "lol", { Visibility: "me", TimeOfPost: minutesAgo(TREND_WINDOW_HOURS * 60 + 60) })
      );
      expect((await loadTrendsSnapshot()).inference).toEqual({
        enabled: true,
        baselineDays: WEEK,
        baselinePosts: WEEK * 20,
      });
    });

    it(`needs a topic to run at ${TREND_TOPIC_MIN_LIFT} times its normal level, not just to be mentioned`, async () => {
      // "jollof" is normally in 5 of 20 posts a day; today 8 of 40 mention it: 8 vs 5 is no news.
      await insert(
        history(WEEK, 15, "lol"),
        history(WEEK, 5, "jollof rice"),
        authors(8, "jollof rice", {}, "j"),
        authors(32, "lol", {}, "o")
      );
      expect((await trends()).map((trend) => trend.tag)).not.toContain("jollof rice");
    });

    it("does not let moderator-hidden or private posts make a topic", async () => {
      await insert(
        history(WEEK, 20, "lol"),
        authors(5, "fuel price", { hidden: true }, "x"),
        authors(5, "fuel price", { Visibility: "friends" }, "y")
      );
      expect(await trends()).toEqual([]);
    });
  });

  describe("hiding trends", () => {
    const WEEK = 5;
    const publicTags = async () => (await getPublicTrends()).data.map((trend) => trend.tag);
    const hide = (term: string, key = term.replace(/\W/g, "").toLowerCase()) =>
      hideTrendTerm(db.collection("Hidden_Trends") as never, { term, key, adminId: "admin1" });

    it("takes a hashtag off the public list at once, without waiting for the five minute refresh", async () => {
      await insert(authors(3, "#velo", {}, "a"), authors(3, "#oops", {}, "b"));
      expect(await publicTags()).toEqual(["oops", "velo"]);
      expect(await hide("oops")).toBe("hidden");
      expect(await publicTags()).toEqual(["velo"]);
      // The computed list is untouched: hiding is applied when it is served.
      expect((await getTrendsSnapshot()).data.map((trend) => trend.tag)).toEqual(["oops", "velo"]);
    });

    it("hides a word everywhere it appears: alone, in a phrase, and as a word of a hashtag", async () => {
      await insert(
        history(WEEK, 20, "lol"),
        authors(6, "fuel wahala again", {}, "p"),
        authors(3, "#wahala_show", {}, "t"),
        authors(3, "#velo", {}, "v")
      );
      expect(await publicTags()).toEqual(["fuel wahala", "velo", "wahala_show"]);
      await hide("Wahala");
      expect(await publicTags()).toEqual(["velo"]);
    });

    it("hides an exact phrase, or a word inside it, but not a different word", async () => {
      await insert(history(WEEK, 20, "lol"), authors(6, "fuel wahala again", {}, "p"));
      await hide("fuel wahala", "fuelwahala");
      expect(await publicTags()).toEqual([]);
      await unhideTrendKey(db.collection("Hidden_Trends") as never, "fuelwahala");
      await hide("fuel");
      expect(await publicTags()).toEqual([]);
      await unhideTrendKey(db.collection("Hidden_Trends") as never, "fuel");
      await hide("wahalas");
      expect(await publicTags()).toEqual(["fuel wahala"]);
    });

    it("shows the term again once it is unhidden", async () => {
      await insert(authors(3, "#oops", {}, "b"));
      await hide("oops");
      expect(await publicTags()).toEqual([]);
      expect(await unhideTrendKey(db.collection("Hidden_Trends") as never, "oops")).toBe(true);
      expect(await publicTags()).toEqual(["oops"]);
      expect(await unhideTrendKey(db.collection("Hidden_Trends") as never, "oops")).toBe(false);
    });

    it("keeps one row per term, however often or however it is hidden", async () => {
      expect(await hide("Fuel Price", "fuelprice")).toBe("hidden");
      expect(await hide("fuel_price", "fuelprice")).toBe("already");
      expect(await db.collection("Hidden_Trends").countDocuments()).toBe(1);
      expect([...(await getHiddenTrendKeys())]).toEqual(["fuelprice"]);
    });

    it("keeps a full list of 20 when some are hidden, by drawing on the trends below them", async () => {
      const tags = Array.from({ length: 25 }, (_, i) => `t${String(i).padStart(2, "0")}`);
      // One shared time: tags that tie on everything are ordered by name, which is what is checked.
      const when = minutesAgo(30);
      await insert(...tags.map((tag) => authors(3, `#${tag}`, { TimeOfPost: when }, tag)));
      await hide("t00");
      await hide("t01");
      const visible = await publicTags();
      expect(visible.slice(0, 3)).toEqual(["t02", "t03", "t04"]);
      expect(visible.length).toBeGreaterThanOrEqual(20);
    });
  });
});
