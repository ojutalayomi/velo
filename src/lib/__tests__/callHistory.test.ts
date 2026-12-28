/** @jest-environment node */
import { ObjectId } from "mongodb";

import { callCursor, callDirection, callHistoryFilter, historyFromMessage, parseCallCursor } from "@/lib/callHistory";
import { callHistoryLabel, callTime, type CallHistoryItem } from "@/lib/callHistoryView";

const content = (over = {}) =>
  JSON.stringify({ callType: "audio", outcome: "completed", durationSec: 65, participants: 2, callerId: "a", ...over });
const message = (over = {}) => ({
  _id: new ObjectId(),
  chatId: "c",
  chatType: "DM",
  content: content(),
  timestamp: "2026-01-02T10:00:00.000Z",
  receiverId: "b",
  ...over,
});

describe("callDirection", () => {
  const doc = { callerId: "a", outcome: "completed" as const, joined: ["a", "b"] };
  it("reads a call from the viewer's side", () => {
    expect(callDirection(doc, "a")).toBe("outgoing");
    expect(callDirection(doc, "b")).toBe("incoming");
    expect(callDirection(doc, "c")).toBe("missed"); // others talked, this person never joined
    expect(callDirection({ ...doc, joined: undefined }, "c")).toBe("incoming"); // old card: unknown
    expect(callDirection({ ...doc, outcome: "missed" }, "b")).toBe("missed");
    expect(callDirection({ ...doc, outcome: "declined" }, "b")).toBe("declined");
    expect(callDirection({ ...doc, declined: ["c"] }, "c")).toBe("declined"); // others went on talking
  });
});

describe("historyFromMessage", () => {
  it("copies a DM call with who was in it", () => {
    expect(historyFromMessage(message(), [])).toMatchObject({ people: ["a", "b"], joined: ["a", "b"], durationSec: 65 });
    const missed = historyFromMessage(message({ content: content({ outcome: "missed" }) }), []);
    expect(missed?.joined).toEqual(["a"]);
  });
  it("gives a group call to its members without guessing who joined", () => {
    const row = historyFromMessage(message({ chatType: "Group", receiverId: "c" }), ["a", "b", "d"]);
    expect(row?.people).toEqual(["a", "b", "d"]);
    expect(row).not.toHaveProperty("joined");
  });
  it("skips what it can't read", () => {
    expect(historyFromMessage(message({ content: "deleted" }), [])).toBeNull();
    expect(historyFromMessage(message({ timestamp: "x" }), [])).toBeNull();
    expect(historyFromMessage(message({ receiverId: "" }), ["a"])).toBeNull();
  });
});

it("round-trips the cursor and refuses anything else", () => {
  const doc = { _id: new ObjectId(), endedAt: new Date(1_700_000_000_000) };
  expect(parseCallCursor(callCursor(doc))).toEqual(doc);
  expect(parseCallCursor("x")).toBeNull();
  expect(parseCallCursor(null)).toBeNull();
  expect(callHistoryFilter("a")).toEqual({ people: "a" });
});

it("labels a row", () => {
  const item: CallHistoryItem = {
    id: "1", chatId: "c", chatType: "Group", callType: "video", direction: "outgoing", outcome: "completed",
    durationSec: 65, participants: 3, endedAt: "", peer: { name: "G", avatar: "" }, available: true,
  };
  expect(callHistoryLabel(item)).toBe("Outgoing · 1m 5s · 3 people");
  expect(callHistoryLabel({ ...item, outcome: "missed" })).toBe("No answer");
  expect(callHistoryLabel({ ...item, direction: "missed" })).toBe("Missed");
  const now = new Date(2026, 0, 5, 12);
  expect(callTime(new Date(2026, 0, 5, 9, 5).toISOString(), now)).toBe("9:05 AM");
  expect(callTime(new Date(2026, 0, 4, 9, 5).toISOString(), now)).toBe("Yesterday, 9:05 AM");
});
