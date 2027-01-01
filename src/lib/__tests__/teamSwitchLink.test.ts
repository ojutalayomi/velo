import { safeNext, switchLink, tappedNote } from "../teamSwitchLink";

it("only ever goes to a page of this app", () => {
  expect(safeNext(new URLSearchParams(switchLink("o", "/chats/c?a=1&b=2").split("?")[1]).get("next"))).toBe("/chats/c?a=1&b=2");
  for (const bad of [null, "", "https://evil.test", "//evil.test", "/\\evil.test", "/a\nb", "javascript:alert(1)"]) expect(safeNext(bad)).toBe("/home");
});

it("takes a tap's note once, and only while it is fresh", async () => {
  const notes = new Map<string, string>();
  Object.assign(globalThis, {
    caches: { open: async () => ({ match: async (k: string) => { const note = notes.get(k); return note && { text: async () => note }; }, delete: async (k: string) => notes.delete(k) }) },
  });
  notes.set("a", String(Date.now()));
  notes.set("old", String(Date.now() - 120_000));
  expect([await tappedNote("a"), await tappedNote("a"), await tappedNote("old"), await tappedNote("none")]).toEqual([true, false, false, false]);
});
