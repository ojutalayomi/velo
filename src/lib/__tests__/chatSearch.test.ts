import { buildMessageSearchFilter, toMessageHit, UNSEARCHABLE_TYPES } from "../chatSearch";
import { DELETED_MARKER } from "../messageDeletion";

describe("buildMessageSearchFilter", () => {
  it("only looks in the given chats, with the query escaped", () => {
    const filter = buildMessageSearchFilter(["c1", "c2"], "a.b+c") as Record<string, unknown>;
    expect(filter.chatId).toEqual({ $in: ["c1", "c2"] });
    const and = filter.$and as { content: { $regex?: string; $options?: string } }[];
    expect(and[0].content).toEqual({ $regex: "a\\.b\\+c", $options: "i" });
  });

  it("leaves out deleted placeholders, view once, system and structured messages", () => {
    const filter = buildMessageSearchFilter(["c1"], "hi") as Record<string, unknown>;
    const and = filter.$and as { content: { $not?: RegExp } }[];
    const notDeleted = and[1].content.$not as RegExp;
    expect(notDeleted.test(`This message was deleted.${DELETED_MARKER}`)).toBe(true);
    expect(notDeleted.test("a normal message")).toBe(false);
    expect(filter.viewOnce).toEqual({ $ne: true });
    expect(filter.messageType).toEqual({ $nin: UNSEARCHABLE_TYPES });
    for (const type of ["Announcement", "Poll", "PollResult", "Call", "Location", "Contact"]) {
      expect(UNSEARCHABLE_TYPES).toContain(type);
    }
    expect(UNSEARCHABLE_TYPES).not.toContain("Text");
    expect(UNSEARCHABLE_TYPES).not.toContain("Image");
  });

  it("drops messages from blocked senders only when there are some", () => {
    expect(buildMessageSearchFilter(["c1"], "hi")).not.toHaveProperty(["sender.id"]);
    expect(buildMessageSearchFilter(["c1"], "hi", ["bad"])).toHaveProperty(["sender.id"], { $nin: ["bad"] });
  });
});

describe("toMessageHit", () => {
  it("keeps what the screen needs and caps long text", () => {
    const hit = toMessageHit({
      _id: { toString: () => "m1" },
      chatId: "c1",
      content: "x".repeat(1000),
      sender: { id: "u1", name: "Ada", username: "ada", displayPicture: "p", extra: "no" } as never,
      timestamp: "2026-01-01T00:00:00.000Z",
    });
    expect(hit._id).toBe("m1");
    expect(hit.content).toHaveLength(600);
    expect(hit.messageType).toBe("Text");
    expect(hit.sender).toEqual({ id: "u1", name: "Ada", username: "ada", displayPicture: "p" });
  });
});

import { scopeToChat } from "../chatSearch";

describe("scopeToChat", () => {
  it("keeps every chat without a chat id, and only a chat the person is in with one", () => {
    expect(scopeToChat(["a", "b"], undefined)).toEqual(["a", "b"]);
    expect(scopeToChat(["a", "b"], "b")).toEqual(["b"]);
    expect(scopeToChat(["a", "b"], "z")).toEqual([]);
  });
});
