import { matchChats } from "../chatListSearch";
import type { ConvoType } from "../types/type";

const chat = (over: Partial<ConvoType>): ConvoType =>
  ({ id: "c", type: "DM", name: "Chat", lastMessage: "", lastUpdated: "2026-01-01T00:00:00Z", timestamp: "2026-01-01T00:00:00Z", ...over }) as ConvoType;

describe("matchChats", () => {
  const list = [
    chat({ id: "1", name: "Ada Lovelace", lastUpdated: "2026-01-02T00:00:00Z" }),
    chat({ id: "2", name: "Team Adams", type: "Group", lastUpdated: "2026-01-05T00:00:00Z" }),
    chat({ id: "3", name: "Bob", profiles: { u: { name: "Robert", username: "adabob", displayPicture: "", verified: false } } }),
    chat({ id: "4", name: "Ada Hidden", deleted: true }),
    chat({ id: "5", name: "Carl", lastMessage: "ada said hi" }),
  ];

  it("matches a name, or the name or username of someone in the chat, but not the last message", () => {
    const ids = matchChats(list, "ada", "all").map((c) => c.id);
    expect(ids).toEqual(["1", "2", "3"]);
  });

  it("puts names that start with the query first, then the most recent", () => {
    expect(matchChats(list, "ada", "all")[0].id).toBe("1");
    expect(matchChats(list, "AD", "all").map((c) => c.id)).toEqual(["1", "2", "3"]);
  });

  it("filters by kind and returns nothing for the messages filter or an empty query", () => {
    expect(matchChats(list, "ada", "groups").map((c) => c.id)).toEqual(["2"]);
    expect(matchChats(list, "ada", "chats").map((c) => c.id)).toEqual(["1", "3"]);
    expect(matchChats(list, "ada", "messages")).toEqual([]);
    expect(matchChats(list, "  ", "all")).toEqual([]);
  });
});
