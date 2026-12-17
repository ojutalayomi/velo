import {
  activeTabIndex,
  DEFAULT_BOTTOM_BAR,
  isBottomBarPrefs,
  parseBottomBarPrefs,
  readBottomBarPrefs,
  writeBottomBarPrefs,
} from "../bottomBarStore";

describe("bottomBarStore", () => {
  beforeEach(() => localStorage.clear());

  it("is the classic bar without labels until a choice is made", () => {
    expect(readBottomBarPrefs()).toEqual(DEFAULT_BOTTOM_BAR);
    expect(DEFAULT_BOTTOM_BAR).toEqual({ style: "classic", labels: false });
  });

  it("falls back for junk and keeps the good half of a damaged value", () => {
    expect(parseBottomBarPrefs("not json")).toEqual(DEFAULT_BOTTOM_BAR);
    expect(parseBottomBarPrefs(JSON.stringify({ style: "wild", labels: true }))).toEqual({
      style: "classic",
      labels: true,
    });
    expect(parseBottomBarPrefs(null)).toEqual(DEFAULT_BOTTOM_BAR);
  });

  it("remembers a choice, tells subscribers and returns a stable object", () => {
    const seen = jest.fn();
    window.addEventListener("velo:bottom-bar", seen);
    writeBottomBarPrefs({ style: "floating", labels: true });
    expect(readBottomBarPrefs()).toEqual({ style: "floating", labels: true });
    expect(readBottomBarPrefs()).toBe(readBottomBarPrefs());
    expect(seen).toHaveBeenCalled();
    window.removeEventListener("velo:bottom-bar", seen);
  });

  it("only accepts a style and a boolean from the API", () => {
    expect(isBottomBarPrefs({ style: "pill", labels: false })).toBe(true);
    expect(isBottomBarPrefs({ style: "pill" })).toBe(false);
    expect(isBottomBarPrefs({ style: "x", labels: false })).toBe(false);
    expect(isBottomBarPrefs(null)).toBe(false);
  });

  it("keeps a tab active on its sub pages but not on look-alike names", () => {
    const routes = ["home", "explore", "notifications", "chats", "ada"];
    expect(activeTabIndex(routes, "chats")).toBe(3);
    expect(activeTabIndex(routes, "notifications/settings")).toBe(2);
    expect(activeTabIndex(routes, "chatsx")).toBe(-1);
    expect(activeTabIndex(routes, "general")).toBe(-1);
  });
});
