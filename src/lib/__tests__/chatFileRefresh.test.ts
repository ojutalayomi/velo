/** @jest-environment node */
import { ObjectId } from "mongodb";

import { MAX_REFRESH_MESSAGES, parseRefreshRequest, refreshChatFileLinks } from "@/lib/chatFileRefresh";

const id = () => new ObjectId().toHexString();

describe("parseRefreshRequest", () => {
  it("accepts a list of valid ids, once each", () => {
    const a = id();
    expect(parseRefreshRequest({ messageIds: [a, a, "nope", 5] })).toEqual([a]);
  });
  it("refuses anything else", () => {
    expect(parseRefreshRequest(null)).toBeNull();
    expect(parseRefreshRequest({ messageIds: [] })).toBeNull();
    expect(parseRefreshRequest({ messageIds: ["bad"] })).toBeNull();
    expect(parseRefreshRequest({ messageIds: Array.from({ length: MAX_REFRESH_MESSAGES + 1 }, id) })).toBeNull();
  });
});

function fakeDb(data: { messages: Record<string, unknown>[]; members: Record<string, unknown>[]; files: Record<string, unknown>[] }) {
  const coll = (rows: Record<string, unknown>[]) => ({ find: () => ({ toArray: async () => rows }) });
  return { chatMessages: () => coll(data.messages), chatParticipants: () => coll(data.members), files: () => coll(data.files) };
}
const sign = async (files: { key: string; url?: string }[]) => files.map((f) => ({ ...f, url: `signed:${f.key}` }));

describe("refreshChatFileLinks", () => {
  const m1 = new ObjectId(), m2 = new ObjectId(), m3 = new ObjectId(), m4 = new ObjectId();
  const messages = [
    { _id: m1, chatId: "chatA", attachments: ["k1", "k2"] },
    { _id: m2, chatId: "chatB", attachments: ["k3"] }, // not a member
    { _id: m3, chatId: "chatA", attachments: ["k4"], viewOnce: true }, // never given out
    { _id: m4, chatId: "chatA", attachments: [] },
  ];
  const files = ["k1", "k2", "k3", "k4"].map((key) => ({ key, url: `https://files-for-chat.s3.amazonaws.com/${key}` }));

  it("signs the files of messages in chats the person belongs to, and nothing else", async () => {
    const db = fakeDb({ messages, members: [{ chatId: "chatA" }], files });
    const out = await refreshChatFileLinks(db as never, "me", [m1, m2, m3, m4].map(String), sign as never);
    expect(out).toEqual({ [String(m1)]: [{ key: "k1", url: "signed:k1" }, { key: "k2", url: "signed:k2" }] });
  });

  it("answers nothing for a stranger or an unknown message", async () => {
    expect(await refreshChatFileLinks(fakeDb({ messages, members: [], files }) as never, "x", [String(m1)], sign as never)).toEqual({});
    expect(await refreshChatFileLinks(fakeDb({ messages: [], members: [], files }) as never, "x", [id()], sign as never)).toEqual({});
  });

  it("skips files that have no stored row (deleted)", async () => {
    const db = fakeDb({ messages, members: [{ chatId: "chatA" }], files: [files[0]] });
    const out = await refreshChatFileLinks(db as never, "me", [String(m1)], sign as never);
    expect(out[String(m1)]).toEqual([{ key: "k1", url: "signed:k1" }]);
  });
});
