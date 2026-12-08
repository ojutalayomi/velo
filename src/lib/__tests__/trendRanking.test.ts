import {
  type Baseline,
  BaselineBuilder,
  baselineUsable,
  collectMentions,
  inferenceOf,
  rankTrends,
  TREND_BASELINE_MIN_DAYS,
  TREND_BASELINE_MIN_POSTS,
  TREND_CANDIDATE_LIMIT,
  type TrendPost,
} from "../trendRanking";

const NOW = "2026-11-02T12:00:00.000Z";
const at = (minutesAgo: number) => new Date(Date.parse(NOW) - minutesAgo * 60_000).toISOString();

const post = (author: string, caption: unknown, minutesAgo = 60): TrendPost => ({
  author,
  caption,
  time: at(minutesAgo),
});
/** `count` different people, each posting `caption` once. */
const people = (count: number, caption: string, prefix = "u"): TrendPost[] =>
  Array.from({ length: count }, (_, i) => post(`${prefix}${i + 1}`, caption));

const rank = (posts: TrendPost[], baseline: Baseline | null = null) =>
  rankTrends(collectMentions(posts), baseline);
const tags = (posts: TrendPost[], baseline: Baseline | null = null) =>
  rank(posts, baseline).map((trend) => trend.tag);

/**
 * A week of history: 100 posts a day, and `counts` says how many of the 700 mention each term.
 * (A term in 700 of them is in 100 posts a day: that is its "normal level".)
 */
function baselineOf(counts: Record<string, number>, overrides: Partial<Baseline> = {}): Baseline {
  return { days: 7, posts: 700, counts: new Map(Object.entries(counts)), ...overrides };
}

describe("hashtags (the original behaviour, with or without history)", () => {
  it("needs three different people, however many posts", () => {
    expect(rank([...people(2, "#music"), ...people(2, "#music")])).toEqual([]);
    expect(rank([...people(3, "#music"), post("u1", "#music")])).toEqual([
      { tag: "music", kind: "hashtag", postCount: 4, authorCount: 3 },
    ]);
  });

  it("merges spellings of one tag and counts a post once however often it repeats the tag", () => {
    const trends = rank([post("a", "#Tech"), post("b", "#TECH #tech #Tech"), post("c", "so #tech")]);
    expect(trends).toEqual([{ tag: "tech", kind: "hashtag", postCount: 3, authorCount: 3 }]);
  });

  it("treats #fuel_price and #fuelprice as one trend, shown as the commoner spelling", () => {
    const trends = rank([
      post("a", "#fuel_price"),
      post("b", "#fuelprice"),
      post("c", "#fuelprice"),
      post("d", "#fuel_price"),
      post("e", "#fuelprice"),
    ]);
    expect(trends).toEqual([{ tag: "fuelprice", kind: "hashtag", postCount: 5, authorCount: 5 }]);
  });

  it("ignores a hashtag that is only underscores", () => {
    expect(rank(people(5, "#_ #__"))).toEqual([]);
  });

  it("is unchanged by plain text when there is not enough history to know what is normal", () => {
    const posts = [...people(3, "#velo"), ...people(10, "fuel price is high", "v")];
    const hashtagOnly = [{ tag: "velo", kind: "hashtag", postCount: 3, authorCount: 3 }];
    expect(rank(posts, null)).toEqual(hashtagOnly);
    expect(rank(posts, baselineOf({}, { days: 1 }))).toEqual(hashtagOnly);
    expect(rank(posts, baselineOf({}, { posts: TREND_BASELINE_MIN_POSTS - 1 }))).toEqual(hashtagOnly);
  });

  it("orders by people, then posts, then newest post, then name", () => {
    const posts = [
      ...["a", "b", "c", "d"].map((u) => post(u, "#alpha", 300)),
      ...["a", "b", "c"].flatMap((u) => [post(u, "#beta", 400), post(u, "#beta", 401)]),
      ...["a", "b", "c"].map((u, i) => post(u, "#gamma", 60 + i * 100)),
      ...["a", "b", "c"].map((u, i) => post(u, "#epsilon", 60 + i * 100)),
      ...["a", "b", "c"].map((u, i) => post(u, "#delta", 120 + i * 100)),
    ];
    expect(tags(posts)).toEqual(["alpha", "beta", "epsilon", "gamma", "delta"]);
  });

  it("keeps at most the candidate limit, leaving room for admins to hide some", () => {
    const posts = Array.from({ length: TREND_CANDIDATE_LIMIT + 5 }, (_, i) =>
      people(3, `#t${String(i).padStart(2, "0")}`)
    ).flat();
    const trends = rank(posts);
    expect(trends).toHaveLength(TREND_CANDIDATE_LIMIT);
    expect(trends[0].tag).toBe("t00");
  });
});

describe("topics written in plain text", () => {
  const history = baselineOf({ god: 400, love: 300 });

  it("lets people who never use hashtags make something trend", () => {
    expect(rank(people(6, "Fuel price is up again, abeg"), history)).toEqual([
      { tag: "Fuel price", kind: "topic", postCount: 6, authorCount: 6 },
    ]);
  });

  it("shows the phrase, not each of its words, when the phrase explains them", () => {
    expect(tags(people(8, "fuel price"), history)).toEqual(["fuel price"]);
  });

  it("keeps a word that is used well beyond any one phrase", () => {
    const posts = [...people(6, "fuel price"), ...people(8, "fuel queue", "q")];
    expect(tags(posts, history).sort()).toEqual(["fuel", "fuel price", "fuel queue"]);
  });

  it("needs five different people, which is more than a hashtag", () => {
    expect(rank(people(4, "fuel price"), history)).toEqual([]);
    expect(rank(people(5, "fuel price"), history)).toHaveLength(1);
  });

  it("counts a person once however often they post about it", () => {
    const posts = [...people(4, "fuel price"), post("u1", "fuel price"), post("u1", "fuel price")];
    expect(rank(posts, history)).toEqual([]);
  });

  it("does not trend words that are always popular, in English or another language", () => {
    const posts = [
      ...people(40, "God is good, thank God", "g"),
      ...people(30, "Ọlọ́run ni ọba", "y"),
    ];
    const normal = baselineOf({ god: 300, good: 280, ọlọ́run: 250, ọba: 200 });
    expect(rank(posts, normal)).toEqual([]);
  });

  it("does trend something new, however popular the everyday words around it", () => {
    const posts = [...people(40, "God is good", "g"), ...people(9, "Burna Boy concert", "b")];
    const result = tags(posts, baselineOf({ god: 300, good: 280 }));
    expect(result).toEqual(["Boy concert", "Burna Boy"]);
  });

  it("compares with the day's traffic, so a busy day does not make everything trend", () => {
    // Normally "jollof" is in 5 of every 100 posts a day. Today it is in 20.
    const normal = baselineOf({ jollof: 35 });
    const jollof = people(20, "jollof", "j");
    const quietDay = [...jollof, ...people(80, "lol", "o")];
    expect(tags(quietDay, normal)).toEqual(["jollof"]);
    // Four times the usual traffic: 20 is just its usual share of a bigger crowd.
    const busyDay = [...jollof, ...people(380, "lol", "o")];
    expect(tags(busyDay, normal)).toEqual([]);
  });

  it("shows the spelling most people used", () => {
    const posts = [
      ...people(2, "Lagos traffic", "a"),
      ...people(4, "lagos traffic", "b"),
      post("c1", "LAGOS traffic"),
    ];
    expect(tags(posts, history)).toEqual(["lagos traffic"]);
  });

  it("reads words with accents and tone marks", () => {
    const found = tags(people(6, "Nàìjíríà ọjọ́ àìkú"), history).map((tag) => tag.normalize("NFC"));
    expect(found).toEqual(["Nàìjíríà ọjọ́".normalize("NFC"), "ọjọ́ àìkú".normalize("NFC")]);
  });
});

describe("tagged and untagged posts about the same thing", () => {
  const history = baselineOf({ god: 400 });

  it("add up: #fuelprice and 'fuel price' are one topic", () => {
    const posts = [...people(2, "#fuelprice", "t"), ...people(3, "fuel price is crazy", "p")];
    expect(rank(posts, history)).toEqual([
      { tag: "fuel price", kind: "topic", postCount: 5, authorCount: 5 },
    ]);
  });

  it("stays a hashtag once enough people tagged it, and also counts everyone who wrote it out", () => {
    const posts = [...people(3, "#fuelprice", "t"), ...people(4, "fuel price is crazy", "p")];
    expect(rank(posts, history)).toEqual([
      { tag: "fuelprice", kind: "hashtag", postCount: 7, authorCount: 7 },
    ]);
  });

  it("counts a post that tags and writes it out once, and a person who does both once", () => {
    const posts = [
      post("a", "fuel price #fuelprice"),
      post("a", "fuel price again"),
      ...people(4, "fuel price", "p"),
    ];
    expect(rank(posts, history)).toEqual([
      { tag: "fuel price", kind: "topic", postCount: 6, authorCount: 5 },
    ]);
  });

  it("shows a tagged phrase once, not again as each of the words people also wrote out", () => {
    const posts = [...people(3, "#fuel_wahala", "t"), ...people(6, "fuel wahala again", "p")];
    expect(rank(posts, history)).toEqual([
      { tag: "fuel_wahala", kind: "hashtag", postCount: 9, authorCount: 9 },
    ]);
  });

  it("does not let a popular everyday word swallow a hashtag with the same name", () => {
    // "love" is normally in 71 posts a day, so 70 today is nothing new.
    const everyday = baselineOf({ love: 500 });
    const posts = [...people(3, "#love", "t"), ...people(70, "love you all", "p")];
    expect(rank(posts, everyday)).toEqual([
      { tag: "love", kind: "hashtag", postCount: 3, authorCount: 3 },
    ]);
  });
});

describe("history (the baseline)", () => {
  it("is only usable with enough days and posts", () => {
    expect(baselineUsable(null)).toBe(false);
    expect(baselineUsable(baselineOf({}, { days: TREND_BASELINE_MIN_DAYS - 1 }))).toBe(false);
    expect(baselineUsable(baselineOf({}, { posts: TREND_BASELINE_MIN_POSTS - 1 }))).toBe(false);
    expect(
      baselineUsable(
        baselineOf({}, { days: TREND_BASELINE_MIN_DAYS, posts: TREND_BASELINE_MIN_POSTS })
      )
    ).toBe(true);
  });

  it("reports whether plain-text topics are on", () => {
    expect(inferenceOf(null)).toEqual({ enabled: false, baselineDays: 0, baselinePosts: 0 });
    expect(inferenceOf(baselineOf({}))).toEqual({
      enabled: true,
      baselineDays: 7,
      baselinePosts: 700,
    });
  });

  it("counts posts per term and days seen, ignoring rare terms and posts without an author", () => {
    const builder = new BaselineBuilder();
    for (let i = 0; i < 3; i++) builder.add({ ...post(`u${i}`, "jollof rice and #jollof"), day: i });
    builder.add({ ...post("u9", "rareword here"), day: 1 });
    builder.add({ ...post("", "jollof"), day: 6 });
    const baseline = builder.build();
    expect(baseline.posts).toBe(4);
    expect(baseline.days).toBe(3);
    // A post that tags a word and also writes it out counts once.
    expect(baseline.counts.get("jollof")).toBe(3);
    expect(baseline.counts.get("jollofrice")).toBe(3);
    expect(baseline.counts.has("rareword")).toBe(false);
  });
});
