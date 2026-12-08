/**
 * Simulates a day of public posting and shows what Trending does with it, step by step.
 *
 * It runs the real code (loadTrendsSnapshot, getPublicTrends, the admin's hide helpers) against a
 * throwaway `mongod` of its own: a random localhost port and a temp data directory that is deleted
 * at the end. It never reads .env.local and never touches Atlas or any database you already have.
 * Needs a `mongod` binary (on PATH, or MONGOD_PATH).
 *
 *   npm run sim:trends
 *   npm run sim:trends -- --seed 7     # a different, but repeatable, day
 *   npm run sim:trends -- --keep       # leave the database running so you can look at it in the app
 *
 * After every step it prints two lists for the same posts: what Trending showed before plain-text
 * topics existed (hashtags only, worked out here on its own) and what it shows now. Each step also
 * says what should happen, and the script exits 1 if any of that turns out wrong.
 */
import { type Db, ObjectId } from "mongodb";

import { canRunMongod, MONGOD, startThrowawayMongod } from "../lib/devtools/throwawayMongod";
import { extractTextTopics } from "../lib/trendTopics";
import {
  extractHashtags,
  TREND_MAX_LIMIT,
  TREND_WINDOW_HOURS,
  trendKind,
  trendLabel,
} from "../lib/trends";

const HOUR = 3_600_000;
const USER_COUNT = 150;
const HISTORY_DAYS = 7;
const POSTS_PER_DAY = 300;
const DATABASE = "velo-trends-sim";
const SEED_TAG = "trends-sim";

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i === -1 ? undefined : process.argv[i + 1];
}

// A repeatable random number generator: the same seed gives the same day.
function makeRandom(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ── What people write ───────────────────────────────────────────────────────────────────────────

/** Everyday chatter: "God", "love" and "Lagos traffic" are said every day by lots of people. */
const CHATTER = [
  "God is good all the time",
  "Thank God for another day, we move",
  "Good morning everyone, make we thank God",
  "God abeg, today na today",
  "love this weather today",
  "Sending love to everyone reading this",
  "love you all, have a blessed day",
  "I love how quiet the street is this morning",
  "Lagos traffic is something else, two hours on the road",
  "Lagos traffic again, I should have left earlier",
  "this life no easy abeg, but we dey try",
  "Happy weekend my people, enjoy it",
  "football tonight, who are you supporting?",
  "my dog is so cute, look at him",
  "just finished a long day at work, I need rest",
  "coffee first, then the world",
  "watching a new movie with the family tonight",
  "my sister finally learned to cook, miracles happen",
  "who else is tired of waking up so early?",
  "new playlist is on repeat, what are you listening to?",
  "the market was packed today, I nearly gave up",
  "learning to code is harder than it looks",
  "reading a good book, no distractions",
  "sunset from my balcony, no filter",
  "small chops for the office party, who is coming?",
  "gym again tomorrow, wish me luck",
  "this song takes me back to school days",
  "weekend plans: sleep, eat, repeat",
];

const FUEL_PRICE = [
  "Fuel price don go up again o, see wetin dey happen",
  "My filling station just changed the fuel price to 950 naira",
  "How una dey cope with this fuel price",
  "Fuel price is making my commute impossible",
  "Fuel price at Ikeja this morning, chai",
  "Cannot believe the fuel price now, transport fare will double",
  "Fuel price talk again, government please",
  "I stopped driving because of fuel price, taking the bus",
  "Is the fuel price different in Abuja?",
  "Fuel price hike: what are you all doing about it",
  "Generator no go survive this fuel price o",
  "Fuel price and the cost of food, same story",
  "Another week, another fuel price surprise",
  "Fuel price update from my side of town: 920",
  "Anybody else checking the fuel price before leaving home?",
  "Fuel price chat in the office today, everyone is angry",
];

const JOLLOF = [
  "Nothing beats smoky jollof rice at a wedding",
  "Jollof rice or fried rice? choose wisely",
  "My aunt makes the best jollof rice in Ibadan",
  "Cooking jollof rice for fifty people tomorrow",
  "Ghana versus Nigeria jollof rice, settle it",
  "Jollof rice with plantain, the only correct answer",
  "Leftover jollof rice for breakfast hits different",
  "Who taught you to make jollof rice?",
];

const EKO_BRIDGE = [
  "Eko bridge don collapse o, God abeg",
  "Heard the Eko bridge is closed, avoid the Island",
  "Eko bridge photos are everywhere, stay safe",
  "Anybody stuck on Eko bridge right now?",
  "Eko bridge cracks, how did we get here",
  "Sad news about the Eko bridge this evening",
  "Eko bridge closure means longer trips for all of us",
  "Eko bridge update: rescue teams on site",
  "They said Eko bridge was inspected last month",
];

const NEW_YEAR_YORUBA = [
  "Ẹ ku ọdún tuntun gbogbo ẹ̀yin ará mi",
  "Ọdún tuntun á dára fún wa, amin",
  "Ọdún tuntun ń bọ̀, ẹ jẹ́ ká múra",
  "Mo fẹ́ràn ọdún tuntun gan-an",
  "Ọdún tuntun, ìrètí tuntun",
  "Báwo ni ẹ ṣe ń ṣe ọdún tuntun yín?",
  "Ọdún tuntun mi bẹ̀rẹ̀ pẹ̀lú àdúrà",
  "Àdúrà fún ọdún tuntun",
];

const PRIVATE_NAME = [
  "Anyone know Dayo Adeniran from the tech meetup?",
  "Dayo Adeniran gave the best talk yesterday",
  "Dayo Adeniran just won the quiz at our event",
  "Looking for Dayo Adeniran, we were in school together",
  "Dayo Adeniran, call me please",
  "Shout out to Dayo Adeniran for the lift",
  "Is Dayo Adeniran on this app?",
];

// ── What Trending showed ────────────────────────────────────────────────────────────────────────

type Row = { label: string; kind: "hashtag" | "topic"; posts: number; people: number };
/** The most-written words, with no normal level to compare them with. */
type Word = { key: string; label: string; people: number };
type View = { before: Row[]; now: Row[]; words: Word[] };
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
/** Nothing trending is called `label`, or (for a pattern) has a name that matches it. */
const absent = (label: string | RegExp, text?: string): Check => ({
  text: text ?? `"${label}" is not trending`,
  ok: ({ now }) =>
    typeof label === "string" ? !find(now, label) : !now.some((row) => label.test(row.label)),
});
/** Exactly these are trending, in any order: nothing else slipped in. */
const only = (labels: string[]): Check => ({
  text: `trending is exactly: ${labels.join(", ") || "nothing"}`,
  ok: ({ now }) =>
    now.length === labels.length && labels.every((label) => !!find(now, label)),
});
const wasBefore = (label: string, people: number): Check => ({
  text: `before, "${label}" had only ${people} people (just the ones who tagged it)`,
  ok: ({ before }) => find(before, label)?.people === people,
});
const sameTagsAsBefore: Check = {
  text: "the hashtags are exactly as before: nothing changes for people who use them",
  ok: ({ before, now }) =>
    JSON.stringify(before.map((r) => [r.label, r.people])) ===
    JSON.stringify(now.map((r) => [r.label, r.people])),
};
const everydayWordsLead: Check = {
  text: "without a normal level, God and love would top the list of most-written words: that is what it filters",
  ok: ({ words }) => ["god", "love"].every((key) => words.slice(0, 6).some((word) => word.key === key)),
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

// ── The simulation ──────────────────────────────────────────────────────────────────────────────

type Doc = Record<string, unknown>;
type Post = {
  by: string;
  text: string;
  /** Hours ago. A pair means "somewhere between these two times". */
  at: number | [number, number];
  extra?: Doc;
};

type Step = {
  title: string;
  story: string;
  run: (world: World) => Promise<void>;
  checks: Check[];
};

type World = {
  random: () => number;
  start: number;
  person: (n: number) => string;
  people: (from: number, count: number) => string[];
  add: (posts: Post[]) => Promise<void>;
  db: Db;
  hide: (term: string, reason: string) => Promise<void>;
  show: (term: string) => Promise<void>;
};

async function main() {
  if (!canRunMongod()) {
    console.error(`Could not run "${MONGOD} --version". Install MongoDB, or set MONGOD_PATH.`);
    process.exit(1);
  }
  const seed = Number(arg("--seed") ?? 1);
  const keep = process.argv.includes("--keep");
  const random = makeRandom(seed);
  const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)];

  const mongod = await startThrowawayMongod("velo-trends-sim-");
  let failures = 0;
  try {
    // Point the app's own database code at the throwaway server before it is loaded: it reads the
    // address when its module loads. Nothing else is ever used.
    if (new URL(mongod.url).hostname !== "127.0.0.1") throw new Error("Refusing a non-local database");
    process.env.MONGOLINK = mongod.url;
    process.env.MONGODB_DATABASE = DATABASE;
    console.log(`Using a throwaway mongod at ${mongod.url} (database "${DATABASE}"). Nothing else is touched.`);

    const { eligiblePostsFilter, getPublicTrends, getTrendsSnapshot, resetTrendBaseline } = await import(
      "../lib/trendsServer"
    );
    const { hideTrendTerm, parseHideTerm, unhideTrendKey } = await import("../lib/hiddenTrends");
    const { MongoDBClient } = await import("../lib/mongodb");

    const db = mongod.client.db(DATABASE);
    const postsCollection = db.collection("Posts");

    // The same 150 people all day, with accounts so the app can show them under --keep.
    const hex = (n: number) => (n + 1).toString(16).padStart(24, "0");
    const userIds = Array.from({ length: USER_COUNT }, (_, i) => hex(i));
    await db.collection("Users").insertMany(
      userIds.map((id, i) => ({
        _id: new ObjectId(id),
        username: `sim_user_${String(i + 1).padStart(3, "0")}`,
        name: `Sim User ${i + 1}`,
        email: `sim${i + 1}@example.invalid`,
        displayPicture: "",
        verified: false,
        time: new Date().toISOString(),
        _seed: SEED_TAG,
      }))
    );

    const start = Date.now();
    let counter = 0;
    const toDoc = (post: Post): Doc => {
      const hoursAgo = Array.isArray(post.at)
        ? post.at[0] + random() * (post.at[1] - post.at[0])
        : post.at;
      counter += 1;
      return {
        UserId: post.by,
        TimeOfPost: new Date(start - hoursAgo * HOUR).toISOString(),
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
        PostID: `sim-${counter}`,
        Code: "",
        WhoCanComment: "everyone",
        Shared: false,
        Type: "post",
        ParentId: "",
        _seed: SEED_TAG,
        ...post.extra,
      };
    };

    const world: World = {
      random,
      start,
      person: (n) => userIds[n],
      people: (from, count) => userIds.slice(from, from + count),
      add: async (posts) => {
        if (posts.length) await postsCollection.insertMany(posts.map(toDoc));
      },
      db,
      hide: async (term, reason) => {
        const parsed = parseHideTerm(term);
        if ("error" in parsed) throw new Error(parsed.error);
        const wrapper = await new MongoDBClient().init();
        await hideTrendTerm(wrapper.hiddenTrends(), { ...parsed, reason, adminId: "sim-admin" });
      },
      show: async (term) => {
        const parsed = parseHideTerm(term);
        if ("error" in parsed) throw new Error(parsed.error);
        const wrapper = await new MongoDBClient().init();
        await unhideTrendKey(wrapper.hiddenTrends(), parsed.key);
      },
    };

    // ── How Trending looked before plain-text topics: hashtags only, from the old rules ────────
    // Worked out here from the raw posts, on purpose not with the new ranking code.
    const before = async (): Promise<Row[]> => {
      const now = new Date();
      // The old rules did not know about moderator-hidden posts, so they are left in.
      const oldRules = eligiblePostsFilter({
        from: new Date(now.getTime() - TREND_WINDOW_HOURS * HOUR),
        to: now,
        includeEnd: true,
      });
      delete oldRules.hidden;
      const docs = await postsCollection.find(oldRules).toArray();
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
        .sort(
          ([ta, a], [tb, b]) =>
            b.authors.size - a.authors.size ||
            b.posts - a.posts ||
            (a.latest < b.latest ? 1 : a.latest > b.latest ? -1 : 0) ||
            (ta < tb ? -1 : ta > tb ? 1 : 0)
        )
        .slice(0, TREND_MAX_LIMIT)
        .map(([tag, entry]) => ({
          label: `#${tag}`,
          kind: "hashtag" as const,
          posts: entry.posts,
          people: entry.authors.size,
        }));
    };

    // ── What Trending shows now: the real thing, as the public API would send it ───────────────
    const now = async (): Promise<Row[]> => {
      getTrendsSnapshot.reset();
      const { data } = await getPublicTrends();
      return data.slice(0, TREND_MAX_LIMIT).map((trend) => ({
        label: trendLabel(trend),
        kind: trendKind(trend),
        posts: trend.postCount,
        people: trend.authorCount,
      }));
    };

    /** What the most-written words would be if there were no "normal level" to compare with. */
    const naiveWords = async (): Promise<Word[]> => {
      const docs = await postsCollection
        .find({ TimeOfPost: { $gte: new Date(start - TREND_WINDOW_HOURS * HOUR).toISOString() } })
        .toArray();
      const people = new Map<string, { label: string; who: Set<string> }>();
      for (const doc of docs) {
        for (const topic of extractTextTopics(doc.Caption)) {
          const entry = people.get(topic.key) ?? { label: topic.label, who: new Set() };
          entry.who.add(String(doc.UserId));
          people.set(topic.key, entry);
        }
      }
      return [...people.entries()]
        .map(([key, entry]) => ({ key, label: entry.label, people: entry.who.size }))
        .sort((a, b) => b.people - a.people);
    };

    // ── The day, step by step ───────────────────────────────────────────────────────────────────
    const at = (from: number, to: number): [number, number] => [from, to];
    const DETTY = [
      "Cannot wait for #DettyDecember",
      "Big night out planned #DettyDecember",
      "Who is going to the beach party? #DettyDecember",
      "Budget ready for #DettyDecember",
    ];
    const LOVE = ["Feeling it today #love", "#love always wins", "Grateful for everyone #Love"];
    const TAGGED_FUEL = [
      "#FuelPrice is out of control",
      "Please do something #fuelprice",
      "#fuelprice again, unbelievable",
    ];
    const UNTAGGED_FUEL = [
      "Fuel price sorry sight at the pump",
      "Seen the new fuel price? Painful",
      "Fuel price in Kano is different",
      "Fuel price news at the market",
    ];
    const tags = ["#dettydecember", "#love"];

    const steps: Step[] = [
      {
        title: "A normal day",
        story:
          "Everyone posts everyday things. God, love and Lagos traffic come up all the time, as they did " +
          "all week. Ten people were talking about the Super Eagles yesterday: that is outside the last 24 hours.",
        run: async (w) => {
          const chatter = (n: number, when: [number, number]): Post[] =>
            Array.from({ length: n }, () => ({
              by: w.person(Math.floor(random() * USER_COUNT)),
              text: pick(CHATTER),
              at: when,
            }));
          // The week before: what is normal.
          for (let day = 0; day < HISTORY_DAYS; day++) {
            const from = TREND_WINDOW_HOURS + day * 24;
            await w.add(chatter(POSTS_PER_DAY, at(from, from + 24)));
          }
          await w.add(
            w.people(0, 10).map((by) => ({
              by,
              text: "Super Eagles play tonight, who dey watch?",
              at: at(TREND_WINDOW_HOURS + 2, TREND_WINDOW_HOURS + 20),
            }))
          );
          // Today so far.
          await w.add(chatter(POSTS_PER_DAY, at(0.1, TREND_WINDOW_HOURS - 0.1)));
          resetTrendBaseline();
        },
        checks: [
          only([]),
          absent("God"),
          absent("love"),
          absent("Lagos traffic"),
          absent("Super Eagles", `"Super Eagles" is not trending: it was yesterday`),
          everydayWordsLead,
        ],
      },
      {
        title: "People who use hashtags",
        story:
          "Four people tag #DettyDecember and three tag #love. Two tag #Lagos, which is not enough. " +
          "Plain-text 'love' is written by lots of people every day, and none of that is added to #love.",
        run: async (w) => {
          await w.add([
            ...w.people(10, 4).map((by, i) => ({ by, text: DETTY[i], at: at(18, 20) })),
            ...w.people(14, 3).map((by, i) => ({ by, text: LOVE[i], at: at(18, 20) })),
            ...w.people(17, 2).map((by) => ({ by, text: "Out and about in #Lagos", at: at(18, 20) })),
          ]);
        },
        checks: [
          only(tags),
          appears("#dettydecember", 4),
          appears("#love", 3),
          absent("#lagos", `"#lagos" is not trending: only 2 people`),
          sameTagsAsBefore,
        ],
      },
      {
        title: "People who do not",
        story:
          "Sixteen people write about the fuel price. Nobody tags it. Before, Trending could not see this.",
        run: async (w) => {
          await w.add(w.people(30, 16).map((by, i) => ({ by, text: FUEL_PRICE[i], at: at(14, 17) })));
        },
        checks: [
          only([...tags, "Fuel price"]),
          appears("Fuel price", 16),
          kindIs("Fuel price", "topic"),
          absent(/^(fuel|price)$/i, `"fuel" and "price" are not shown on their own: the phrase says it`),
        ],
      },
      {
        title: "Tagged and untagged add up",
        story:
          "Now three more people tag #FuelPrice and four more write it out. They are one trend, so the " +
          "people add up. Before, Trending saw only the three who tagged it.",
        run: async (w) => {
          await w.add([
            ...w.people(50, 3).map((by, i) => ({ by, text: TAGGED_FUEL[i], at: at(10, 13) })),
            ...w.people(53, 4).map((by, i) => ({ by, text: UNTAGGED_FUEL[i], at: at(10, 13) })),
          ]);
        },
        checks: [
          only([...tags, "#fuelprice"]),
          appears("#fuelprice", 23),
          kindIs("#fuelprice", "hashtag"),
          wasBefore("#fuelprice", 3),
        ],
      },
      {
        title: "People who write in other languages, or a mixture",
        story:
          "Nine people write about the Eko bridge in English mixed with Pidgin. Eight wish each other a happy " +
          "new year in Yoruba, with its tone marks and dots.",
        run: async (w) => {
          await w.add([
            ...w.people(60, 9).map((by, i) => ({ by, text: EKO_BRIDGE[i], at: at(6, 8) })),
            ...w.people(70, 8).map((by, i) => ({ by, text: NEW_YEAR_YORUBA[i], at: at(6, 8) })),
          ]);
        },
        checks: [
          only([...tags, "#fuelprice", "Eko bridge", "Ọdún tuntun"]),
          appears("Eko bridge", 9),
          appears("Ọdún tuntun", 8),
          kindIs("Ọdún tuntun", "topic"),
        ],
      },
      {
        title: "Not enough people",
        story:
          "Four people argue about jollof rice, twice each. One person posts the same advert twelve times. " +
          "Two people tag #AfroBeats. It takes different people, not more posts.",
        run: async (w) => {
          await w.add([
            ...w.people(80, 4).flatMap((by, i) => [
              { by, text: JOLLOF[i * 2], at: at(5, 6) },
              { by, text: JOLLOF[i * 2 + 1], at: at(5, 6) },
            ]),
            ...Array.from({ length: 12 }, () => ({
              by: w.person(90),
              text: "Buy cheap sneakers now, link in bio",
              at: at(4, 5),
            })),
            ...w.people(91, 2).map((by) => ({ by, text: "New release #AfroBeats", at: at(4, 5) })),
          ]);
        },
        checks: [
          only([...tags, "#fuelprice", "Eko bridge", "Ọdún tuntun"]),
          absent(/jollof/i, `"Jollof rice" is not trending: 4 people`),
          absent(/sneakers/i, `an advert posted twelve times by one person is not trending`),
          absent("#afrobeats", `"#afrobeats" is not trending: only 2 people`),
        ],
      },
      {
        title: "Things that must not count",
        story:
          "Eight people each post privately, to friends only, scheduled for later, or with #giveaway in a " +
          "post a moderator then hid. None of it is public, so none of it is a trend. (Moderator-hidden posts " +
          "used to count.)",
        run: async (w) => {
          const when = at(3, 4);
          await w.add([
            ...w.people(100, 8).map((by) => ({ by, text: "Secret merger announcement soon", at: when, extra: { Visibility: "me" } })),
            ...w.people(100, 8).map((by) => ({ by, text: "Surprise party planning thread", at: when, extra: { Visibility: "friends" } })),
            ...w.people(108, 8).map((by) => ({
              by,
              text: "Launch teaser countdown begins",
              at: when,
              extra: { scheduledFor: new Date(w.start + 3 * HOUR).toISOString() },
            })),
            ...w.people(116, 8).map((by) => ({ by, text: "Win big in the #giveaway", at: when, extra: { hidden: true } })),
          ]);
        },
        checks: [
          only([...tags, "#fuelprice", "Eko bridge", "Ọdún tuntun"]),
          absent(/merger/i, `private posts are not trending`),
          absent(/surprise/i, `friends-only posts are not trending`),
          absent(/teaser/i, `scheduled posts are not trending`),
          absent("#giveaway", `moderator-hidden posts are not trending any more`),
          { text: "before, the moderator-hidden #giveaway did trend", ok: ({ before }) => !!find(before, "#giveaway") },
        ],
      },
      {
        title: "Everyday things get busier",
        story:
          "Twenty more people than usual mention Lagos traffic. Together with the usual crowd that is a lot " +
          "of people, but it is only a little above what is normal for it, so it is not news.",
        run: async (w) => {
          const lagos = CHATTER.filter((text) => text.startsWith("Lagos traffic"));
          await w.add(w.people(120, 20).map((by, i) => ({ by, text: lagos[i % lagos.length], at: at(2, 4) })));
        },
        checks: [
          only([...tags, "#fuelprice", "Eko bridge", "Ọdún tuntun"]),
          absent(/lagos|traffic/i, `"Lagos traffic" is not trending: busier than usual is not new`),
        ],
      },
      {
        title: "A private person's name goes round",
        story:
          "Seven people write about someone they know. A name looks like any other two words, so it trends. " +
          "Nothing in the posts says it is a private person.",
        run: async (w) => {
          await w.add(w.people(0, 7).map((by, i) => ({ by, text: PRIVATE_NAME[i], at: at(1, 2) })));
        },
        checks: [
          only([...tags, "#fuelprice", "Eko bridge", "Ọdún tuntun", "Dayo Adeniran"]),
          appears("Dayo Adeniran", 7),
          kindIs("Dayo Adeniran", "topic"),
        ],
      },
      {
        title: "An admin hides it",
        story:
          "The admin types the name (or taps Hide beside it). It leaves Trending straight away on this server " +
          "and within a few minutes everywhere. The posts are untouched.",
        run: (w) => w.hide("Dayo Adeniran", "private person"),
        checks: [
          absent("Dayo Adeniran", `"Dayo Adeniran" is hidden`),
          only([...tags, "#fuelprice", "Eko bridge", "Ọdún tuntun"]),
        ],
      },
      {
        title: "And shows it again",
        story: "Hiding is not permanent: Show again puts it back.",
        run: (w) => w.show("Dayo Adeniran"),
        checks: [only([...tags, "#fuelprice", "Eko bridge", "Ọdún tuntun", "Dayo Adeniran"]), appears("Dayo Adeniran", 7)],
      },
      {
        title: "Likes, comments and reposts do not move anything",
        story:
          "The fuel-price posts get 60 likes each. Forty more people comment on them and twenty repost them, " +
          "all using the same words. Only people writing public posts of their own count.",
        run: async (w) => {
          await postsCollection.updateMany(
            { Caption: { $regex: "fuel ?price", $options: "i" } },
            { $set: { NoOfLikes: 60, NoOfComment: 3, NoOfShares: 2 } }
          );
          await w.db.collection("Posts_Likes").insertMany(
            Array.from({ length: 400 }, (_, i) => ({
              postId: `sim-${i + 1}`,
              userId: w.person(i % USER_COUNT),
              _seed: SEED_TAG,
            }))
          );
          await w.add([
            ...w.people(100, 40).map((by) => ({
              by,
              text: "Fuel price is a disgrace, I agree with this",
              at: at(0.5, 1),
              extra: { Type: "comment", ParentId: "sim-1" },
            })),
            ...w.people(0, 20).map((by) => ({
              by,
              text: "Fuel price: everyone needs to read this",
              at: at(0.5, 1),
              extra: { Type: "repost", ParentId: "sim-1" },
            })),
          ]);
        },
        checks: [
          only([...tags, "#fuelprice", "Eko bridge", "Ọdún tuntun", "Dayo Adeniran"]),
          appears("#fuelprice", 23),
        ],
      },
    ];

    // ── Run and print ───────────────────────────────────────────────────────────────────────────
    const COLUMN = 40;
    const cell = (row: Row | undefined) => {
      if (!row) return "".padEnd(COLUMN);
      const text = `${row.label}${row.kind === "topic" ? " (topic)" : ""}`;
      const people = `${row.people} people`;
      return `${text.padEnd(COLUMN - people.length)}${people}`;
    };
    const bar = (title: string) => `\n${`── ${title} `.padEnd(96, "─")}`;

    let last: Row[] = [];
    for (const [index, step] of steps.entries()) {
      await step.run(world);
      const view: View = { before: await before(), now: await now(), words: await naiveWords() };

      console.log(bar(`${index + 1}. ${step.title}`));
      console.log(wrap(step.story));
      console.log(`\n   ${"BEFORE (hashtags only)".padEnd(COLUMN)}  NOW (hashtags and plain text)`);
      const length = Math.max(view.before.length, view.now.length, 1);
      for (let i = 0; i < length; i++) {
        const row = view.now[i];
        const isNew = row && !last.some((previous) => previous.label === row.label);
        const left = i === 0 && view.before.length === 0 ? "(nothing)".padEnd(COLUMN) : cell(view.before[i]);
        const right = i === 0 && view.now.length === 0 ? "(nothing)" : `${cell(row)}${isNew ? "  ← new" : ""}`.trimEnd();
        console.log(`   ${left}  ${right}`);
      }
      const gone = last.filter((previous) => !view.now.some((row) => row.label === previous.label));
      if (gone.length) console.log(`   gone: ${gone.map((row) => row.label).join(", ")}`);

      if (index === 0) {
        console.log(`\n   Without a normal level to compare with, the most-written words today would be:`);
        console.log(`   ${view.words.slice(0, 6).map((word) => `${word.label} (${word.people} people)`).join(", ")}`);
      }

      console.log("");
      for (const check of step.checks) {
        const ok = check.ok(view);
        if (!ok) failures++;
        console.log(`   ${ok ? "✓" : "✗"} ${check.text}`);
      }
      last = view.now;
    }

    console.log(bar("Summary"));
    console.log(
      failures === 0
        ? `\n   All ${steps.reduce((n, s) => n + s.checks.length, 0)} expectations held.`
        : `\n   ${failures} expectation(s) did NOT hold: see the ✗ lines above.`
    );

    if (keep) {
      console.log(`\nThe database is still running. Point the web app at it:`);
      console.log(`   MONGOLINK=${mongod.url} MONGODB_DATABASE=${DATABASE}`);
      console.log(`The sim users are sim_user_001 to sim_user_${USER_COUNT}. Press Ctrl-C to stop it and delete its data.`);
      await new Promise<void>((resolve) => {
        process.once("SIGINT", resolve);
        process.once("SIGTERM", resolve);
      });
    }
  } finally {
    await mongod.stop();
  }
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
