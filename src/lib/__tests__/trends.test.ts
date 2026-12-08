import {
  extractHashtags,
  parseTrendLimit,
  TREND_CACHE_TTL_MS,
  TREND_MAX_LIMIT,
  TREND_MIN_AUTHORS,
  TREND_SIDEBAR_LIMIT,
  TREND_TOPIC_MIN_AUTHORS,
  TREND_WINDOW_HOURS,
  trendHref,
  trendKind,
  trendLabel,
} from "../trends";

describe("client-safe trends contract", () => {
  it("exports the shared MVP defaults", () => {
    expect([
      TREND_WINDOW_HOURS,
      TREND_CACHE_TTL_MS,
      TREND_MAX_LIMIT,
      TREND_SIDEBAR_LIMIT,
      TREND_MIN_AUTHORS,
    ]).toEqual([24, 300000, 20, 5, 3]);
  });

  it("asks for more people for a topic written in plain text than for a hashtag", () => {
    expect(TREND_TOPIC_MIN_AUTHORS).toBeGreaterThan(TREND_MIN_AUTHORS);
    expect(TREND_TOPIC_MIN_AUTHORS).toBe(5);
  });

  describe("how a trend is shown and opened", () => {
    it("shows a hashtag with # and opens its hashtag feed", () => {
      const trend = { tag: "velo_2026", kind: "hashtag" as const };
      expect(trendLabel(trend)).toBe("#velo_2026");
      expect(trendHref(trend)).toBe("/hashtag/velo_2026");
    });

    it("shows a topic as written and opens a text search for it", () => {
      const trend = { tag: "Fuel price", kind: "topic" as const };
      expect(trendLabel(trend)).toBe("Fuel price");
      expect(trendHref(trend)).toBe("/search?q=Fuel%20price");
    });

    it("encodes what it links to", () => {
      expect(trendHref({ tag: "Nàìjíríà ọjọ́", kind: "topic" })).toBe(
        `/search?q=${encodeURIComponent("Nàìjíríà ọjọ́")}`
      );
      expect(trendHref({ tag: "a&b=c", kind: "topic" })).toBe("/search?q=a%26b%3Dc");
    });

    it("treats a trend with no kind as a hashtag, as in lists saved before topics existed", () => {
      expect(trendKind({})).toBe("hashtag");
      expect(trendLabel({ tag: "velo" })).toBe("#velo");
      expect(trendHref({ tag: "velo" })).toBe("/hashtag/velo");
    });
  });

  it("extracts renderer-compatible ASCII tokens, lowercases and deduplicates per post", () => {
    expect(extractHashtags("#React #REACT text#Next_16 ##123 #a-b #café #東京 #_")).toEqual([
      "react",
      "next_16",
      "123",
      "a",
      "caf",
      "_",
    ]);
    expect(extractHashtags("#one#two #one_more #ONE")).toEqual(["one", "two", "one_more"]);
  });

  it.each([undefined, null, 12, {}, [], "", "no tags #"])("handles caption %p", (caption) => {
    expect(extractHashtags(caption)).toEqual([]);
  });

  it("defaults only omitted limits and accepts the inclusive range", () => {
    expect(parseTrendLimit(undefined)).toBe(5);
    for (let i = 1; i <= 20; i++) expect(parseTrendLimit(String(i))).toBe(i);
  });

  it.each([
    "",
    "0",
    "21",
    "-1",
    "1.5",
    "1.0",
    "1e1",
    "+5",
    " 5",
    "5 ",
    "NaN",
    "Infinity",
    "5\n",
    "9007199254740993",
    [],
    ["5"],
    ["1", "2"],
  ])("rejects limit %p", (value) => {
    expect(parseTrendLimit(value)).toBeNull();
  });
});
