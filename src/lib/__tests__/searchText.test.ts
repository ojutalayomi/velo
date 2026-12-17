import { escapeRegex, normalizeSearchQuery, snippetAround, splitHighlight } from "../searchText";

describe("searchText", () => {
  it("accepts a trimmed query of a usable length and rejects the rest", () => {
    expect(normalizeSearchQuery("  hello   world ")).toBe("hello world");
    expect(normalizeSearchQuery(["abc", "x"])).toBe("abc");
    expect(normalizeSearchQuery("a")).toBeNull();
    expect(normalizeSearchQuery("   ")).toBeNull();
    expect(normalizeSearchQuery("x".repeat(101))).toBeNull();
    expect(normalizeSearchQuery(undefined)).toBeNull();
    expect(normalizeSearchQuery(42)).toBeNull();
  });

  it("escapes characters that mean something in a pattern", () => {
    const q = "a.b*c(d)[e]";
    expect(new RegExp(escapeRegex(q)).test(q)).toBe(true);
    expect(new RegExp(escapeRegex("a.b")).test("axb")).toBe(false);
  });

  it("splits text into plain and matching parts, ignoring case", () => {
    expect(splitHighlight("Hello hello HELLO", "hello")).toEqual([
      { text: "Hello", match: true },
      { text: " ", match: false },
      { text: "hello", match: true },
      { text: " ", match: false },
      { text: "HELLO", match: true },
    ]);
    expect(splitHighlight("no match here", "zzz")).toEqual([{ text: "no match here", match: false }]);
    expect(splitHighlight("anything", "")).toEqual([{ text: "anything", match: false }]);
    expect(splitHighlight("a (b) c", "(b)")).toEqual([
      { text: "a ", match: false },
      { text: "(b)", match: true },
      { text: " c", match: false },
    ]);
  });

  it("cuts a snippet around the first match with ellipses where text was removed", () => {
    const text = "x".repeat(120) + " needle " + "y".repeat(120);
    const out = snippetAround(text, "needle", 20);
    expect(out.startsWith("…")).toBe(true);
    expect(out.endsWith("…")).toBe(true);
    expect(out).toContain("needle");
    expect(out.length).toBeLessThan(80);
    expect(snippetAround("short text with\nbreak", "text")).toBe("short text with break");
    expect(snippetAround("z".repeat(500), "nope").endsWith("…")).toBe(true);
  });
});
