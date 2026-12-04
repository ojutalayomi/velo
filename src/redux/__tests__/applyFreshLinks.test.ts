import chatReducer, { applyFreshLinks, setMessages } from "@/redux/chatSlice";
import type { MessageAttributes } from "@/lib/types/type";

const message = (id: string, urls: string[]) =>
  ({
    _id: id,
    chatId: "c1",
    timestamp: "2026-01-01T00:00:00.000Z",
    attachments: urls.map((url, i) => ({ key: `k${i}`, name: `n${i}`, type: "image/png", url })),
  }) as unknown as MessageAttributes;

it("replaces only the urls of the named messages, matched by key", () => {
  let state = chatReducer(undefined, setMessages([message("m1", ["old0", "old1"]), message("m2", ["keep"])]));
  state = chatReducer(state, applyFreshLinks({ m1: [{ key: "k1", url: "new1" }] }));
  const [m1, m2] = state.messages;
  expect(m1.attachments?.map((a) => a.url)).toEqual(["old0", "new1"]);
  expect(m1.attachments?.[1].name).toBe("n1");
  expect(m2.attachments?.[0].url).toBe("keep");
});

it("ignores messages it does not hold", () => {
  const state = chatReducer(undefined, setMessages([message("m1", ["a"])]));
  expect(chatReducer(state, applyFreshLinks({ nope: [{ key: "k0", url: "x" }] })).messages[0].attachments?.[0].url).toBe("a");
});
