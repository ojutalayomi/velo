import {
  existingDirectChat,
  groupComposeUrl,
  groupProblem,
  normalizePeopleQuery,
  recentPeople,
} from "@/lib/composeChat";
import type { ConvoType } from "@/lib/types/type";

const convo = (over: Partial<ConvoType>): ConvoType =>
  ({
    id: "c1",
    type: "DM",
    name: "Ada",
    participants: ["me", "ada"],
    displayPicture: "",
    verified: false,
    deleted: false,
    lastUpdated: "2026-06-10T10:00:00.000Z",
    ...over,
  }) as ConvoType;

describe("normalizePeopleQuery", () => {
  it("keeps letters, digits and spaces, and ignores a leading @", () => {
    expect(normalizePeopleQuery("  @Ada Love-lace! ")).toBe("Ada Lovelace");
    expect(normalizePeopleQuery("@@ada")).toBe("ada");
  });

  it("is empty when nothing searchable is left", () => {
    expect(normalizePeopleQuery("   ")).toBe("");
    expect(normalizePeopleQuery("@")).toBe("");
    expect(normalizePeopleQuery("!!!")).toBe("");
  });
});

describe("existingDirectChat", () => {
  const chats = [
    convo({ id: "dm", participants: ["me", "ada"] }),
    convo({ id: "group", type: "Group", participants: ["me", "bo"] }),
    convo({ id: "mine", type: "Personal", participants: ["me"] }),
  ];

  it("finds the one-to-one chat with a person", () => {
    expect(existingDirectChat(chats, "me", "ada")).toBe("dm");
  });

  it("does not mistake a two-person group for a conversation with them", () => {
    expect(existingDirectChat(chats, "me", "bo")).toBeUndefined();
  });

  it("finds your own space for yourself", () => {
    expect(existingDirectChat(chats, "me", "me")).toBe("mine");
  });

  it("is undefined when there is no chat yet", () => {
    expect(existingDirectChat(chats, "me", "zed")).toBeUndefined();
  });
});

describe("recentPeople", () => {
  it("lists the other person of each one-to-one chat, newest first", () => {
    const people = recentPeople(
      [
        convo({ id: "old", participants: ["me", "a"], name: "A", lastUpdated: "2026-01-01T00:00:00.000Z" }),
        convo({ id: "new", participants: ["me", "b"], name: "B", lastUpdated: "2026-06-01T00:00:00.000Z" }),
      ],
      "me"
    );
    expect(people.map((p) => [p.userId, p.chatId])).toEqual([
      ["b", "new"],
      ["a", "old"],
    ]);
  });

  it("prefers the current profile and leaves out groups, bots, your own space and deleted chats", () => {
    const people = recentPeople(
      [
        convo({
          id: "dm",
          participants: ["me", "ada"],
          profiles: { ada: { name: "Ada L", username: "ada", displayPicture: "p.png", verified: true } },
        }),
        convo({ id: "g", type: "Group", participants: ["me", "x", "y"] }),
        convo({ id: "bot", participants: ["me", "bot"], isBot: true }),
        convo({ id: "mine", type: "Personal", participants: ["me"] }),
        convo({ id: "gone", participants: ["me", "z"], deleted: true }),
      ],
      "me"
    );
    expect(people).toEqual([
      { userId: "ada", chatId: "dm", name: "Ada L", username: "ada", displayPicture: "p.png", verified: true },
    ]);
  });

  it("stops at the limit", () => {
    const many = Array.from({ length: 12 }, (_, i) => convo({ id: `c${i}`, participants: ["me", `u${i}`] }));
    expect(recentPeople(many, "me", 5)).toHaveLength(5);
  });
});

describe("groupComposeUrl", () => {
  it("encodes the name and description so they survive the trip", () => {
    const url = groupComposeUrl(" Cats & Dogs #1 ", "a=b&c");
    const params = new URL(url, "http://x").searchParams;
    expect(url.startsWith("/chats/new?")).toBe(true);
    expect(params.get("type")).toBe("group");
    expect(params.get("groupName")).toBe("Cats & Dogs #1");
    expect(params.get("groupDescription")).toBe("a=b&c");
  });
});

describe("groupProblem", () => {
  it("needs you and someone else, and a name", () => {
    expect(groupProblem(1, "Team")).toMatch(/at least one person/i);
    expect(groupProblem(2, "   ")).toMatch(/name/i);
    expect(groupProblem(2, "Team")).toBeNull();
  });
});
