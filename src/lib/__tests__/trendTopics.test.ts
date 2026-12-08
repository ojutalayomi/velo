import { extractTextTopics, topicKey } from "../trendTopics";

const keys = (caption: unknown) => extractTextTopics(caption).map((topic) => topic.key);
const labels = (caption: unknown) => extractTextTopics(caption).map((topic) => topic.label);

describe("topicKey", () => {
  it("makes hashtags and written-out phrases the same topic", () => {
    for (const text of ["Fuel price", "fuel_price", "#FuelPrice", "FUEL   PRICE", "fuel-price"]) {
      expect(topicKey(text)).toBe("fuelprice");
    }
  });

  it("keeps non-ASCII letters and lowercases them, which MongoDB's $toLower cannot", () => {
    expect(topicKey("ÉCOLE")).toBe("école");
    expect(topicKey("Ọjọ́ Ẹtì")).toBe("ọjọ́ẹtì");
    expect(topicKey("Ɗan uwa")).toBe("ɗanuwa");
  });

  it("drops punctuation, apostrophes and emoji, and keeps digits", () => {
    expect(topicKey("Don't! 😂 2026")).toBe("dont2026");
    expect(topicKey("???")).toBe("");
  });
});

describe("extractTextTopics", () => {
  it("finds single words and adjacent two-word phrases without any hashtag", () => {
    expect(keys("Fuel price is up again").sort()).toEqual(["fuel", "fuelprice", "price"]);
    expect(extractTextTopics("Fuel price is up")).toContainEqual({
      key: "fuelprice",
      label: "Fuel price",
      words: ["fuel", "price"],
    });
  });

  it("keeps the words as typed for display", () => {
    expect(labels("JAMB results out")).toEqual(
      expect.arrayContaining(["JAMB", "results", "JAMB results"])
    );
  });

  it("does not form a phrase across filler words, punctuation or new lines", () => {
    expect(keys("price of fuel")).toEqual(["price", "fuel"]);
    expect(keys("Lagos. Fuel price")).not.toContain("lagosfuel");
    expect(keys("Lagos, Abuja")).not.toContain("lagosabuja");
    expect(keys("Lagos\nAbuja")).not.toContain("lagosabuja");
    expect(keys("Lagos - Abuja road")).not.toContain("lagosabuja");
  });

  it("lets a hyphen or apostrophe stay inside a phrase", () => {
    expect(keys("cross-border trade")).toEqual(
      expect.arrayContaining(["crossborder", "bordertrade"])
    );
    expect(keys("Dangote's refinery")).toContain("dangotesrefinery");
  });

  it("reads Pidgin and English mixed in one post, ignoring the Pidgin filler", () => {
    const found = keys("Abeg wetin dey happen with fuel price for Lagos today?");
    expect(found).toEqual(expect.arrayContaining(["happen", "fuel", "price", "fuelprice", "lagos"]));
    for (const filler of ["abeg", "wetin", "dey", "today", "with", "for"]) {
      expect(found).not.toContain(filler);
    }
  });

  it("treats accented and differently-cased spellings of a word as one topic", () => {
    expect(keys("ÉCOLE École école")).toEqual(["école", "écoleécole"]);
    expect(keys("Nàìjíríà ọjọ́ àìkú")).toEqual(
      expect.arrayContaining(["nàìjíríà", "ọjọ́", "àìkú"])
    );
  });

  it("does not read hashtags, links, mentions or e-mail addresses as text", () => {
    // The hashtag is not text, and it also ends the phrase: no "great thread".
    expect(keys("Great #FuelPrice thread")).toEqual(["great", "thread"]);
    expect(keys("fuel #wahala price")).toEqual(["fuel", "price"]);
    expect(
      keys("check https://example.com/fuel-price and www.example.com/deals @dangote me@fuel.com")
    ).toEqual(["check"]);
  });

  it("ignores numbers, laughter, very short and very long words", () => {
    expect(keys("2026 naira 500")).toEqual(["naira"]);
    expect(keys("hahaha hehehe lol omg")).toEqual([]);
    expect(keys(`ab ${"a".repeat(30)}${"b".repeat(5)}`)).toEqual([]);
  });

  it("counts a term once per post however often it is repeated", () => {
    expect(keys("fuel fuel fuel")).toEqual(["fuel", "fuelfuel"]);
  });

  it.each([undefined, null, 12, {}, [], "", "   ", "#### @@@@ ..."])("handles caption %p", (caption) => {
    expect(extractTextTopics(caption)).toEqual([]);
  });

  it("stays fast on pathological captions", () => {
    const started = Date.now();
    for (const caption of [
      "a".repeat(5000),
      "@".repeat(5000),
      "x ".repeat(2500),
      "#".repeat(5000),
      `${"a".repeat(2500)}@${"b".repeat(2400)}`,
      "é́".repeat(2500),
    ]) {
      extractTextTopics(caption);
    }
    expect(Date.now() - started).toBeLessThan(1000);
  });

  it("only reads the first 5000 characters", () => {
    expect(keys(`${" ".repeat(5000)}fuel`)).toEqual([]);
  });
});
