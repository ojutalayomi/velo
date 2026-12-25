import { streamingMessage } from "../aiStreamMessage";

const base = {
  messageId: "m1",
  chatId: "c1",
  receiverId: "u1",
  chatType: "DM" as const,
  sender: { id: "bot", name: "Bot", displayPicture: "", username: "bot", verified: true },
  timestamp: "2026-12-25T10:00:00.000Z",
};

describe("streamingMessage", () => {
  it("builds the half-written reply under the id it will be saved with", () => {
    const m = streamingMessage({ ...base, text: "Hel" });
    expect(m?._id).toBe("m1");
    expect(m?.content).toBe("Hel");
    expect(m?.sender.id).toBe("bot");
    expect(m?.messageType).toBe("Markdown");
  });

  it("returns nothing when the event is missing what a message needs", () => {
    expect(streamingMessage({ messageId: "m1", text: "x" })).toBeNull();
    expect(streamingMessage({ ...base, sender: undefined })).toBeNull();
  });
});
