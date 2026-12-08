/**
 * Simulates a day of public posting inside the database that .env.local points at, shows what
 * Trending does with it, and takes it all out again.
 *
 * `sim:trends` uses a throwaway mongod of its own. This one writes into a real database, so it is
 * built to leave no trace and to be hard to run by accident:
 *
 *   npm run sim:trends:live                          dry run: looks at the database, writes nothing
 *   npm run sim:trends:live -- --apply=<db>          adds the posts, shows Trending after each step, removes them
 *   npm run sim:trends:live -- --apply=<db> --keep   leaves them in, to look at in the app
 *   npm run sim:trends:live -- --clean=<db>          removes what --keep left
 *   (add --seed 7 for a different, but repeatable, day)
 *
 * - A write needs the database name spelled out (`--apply=mydb`), so a copied command cannot hit another one.
 * - It only inserts posts: no users, likes, comments or hidden trends, and it never creates an index
 *   (it stops if the trends index is missing). The simulated people have no account, so the app shows
 *   their posts as "Deleted user".
 * - Every post carries `_seed: "trends-sim-live"` and the id of the run. Only posts with that marker are deleted.
 * - Looking at the kept posts in the app makes the app record analytics events for them (`Post_Analytics`).
 *   Those name the post by its PostID, so they are found by the `sim-live-` prefix that only simulated posts
 *   have, and `--clean` removes them too. Likes, comments, bookmarks and hidden terms you add yourself are
 *   not touched: just look.
 * - Real posts count like any others, so what you see is Trending with this activity on top of the real posts.
 * - Trending is worked out by the real code (getPublicTrends), exactly as the API serves it.
 * - It never prints the connection string.
 *
 * With --keep the posts stay as they are until you --clean. The bursts are dated within the last three
 * hours, so Trending in the app keeps showing them for about 21 hours (the list looks at the last 24).
 * The app caches the list for up to 5 minutes, so give it that long to catch up.
 */
import type { Document } from "mongodb";

import {
  CHATTER,
  EKO_BRIDGE,
  FUEL_PRICE,
  makeRandom,
  NEW_YEAR_YORUBA,
  PRIVATE_NAME,
} from "../lib/devtools/trendSimCorpus";
import type { Inference } from "../lib/trendRanking";
import {
  extractHashtags,
  TREND_MAX_LIMIT,
  TREND_WINDOW_HOURS,
  trendKind,
  trendLabel,
} from "../lib/trends";

const HOUR = 3_600_000;
/** Not the marker of the throwaway sim or the feed demo seed, so cleaning one never touches another. */
const SEED_TAG = "trends-sim-live";
/** Simulated posts are the only ones whose PostID starts like this. */
const POST_ID_PREFIX = "sim-live-";
const PEOPLE = 40;
const HISTORY_DAYS = 3;
const HISTORY_PER_DAY = 40;
const TODAY_CHATTER = 30;
const TAGGED_FUEL = ["#FuelPrice is out of control", "Please do something #fuelprice", "#fuelprice again, hard times"];
const UNTAGGED_FUEL = FUEL_PRICE.slice(0, 5);
const SPAM = "Cheap data bundles, message me now";
const SPAM_POSTS = 6;
const NAME_POSTS = 8;
/** A run adds about 190 posts. Far more than this under the marker means something else uses it. */
const MAX_EXPECTED = 1000;

// ── Command line ────────────────────────────────────────────────────────────────────────────────

function flagValue(name: string): string | undefined {
  const hit = process.argv.find((a) => a === name || a.startsWith(`${name}=`));
  if (hit === undefined) return undefined;
  return hit.includes("=") ? hit.slice(name.length + 1) : "";
}

function seedFromArgs(): number {
  const eq = flagValue("--seed");
  if (eq) return Number(eq);
  const at = process.argv.indexOf("--seed");
  return at === -1 ? 1 : Number(process.argv[at + 1]);
}

const redact = (text: string) => text.replace(/mongodb(\+srv)?:\/\/[^\s'"]+/g, "mongodb://<hidden>");

function stop(message: string, code = 1): never {
  console.error(redact(message));
  process.exit(code);
}

// ── What Trending showed ────────────────────────────────────────────────────────────────────────

type Row = { label: string; kind: "hashtag" | "topic"; posts: number; people: number };
type View = { before: Row[]; now: Row[]; inference: Inference; strict: boolean };
type Check = { text: string; ok: (view: View) => boolean };

const find = (rows: Row[], label: string) =>
  rows.find((row) => row.label.toLowerCase() === label.toLowerCase());

const appears = (label: string, people?: number): Check => ({
  text: people === undefined ? `"${label}" is trending` : `"${label}" is trending with ${people} people`,
  ok: ({ now }) => {
    const row = find(now, label);
    return !!row && (people === undefined || row.people === people);
  },
});
const kindIs = (label: string, kind: Row["kind"]): Check => ({
  text: `"${label}" shows as a ${kind}`,
  ok: ({ now }) => find(now, label)?.kind === kind,
});
const absent = (label: string | RegExp, text?: string): Check => ({
  text: text ?? `"${label}" is not trending`,
  ok: ({ now }) =>
    typeof label === "string" ? !find(now, label) : !now.some((row) => label.test(row.label)),
});
/**
 * Exactly these are trending. When real posts from the last 24 hours are in the mix they may add
 * trends of their own, so then it only asks that these are there.
 */
const only = (labels: string[]): Check => ({
  text: `trending is exactly: ${labels.join(", ") || "nothing"}`,
  ok: ({ now, strict }) =>
    labels.every((label) => !!find(now, label)) && (!strict || now.length === labels.length),
});
const wasBefore = (label: string, people: number): Check => ({
  text: `before topics existed, "${label}" had only ${people} people (just the ones who tagged it)`,
  ok: ({ before }) => find(before, label)?.people === people,
});
const topicsAreOn: Check = {
  text: "plain-text topics are on: there is enough history to know what is normal",
  ok: ({ inference }) => inference.enabled,
};

function wrap(text: string, width = 88, indent = "   "): string {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/)) {
    if (line && line.length + word.length + 1 > width) {
      lines.push(line);
      line = word;
    } else {
      line = line ? `${line} ${word}` : word;
    }
  }
  if (line) lines.push(line);
  return lines.map((l) => indent + l).join("\n");
}

const describe = (row: Row) => `${row.label}  (${row.kind}, ${row.people} people, ${row.posts} posts)`;
const printRows = (rows: Row[]) => {
  if (rows.length === 0) console.log("      nothing");
  for (const row of rows) console.log(`      ${describe(row)}`);
};

// ── The simulation ──────────────────────────────────────────────────────────────────────────────

type SimPost = {
  by: string;
  text: string;
  /** Hours ago. A pair means "somewhere between these two times". */
  at: number | [number, number];
};

type Step = {
  title: string;
  story: string;
  run: () => Promise<void>;
  checks: Check[];
};

async function main() {
  const link = process.env.MONGOLINK;
  const dbName = process.env.MONGODB_DATABASE;
  if (!link || !dbName) {
    stop("MONGOLINK and MONGODB_DATABASE are not set. Run this through `npm run sim:trends:live`, which loads .env.local.");
  }
  const apply = flagValue("--apply");
  const clean = flagValue("--clean");
  if (apply !== undefined && clean !== undefined) stop("Use --apply or --clean, not both.");
  const mode = clean !== undefined ? "clean" : apply !== undefined ? "apply" : "dry-run";
  const keep = process.argv.includes("--keep");
  if (keep && mode !== "apply") stop("--keep only goes with --apply.");

  let host = "unknown host";
  try {
    host = new URL(link).hostname;
  } catch {
    // The driver reports a bad link itself; this is only for the heading.
  }
  console.log(`Target database: "${dbName}" on ${host}   (mode: ${mode})`);

  if (mode !== "dry-run" && (clean ?? apply) !== dbName) {
    stop(
      `A write needs the database name repeated, so a copied command cannot reach the wrong one:\n` +
        `   npm run sim:trends:live -- --${mode}=${dbName}${keep ? " --keep" : ""}`,
      2
    );
  }

  // Loaded only now, after the checks above: the app's database code reads the link when it loads.
  const { eligiblePostsFilter, getPublicTrends, getTrendsSnapshot, resetTrendBaseline, TREND_INDEX_NAME } =
    await import("../lib/trendsServer");
  const { MongoDBClient } = await import("../lib/mongodb");
  const wrapper = await new MongoDBClient().init();
  const db = await wrapper.getDb();
  const posts = db.collection("Posts");

  /** Rows the app wrote about simulated posts because someone looked at them. Never creates the collection. */
  const analyticsFilter = (prefix: string) => ({ postId: { $regex: `^${prefix}` } });
  const hasAnalytics = async () =>
    (await db.listCollections({ name: "Post_Analytics" }, { nameOnly: true }).toArray()).length > 0;
  const countAnalytics = async (prefix: string) =>
    (await hasAnalytics()) ? db.collection("Post_Analytics").countDocuments(analyticsFilter(prefix)) : 0;
  const removeAnalytics = async (prefix: string) =>
    (await hasAnalytics())
      ? (await db.collection("Post_Analytics").deleteMany(analyticsFilter(prefix))).deletedCount
      : 0;

  // ── Look first: all reads ───────────────────────────────────────────────────────────────────
  const startedAt = Date.now();
  const windowStart = new Date(startedAt - TREND_WINDOW_HOURS * HOUR);
  const indexes = await posts.indexes();
  const hasTrendIndex = indexes.some((index) => index.name === TREND_INDEX_NAME);
  const realBefore = await posts.countDocuments({ _seed: { $exists: false } });
  const leftovers = await posts.countDocuments({ _seed: SEED_TAG });
  const realRecent = await posts.countDocuments({
    ...eligiblePostsFilter({ from: windowStart, to: new Date(startedAt), includeEnd: true }),
    _seed: { $exists: false },
  });
  console.log(`   real posts: ${realBefore}   (${realRecent} of them in the last 24 hours)`);
  console.log(`   posts left by an earlier simulation: ${leftovers}`);
  console.log(`   analytics rows about simulated posts: ${await countAnalytics(POST_ID_PREFIX)}`);
  console.log(`   trends index "${TREND_INDEX_NAME}": ${hasTrendIndex ? "present" : "MISSING"}`);

  // ── Clean ───────────────────────────────────────────────────────────────────────────────────
  if (mode === "clean") {
    if (leftovers > MAX_EXPECTED) {
      stop(`${leftovers} posts carry the marker "${SEED_TAG}", far more than a run adds. Not deleting; look at them first.`);
    }
    const removed = leftovers === 0 ? 0 : (await posts.deleteMany({ _seed: SEED_TAG })).deletedCount;
    const analytics = await removeAnalytics(POST_ID_PREFIX);
    if (removed === 0 && analytics === 0) {
      console.log("Nothing to remove.");
      process.exit(0);
    }
    const left = await posts.countDocuments({ _seed: SEED_TAG });
    console.log(`Removed ${removed} simulated posts and ${analytics} analytics rows about them. ${left} posts left.`);
    console.log(`Real posts: ${await posts.countDocuments({ _seed: { $exists: false } })} (was ${realBefore}).`);
    process.exit(left === 0 ? 0 : 1);
  }

  const people = Array.from({ length: PEOPLE }, (_, i) => (i + 1).toString(16).padStart(24, "0"));
  const personCount = people.length;
  const plannedPosts =
    HISTORY_DAYS * HISTORY_PER_DAY +
    TODAY_CHATTER +
    TAGGED_FUEL.length +
    UNTAGGED_FUEL.length +
    EKO_BRIDGE.length +
    NEW_YEAR_YORUBA.length +
    SPAM_POSTS +
    NAME_POSTS;

  // ── Dry run ─────────────────────────────────────────────────────────────────────────────────
  if (mode === "dry-run") {
    console.log(
      `\nDry run. With --apply=${dbName} it would add about ${plannedPosts} public posts from ${personCount} simulated people ` +
        `(${HISTORY_DAYS} days of ordinary chatter, then a day with a hashtag, two plain-text topics, a spammer and a name), ` +
        `show Trending after each step, and remove them.\nNothing was written.`
    );
    if (leftovers > 0) console.log(`Note: remove the ${leftovers} left-over posts first (--clean=${dbName}).`);
    if (!hasTrendIndex) console.log("Note: the trends index is missing; this script never creates one. Open the app once so it does.");
    process.exit(0);
  }

  // ── Apply ───────────────────────────────────────────────────────────────────────────────────
  if (leftovers > 0) stop(`An earlier run left ${leftovers} posts in this database. Remove them first: --clean=${dbName}`);
  if (!hasTrendIndex) {
    stop("The trends index is missing, and this script never creates indexes. Open the app once (it creates the index), then run this again.");
  }

  const runId = startedAt.toString(36);
  const random = makeRandom(seedFromArgs());
  const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)];
  const person = (n: number) => people[n % personCount];

  let counter = 0;
  let inserted = 0;
  const toDoc = (post: SimPost): Document => {
    const hoursAgo = Array.isArray(post.at) ? post.at[0] + random() * (post.at[1] - post.at[0]) : post.at;
    counter += 1;
    return {
      UserId: post.by,
      TimeOfPost: new Date(startedAt - hoursAgo * HOUR).toISOString(),
      Visibility: "everyone",
      Caption: post.text,
      Image: [],
      IsFollowing: false,
      NoOfLikes: 0,
      Liked: false,
      NoOfComment: 0,
      NoOfShares: 0,
      NoOfBookmarks: 0,
      Bookmarked: false,
      PostID: `${POST_ID_PREFIX}${runId}-${counter}`,
      Code: "",
      WhoCanComment: "everyone",
      Shared: false,
      Type: "post",
      ParentId: "",
      _seed: SEED_TAG,
      simRun: runId,
    };
  };
  /** Set by Ctrl-C. From then on nothing new is inserted. */
  let stopping = false;
  /** The insert that is on its way, so a cleanup can wait for it instead of running before it lands. */
  let inflight: Promise<unknown> = Promise.resolve();
  const add = async (batch: SimPost[]) => {
    if (batch.length === 0) return;
    if (stopping) throw new Error("interrupted");
    const pending = posts.insertMany(batch.map(toDoc));
    inflight = pending.catch(() => undefined);
    const result = await pending;
    inserted += result.insertedCount;
  };

  const removeRun = async () => {
    const removed = (await posts.deleteMany({ _seed: SEED_TAG, simRun: runId })).deletedCount;
    await removeAnalytics(`${POST_ID_PREFIX}${runId}-`);
    return removed;
  };
  let cleaning: Promise<number> | undefined;
  const cleanUp = () => (cleaning ??= removeRun());
  const onInterrupt = (signal: NodeJS.Signals) => {
    stopping = true;
    console.log(`\n${signal}: ${keep ? "stopping (the posts stay, as asked)" : "removing the simulated posts first..."}`);
    // An insert already on its way must land before the delete, or the delete would miss its posts.
    inflight.then(() => (keep ? 0 : cleanUp())).finally(() => process.exit(130));
  };
  process.once("SIGINT", onInterrupt);
  process.once("SIGTERM", onInterrupt);

  // How Trending looked before plain-text topics: hashtags only, worked out here from the raw posts.
  const hashtagsOnly = async (): Promise<Row[]> => {
    const now = new Date();
    const oldRules = eligiblePostsFilter({ from: new Date(now.getTime() - TREND_WINDOW_HOURS * HOUR), to: now, includeEnd: true });
    delete oldRules.hidden; // the old rules did not know about moderator-hidden posts
    const docs = await posts.find(oldRules, { projection: { UserId: 1, Caption: 1, TimeOfPost: 1 } }).toArray();
    const tags = new Map<string, { authors: Set<string>; posts: number; latest: string }>();
    for (const doc of docs) {
      const author = String(doc.UserId).trim();
      for (const tag of extractHashtags(doc.Caption)) {
        const entry = tags.get(tag) ?? { authors: new Set(), posts: 0, latest: "" };
        entry.authors.add(author);
        entry.posts++;
        if (String(doc.TimeOfPost) > entry.latest) entry.latest = String(doc.TimeOfPost);
        tags.set(tag, entry);
      }
    }
    return [...tags]
      .filter(([, entry]) => entry.authors.size >= 3)
      .sort(([ta, a], [tb, b]) => b.authors.size - a.authors.size || b.posts - a.posts || (ta < tb ? -1 : ta > tb ? 1 : 0))
      .slice(0, TREND_MAX_LIMIT)
      .map(([tag, entry]) => ({ label: `#${tag}`, kind: "hashtag" as const, posts: entry.posts, people: entry.authors.size }));
  };

  // What Trending shows now: the real thing, as the public API would send it.
  const measure = async (): Promise<View> => {
    getTrendsSnapshot.reset();
    const { data } = await getPublicTrends();
    const { inference } = await getTrendsSnapshot();
    return {
      before: await hashtagsOnly(),
      now: data.slice(0, TREND_MAX_LIMIT).map((trend) => ({
        label: trendLabel(trend),
        kind: trendKind(trend),
        posts: trend.postCount,
        people: trend.authorCount,
      })),
      inference,
      strict: realRecent === 0,
    };
  };

  // ── The day, step by step ───────────────────────────────────────────────────────────────────
  const chatter = (n: number, when: [number, number]): SimPost[] =>
    Array.from({ length: n }, () => ({ by: pick(people), text: pick(CHATTER), at: when }));
  /** Bursts are recent, so under --keep they stay in the 24 hour window for most of a day. */
  const recent: [number, number] = [0.25, 3];

  const steps: Step[] = [
    {
      title: "Three ordinary days",
      story:
        `${HISTORY_DAYS} days of everyday posts, about ${HISTORY_PER_DAY} a day: God, love, Lagos traffic. ` +
        "Nothing is happening yet; this is how Trending learns what is normal.",
      run: async () => {
        for (let day = 0; day < HISTORY_DAYS; day++) {
          const from = TREND_WINDOW_HOURS + day * 24;
          await add(chatter(HISTORY_PER_DAY, [from, from + 24]));
        }
        resetTrendBaseline();
      },
      checks: [topicsAreOn, only([])],
    },
    {
      title: "A normal day",
      story: "Today is like the days before it. Words said all the time are not news.",
      run: () => add(chatter(TODAY_CHATTER, [0.25, TREND_WINDOW_HOURS - 0.5])),
      checks: [only([]), absent("God"), absent("love"), absent("Lagos traffic")],
    },
    {
      title: "A hashtag, and the same thing said without it",
      story:
        `${TAGGED_FUEL.length} people tag #fuelprice. ${UNTAGGED_FUEL.length} more write about the fuel price without a hashtag. ` +
        "Before topics existed only the three counted.",
      run: () =>
        add([
          ...TAGGED_FUEL.map((text, i) => ({ by: person(i), text, at: recent })),
          ...UNTAGGED_FUEL.map((text, i) => ({ by: person(TAGGED_FUEL.length + i), text, at: recent })),
        ]),
      checks: [
        kindIs("#fuelprice", "hashtag"),
        wasBefore("#fuelprice", TAGGED_FUEL.length),
        appears("#fuelprice", TAGGED_FUEL.length + UNTAGGED_FUEL.length),
      ],
    },
    {
      title: "Words, no hashtag",
      story: `${EKO_BRIDGE.length} people talk about the Eko bridge. Nobody uses a hashtag.`,
      run: () => add(EKO_BRIDGE.map((text, i) => ({ by: person(10 + i), text, at: recent }))),
      checks: [appears("Eko bridge", EKO_BRIDGE.length), kindIs("Eko bridge", "topic")],
    },
    {
      title: "Yoruba and English together",
      story: `${NEW_YEAR_YORUBA.length} people write about the new year in Yoruba, tone marks and dots included.`,
      run: () => add(NEW_YEAR_YORUBA.map((text, i) => ({ by: person(20 + i), text, at: recent }))),
      checks: [appears("Ọdún tuntun", NEW_YEAR_YORUBA.length), kindIs("Ọdún tuntun", "topic")],
    },
    {
      title: "One person repeating themselves",
      story: `A spammer posts the same advert ${SPAM_POSTS} times. ${SPAM_POSTS} posts, one person: that is not a trend.`,
      run: () => add(Array.from({ length: SPAM_POSTS }, () => ({ by: person(30), text: SPAM, at: recent }))),
      checks: [absent(/data|bundle|cheap/i, "the spammer's words are not trending (one person)")],
    },
    {
      title: "A real person's name",
      story:
        `${NAME_POSTS} people mention one person by full name. Trending shows what people say, a name included. ` +
        "That is what the hide switch at /admin/trends is for.",
      run: () =>
        add(
          Array.from({ length: NAME_POSTS }, (_, i) => ({
            by: person(31 + i),
            text: PRIVATE_NAME[i % PRIVATE_NAME.length],
            at: recent,
          }))
        ),
      checks: [
        appears("Dayo Adeniran", NAME_POSTS),
        only(["#fuelprice", "Eko bridge", "Ọdún tuntun", "Dayo Adeniran"]),
      ],
    },
  ];

  let failures = 0;
  let checked = 0;
  let problem: unknown;
  try {
    console.log(`\nAdding simulated posts to "${dbName}" (run ${runId}). ${keep ? "They will be kept." : "They are removed at the end."}`);
    for (const [index, step] of steps.entries()) {
      await step.run();
      const view = await measure();
      console.log(`\n── Step ${index + 1}: ${step.title} ${"─".repeat(Math.max(2, 70 - step.title.length))}`);
      console.log(wrap(step.story));
      console.log("   Hashtags only, as before topics existed:");
      printRows(view.before);
      console.log("   Trending now:");
      printRows(view.now);
      for (const check of step.checks) {
        const ok = check.ok(view);
        checked++;
        if (!ok) failures++;
        console.log(`   ${ok ? "✓" : "✗ FAILED:"} ${check.text}`);
      }
    }
  } catch (error) {
    problem = error;
  }
  // Ctrl-C: the interrupt handler finishes the cleanup and exits with 130. Do not race it to the exit.
  if (stopping) await new Promise<never>(() => undefined);

  // ── Leave it as it was (or not, with --keep) ────────────────────────────────────────────────
  console.log("\n── Summary " + "─".repeat(70));
  if (problem) console.log(`   The run stopped early: ${redact(String((problem as Error)?.message ?? problem))}`);
  console.log(
    failures === 0 && !problem
      ? `   All ${checked} expectations held.`
      : `   ${failures} of ${checked} expectations failed${problem ? " and the run stopped early" : ""}.`
  );

  let cleanOk = true;
  if (keep && !problem) {
    console.log(`\n   Kept ${inserted} simulated posts (run ${runId}), marked ${SEED_TAG}.`);
    console.log("   Look at them in the app (npm run dev, then /trending, /explore, /admin/trends; allow up to 5 minutes for the cache).");
    console.log("   If you try the hide switch, use Show again afterwards: hidden terms are not removed by --clean.");
    console.log(`   Remove them with: npm run sim:trends:live -- --clean=${dbName}`);
  } else {
    if (keep) console.log("\n   --keep is ignored because the run stopped early: the half-built day is removed.");
    const removed = await cleanUp();
    const left = await posts.countDocuments({ _seed: SEED_TAG });
    const realAfter = await posts.countDocuments({ _seed: { $exists: false } });
    cleanOk = left === 0;
    console.log(`\n   Added ${inserted} simulated posts, removed ${removed}. ${left} marked posts left.`);
    console.log(`   Real posts: ${realBefore} before, ${realAfter} after${realAfter === realBefore ? " (untouched)" : " (changed while this ran: someone posted or deleted a post)"}.`);
    if (!cleanOk) console.log(`   Cleanup is not complete. Run: npm run sim:trends:live -- --clean=${dbName}`);
  }
  process.exit(failures === 0 && !problem && cleanOk ? 0 : 1);
}

main().catch((error) => {
  console.error("sim:trends:live failed:", redact(String(error?.message ?? error)));
  console.error(`If it stopped after adding posts, remove them with: npm run sim:trends:live -- --clean=<database>`);
  process.exit(1);
});
