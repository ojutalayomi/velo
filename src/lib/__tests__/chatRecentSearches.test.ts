import {
  MAX_RECENT_SEARCHES,
  parseRecentSearches,
  readRecentSearches,
  recentSearchesKey,
  withRecentSearch,
  writeRecentSearches,
} from "../chatRecentSearches";

describe("chatRecentSearches", () => {
  beforeEach(() => localStorage.clear());

  it("puts the newest first, removes a repeat ignoring case, and caps the list", () => {
    expect(withRecentSearch(["b", "a"], "A")).toEqual(["A", "b"]);
    expect(withRecentSearch(["a"], "  ")).toEqual(["a"]);
    const many = Array.from({ length: 20 }, (_, i) => `q${i}`);
    expect(withRecentSearch(many, "new")).toHaveLength(MAX_RECENT_SEARCHES);
  });

  it("reads damaged storage as empty and keeps accounts apart", () => {
    expect(parseRecentSearches("not json")).toEqual([]);
    expect(parseRecentSearches('{"a":1}')).toEqual([]);
    expect(parseRecentSearches('["ok", 3, " "]')).toEqual(["ok"]);
    writeRecentSearches("u1", ["one"]);
    expect(readRecentSearches("u1")).toEqual(["one"]);
    expect(readRecentSearches("u2")).toEqual([]);
    writeRecentSearches("u1", []);
    expect(localStorage.getItem(recentSearchesKey("u1"))).toBeNull();
  });
});
