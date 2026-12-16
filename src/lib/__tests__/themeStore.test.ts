import { isTheme, readTheme, resolveTheme, writeTheme } from "../themeStore";

describe("themeStore", () => {
  beforeEach(() => localStorage.clear());

  it("follows the system when nothing is saved or the value is junk", () => {
    expect(readTheme()).toBe("system");
    localStorage.setItem("theme", "purple");
    expect(readTheme()).toBe("system");
  });

  it("remembers a choice and tells subscribers", () => {
    const seen = jest.fn();
    window.addEventListener("velo:theme", seen);
    writeTheme("dark");
    expect(readTheme()).toBe("dark");
    expect(seen).toHaveBeenCalled();
    window.removeEventListener("velo:theme", seen);
  });

  it("resolves system to the device preference", () => {
    expect(resolveTheme("system", true)).toBe("dark");
    expect(resolveTheme("system", false)).toBe("light");
    expect(resolveTheme("light", true)).toBe("light");
    expect(isTheme("dark")).toBe(true);
    expect(isTheme("x")).toBe(false);
  });
});
