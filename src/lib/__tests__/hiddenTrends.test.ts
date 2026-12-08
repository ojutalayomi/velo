/** @jest-environment node */
import type { Collection } from "mongodb";

import {
  HIDDEN_REASON_MAX_LENGTH,
  HIDDEN_TERM_MAX_LENGTH,
  HIDDEN_TREND_LIMIT,
  hideTrendTerm,
  isTrendHidden,
  parseHideReason,
  parseHideTerm,
  unhideTrendKey,
} from "../hiddenTrends";
import type { Trend } from "../trends";
import type { HiddenTrendSchema } from "../types/type";

jest.mock("../mongodb", () => ({ MongoDBClient: jest.fn() }));

describe("parseHideTerm", () => {
  it.each([
    ["fuel price", "fuel price", "fuelprice"],
    ["  Fuel   Price ", "fuel price", "fuelprice"],
    ["#FuelPrice", "fuelprice", "fuelprice"],
    ["##fuel_price", "fuel_price", "fuelprice"],
    ["École", "école", "école"],
  ])("turns %p into a term and a key", (input, term, key) => {
    expect(parseHideTerm(input)).toEqual({ term, key });
  });

  it.each([undefined, null, 12, {}, "", "   ", "#", "###", "a", "!!", "😂😂"])(
    "rejects %p",
    (input) => {
      expect(parseHideTerm(input)).toEqual({ error: expect.any(String) });
    }
  );

  it("rejects a term that is too long", () => {
    expect(parseHideTerm("a".repeat(HIDDEN_TERM_MAX_LENGTH))).toHaveProperty("key");
    expect(parseHideTerm("a".repeat(HIDDEN_TERM_MAX_LENGTH + 1))).toHaveProperty("error");
  });
});

describe("parseHideReason", () => {
  it("allows no reason, trims one, and bounds its length", () => {
    expect(parseHideReason(undefined)).toBeUndefined();
    expect(parseHideReason("")).toBeUndefined();
    expect(parseHideReason("   ")).toBeUndefined();
    expect(parseHideReason("  abusive  ")).toBe("abusive");
    expect(parseHideReason("x".repeat(HIDDEN_REASON_MAX_LENGTH + 1))).toHaveProperty("error");
    expect(parseHideReason(5)).toHaveProperty("error");
  });
});

describe("isTrendHidden", () => {
  const hashtag = (tag: string): Trend => ({ tag, kind: "hashtag", postCount: 5, authorCount: 5 });
  const topic = (tag: string): Trend => ({ tag, kind: "topic", postCount: 5, authorCount: 5 });
  const hidden = (...keys: string[]) => new Set(keys);

  it("shows everything when nothing is hidden", () => {
    expect(isTrendHidden(topic("fuel price"), hidden())).toBe(false);
  });

  it("hides a term however it is written, as a hashtag or as text", () => {
    const keys = hidden("fuelprice");
    expect(isTrendHidden(topic("Fuel Price"), keys)).toBe(true);
    expect(isTrendHidden(hashtag("fuelprice"), keys)).toBe(true);
    expect(isTrendHidden(hashtag("fuel_price"), keys)).toBe(true);
    expect(isTrendHidden(topic("fuel queue"), keys)).toBe(false);
  });

  it("hides a phrase that contains a hidden word, because the aim is to stop the word appearing", () => {
    const keys = hidden("wahala");
    expect(isTrendHidden(topic("Wahala"), keys)).toBe(true);
    expect(isTrendHidden(topic("fuel wahala"), keys)).toBe(true);
    expect(isTrendHidden(topic("wahala again"), keys)).toBe(true);
  });

  it("hides a hashtag that spells the hidden word as a separate word", () => {
    expect(isTrendHidden(hashtag("wahala_everywhere"), hidden("wahala"))).toBe(true);
    expect(isTrendHidden(hashtag("fuel_wahala_again"), hidden("wahala"))).toBe(true);
  });

  it("cannot split a hashtag written as one word, so only an exact hide catches it", () => {
    expect(isTrendHidden(hashtag("fuelwahala"), hidden("wahala"))).toBe(false);
    expect(isTrendHidden(hashtag("fuelwahala"), hidden("fuelwahala"))).toBe(true);
  });

  it("does not hide a trend just because a hidden word is part of a longer word", () => {
    expect(isTrendHidden(topic("wahalas galore"), hidden("wahala"))).toBe(false);
    expect(isTrendHidden(hashtag("wahalaland"), hidden("wahala"))).toBe(false);
  });

  it("treats a trend with no kind as a hashtag", () => {
    expect(isTrendHidden({ tag: "wahala_again", postCount: 3, authorCount: 3 }, hidden("wahala"))).toBe(true);
    expect(isTrendHidden({ tag: "wahala", postCount: 3, authorCount: 3 }, hidden("wahala"))).toBe(true);
    expect(isTrendHidden({ tag: "velo", postCount: 3, authorCount: 3 }, hidden("wahala"))).toBe(false);
  });
});

describe("hiding and showing a term", () => {
  function collection(overrides: Record<string, jest.Mock> = {}) {
    const methods = {
      findOne: jest.fn().mockResolvedValue(null),
      countDocuments: jest.fn().mockResolvedValue(0),
      updateOne: jest.fn().mockResolvedValue({ upsertedCount: 1 }),
      deleteOne: jest.fn().mockResolvedValue({ deletedCount: 1 }),
      ...overrides,
    };
    return { methods, col: methods as unknown as Collection<HiddenTrendSchema> };
  }
  const entry = { term: "fuel price", key: "fuelprice", adminId: "admin1" };

  it("stores the term under its key, once, with who and when", async () => {
    const { col, methods } = collection();
    expect(await hideTrendTerm(col, { ...entry, reason: "abusive" })).toBe("hidden");
    expect(methods.updateOne).toHaveBeenCalledWith(
      { _id: "fuelprice" },
      {
        $setOnInsert: {
          term: "fuel price",
          hiddenBy: "admin1",
          hiddenAt: expect.any(String),
          reason: "abusive",
        },
      },
      { upsert: true }
    );
  });

  it("leaves out an empty reason", async () => {
    const { col, methods } = collection();
    await hideTrendTerm(col, entry);
    expect(methods.updateOne.mock.calls[0][1].$setOnInsert).not.toHaveProperty("reason");
  });

  it("does nothing when the term is already hidden", async () => {
    const { col, methods } = collection({ findOne: jest.fn().mockResolvedValue({ _id: "fuelprice" }) });
    expect(await hideTrendTerm(col, entry)).toBe("already");
    expect(methods.updateOne).not.toHaveBeenCalled();
  });

  it("reports 'already' if another admin hid it between the check and the write", async () => {
    const { col } = collection({ updateOne: jest.fn().mockResolvedValue({ upsertedCount: 0 }) });
    expect(await hideTrendTerm(col, entry)).toBe("already");
  });

  it("refuses once the list is full", async () => {
    const { col, methods } = collection({
      countDocuments: jest.fn().mockResolvedValue(HIDDEN_TREND_LIMIT),
    });
    expect(await hideTrendTerm(col, entry)).toBe("full");
    expect(methods.updateOne).not.toHaveBeenCalled();
  });

  it("shows a term again, and says whether there was anything to show", async () => {
    const { col, methods } = collection();
    expect(await unhideTrendKey(col, "fuelprice")).toBe(true);
    expect(methods.deleteOne).toHaveBeenCalledWith({ _id: "fuelprice" });
    methods.deleteOne.mockResolvedValue({ deletedCount: 0 });
    expect(await unhideTrendKey(col, "nothing")).toBe(false);
  });
});
