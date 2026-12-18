import { DELETED_MARKER } from "../messageDeletion";
import { mergeHits, searchLoadedMessages } from "../localMessageSearch";
import type { MessageHit } from "../chatSearch";

const msg = (over: Record<string, unknown>) =>
  ({
    _id: "m",
    chatId: "c1",
    content: "hello world",
    messageType: "Text",
    timestamp: "2026-01-01T00:00:00Z",
    chatType: "DM",
    sender: { id: "u", name: "U", username: "u", displayPicture: "", verified: false },
    ...over,
  }) as never;

describe("searchLoadedMessages", () => {
  const list = [
    msg({ _id: "1", content: "Hello there", timestamp: "2026-01-01T00:00:00Z" }),
    msg({ _id: "2", content: "say HELLO again", timestamp: "2026-01-03T00:00:00Z" }),
    msg({ _id: "3", content: `hello deleted${DELETED_MARKER}` }),
    msg({ _id: "4", content: "hello secret", viewOnce: true }),
    msg({ _id: "5", content: "hello", messageType: "Poll" }),
    msg({ _id: "6", content: "hello locked", chatId: "locked" }),
    msg({ _id: "7", content: "nothing here" }),
  ];

  it("matches ignoring case, newest first, and skips what the server skips", () => {
    const ids = searchLoadedMessages(list, "hello", (id) => id !== "locked").map((h) => h._id);
    expect(ids).toEqual(["2", "1"]);
  });

  it("returns nothing for an empty query and caps the number of hits", () => {
    expect(searchLoadedMessages(list, "  ")).toEqual([]);
    expect(searchLoadedMessages(list, "hello", () => true, 1)).toHaveLength(1);
  });
});

describe("mergeHits", () => {
  const hit = (id: string, at: string, content = "x"): MessageHit => ({
    _id: id, chatId: "c", content, messageType: "Text", timestamp: at, sender: { id: "u" },
  });

  it("lists a message once, preferring the first list, newest first", () => {
    const merged = mergeHits(
      [hit("a", "2026-01-02T00:00:00Z", "local"), hit("b", "2026-01-01T00:00:00Z")],
      [hit("a", "2026-01-02T00:00:00Z", "server"), hit("c", "2026-01-03T00:00:00Z")]
    );
    expect(merged.map((h) => h._id)).toEqual(["c", "a", "b"]);
    expect(merged.find((h) => h._id === "a")?.content).toBe("local");
  });
});
