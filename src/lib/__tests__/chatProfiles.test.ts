import { withProfile, toChatProfile } from "@/lib/chatProfiles";
import { Chat } from "@/lib/class/Chat";
import type { ConvoType } from "@/lib/types/type";

const old = { name: "Ada", username: "ada", displayPicture: "old.png", verified: true };
const now = { userId: "ada", name: "Ada Obi", username: "adaobi", displayPicture: "new.png", verified: false };
const chat = (over: Partial<ConvoType>) =>
  ({
    id: "c", type: "DM", name: "Ada", displayPicture: "old.png", verified: true,
    participants: ["me", "ada"], profiles: { ada: old }, unread: 3, ...over,
  }) as ConvoType;

it("renames a DM and changes its picture and badge", () => {
  expect(withProfile(chat({}), now, "me")).toMatchObject({
    name: "Ada Obi", displayPicture: "new.png", verified: false, unread: 3,
    profiles: { ada: { name: "Ada Obi", username: "adaobi", displayPicture: "new.png", verified: false } },
  });
});

it("changes only the member in a group, not the group", () => {
  const next = withProfile(chat({ type: "Group", name: "Trip", displayPicture: "trip.png" }), now, "me");
  expect(next).toMatchObject({ name: "Trip", displayPicture: "trip.png", verified: true });
  expect(next.profiles?.ada.name).toBe("Ada Obi");
});

it("does not rename a DM after yourself, but does your own chat", () => {
  expect(withProfile(chat({}), { ...now, userId: "me" }, "me").name).toBe("Ada");
  expect(withProfile(chat({ type: "Personal", participants: ["me"] }), { ...now, userId: "me" }, "me").name).toBe("Ada Obi");
});

it("leaves other chats, and chats that already show it, untouched", () => {
  const other = chat({ participants: ["me", "bola"], profiles: {} });
  expect(withProfile(other, now, "me")).toBe(other);
  const updated = withProfile(chat({}), now, "me");
  expect(withProfile(updated, now, "me")).toBe(updated);
});

it("removes a picture, and works for a chat without profiles", () => {
  expect(withProfile(chat({ profiles: undefined }), { ...now, displayPicture: "" }, "me").displayPicture).toBe("");
});

it("reads an account row, or nothing", () => {
  expect(toChatProfile({ _id: "ada", name: "Ada", username: "ada", email: "x" })).toEqual({
    userId: "ada", name: "Ada", username: "ada", displayPicture: "", verified: false,
  });
  expect(toChatProfile(undefined)).toBeNull();
});

it("shows the same after a reload: your own chat's current name, a verified person's badge", () => {
  const load = (chatType: string, people: object[], name: object) =>
    new Chat({ _id: "c", chatType, name, participants: people, timestamp: "", lastUpdated: "2026-01-01" } as never, []).getConvo("me");
  expect(load("Personal", [{ userId: "me", name: "New me" }], { me: "Old me" }).name).toBe("New me");
  const dm = (verified: boolean) =>
    load("DM", [{ userId: "me", name: "Me", verified: !verified }, { userId: "ada", name: "Ada", verified }], { ada: "Ada" });
  expect(dm(true).verified).toBe(true);
  expect(dm(false).verified).toBe(false);
});
