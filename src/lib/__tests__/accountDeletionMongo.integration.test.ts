/**
 * @jest-environment node
 *
 * Deleting an account against a real, throwaway MongoDB. Needs a `mongod` binary (on PATH or
 * MONGOD_PATH); skipped without one.
 */
import { ObjectId, type Db } from "mongodb";

import { canRunMongod, startThrowawayMongod, type ThrowawayMongod } from "../devtools/throwawayMongod";
import {
  createDeletionCode,
  keepAccount,
  keepAccountByLink,
  pendingDeletion,
  requestDeletion,
  spendDeletionCode,
  sweepAccountDeletions,
} from "../accountDeletion";
import { DELETION_CODE_TTL_MS, DELETION_HOLD_MS, deletionProof } from "../accountDeletionRules";
import { mergeSender } from "../senderProfile";

const mockHarness: { db?: Db } = {};
jest.mock("../mongodb", () => {
  const names = {
    users: "Users", tokens: "Tokens", chats: "Chats", chatParticipants: "Chat_Participants", chatMessages: "Chat_Messages",
    chatReactions: "Chat_Reactions", readReceipts: "Chat_Read_Receipts", chatInvites: "Chat_Invites", chatSettings: "Chat_Settings", files: "Files",
  };
  const client = { getDb: async () => mockHarness.db };
  for (const [method, name] of Object.entries(names)) Object.assign(client, { [method]: () => mockHarness.db!.collection(name) });
  return { MongoDBClient: class { async init() { return client; } } };
});
jest.mock("../socket", () => ({ closeUserSockets: jest.fn() }));
const mockFiles = jest.fn();
jest.mock("../chatFiles", () => ({
  deleteBucketObjects: async (bucket: string, keys: string[]) => mockFiles(bucket, keys),
  deleteChatObjects: async (keys: string[]) => mockFiles("chat", keys),
}));
const mockMail = jest.fn();
jest.mock("../accountDeletionMail", () => ({ accountDeletedMail: async (to: string) => mockMail(to) }));

const run = canRunMongod() ? describe : describe.skip;
const later = (ms: number) => new Date(Date.now() + ms);

run("deleting an account", () => {
  let mongo: ThrowawayMongod;
  let db: Db;
  const me = new ObjectId();
  const ada = new ObjectId();
  const bola = new ObjectId();
  const [ME, ADA, BOLA] = [me, ada, bola].map(String);
  const c = (name: string) => db.collection<Record<string, unknown>>(name);
  const upload = (owner: string, name: string) => `https://post-s.s3.amazonaws.com/2026/12/31/${owner}/${name}`;

  beforeAll(async () => {
    mongo = await startThrowawayMongod("velo-delete-");
    db = mockHarness.db = mongo.client.db("test");
  }, 60_000);
  afterAll(() => mongo?.stop());

  const dm = new ObjectId();
  const group = new ObjectId();
  const alone = new ObjectId();
  const self = new ObjectId();

  beforeEach(async () => {
    await db.dropDatabase();
    mockFiles.mockReset();
    mockMail.mockReset();
    await c("Users").insertMany([
      { _id: me, name: "Me", username: "me", email: "me@x.test", followers: 1, following: 1, displayPicture: `https://profile-display-images.s3.amazonaws.com/2026/12/31/${ME}/me.png` },
      { _id: ada, name: "Ada", username: "ada", email: "ada@x.test", followers: 5, following: 3 },
      { _id: bola, name: "Bola", username: "bola", email: "bola@x.test", followers: 0, following: 0 },
    ]);
    await c("Posts").insertMany([
      { PostID: "mine", UserId: ME, Image: [upload(ME, "a.png"), upload(ADA, "not-mine.png"), upload(ME, "shared.png")], NoOfLikes: 1 },
      { PostID: "scheduled", UserId: ME, scheduledFor: later(1e6), Image: [] },
      { PostID: "adas", UserId: ADA, Image: [upload(ME, "shared.png")], NoOfLikes: 4, NoOfComment: 5, NoOfShares: 3, NoOfBookmarks: 1 },
    ]);
    await c("Posts_Comments").insertMany([
      { PostID: "c1", UserId: ME, ParentId: "adas" },
      { PostID: "c2", UserId: ME, ParentId: "adas" },
      { PostID: "c3", UserId: ADA, ParentId: "mine" },
      { PostID: "c4", UserId: BOLA, ParentId: "adas" },
    ]);
    await c("Posts_Shares").insertMany([
      { PostID: "s1", UserId: ME, OriginalPostId: "adas", Type: "repost" },
      { PostID: "s2", UserId: ADA, OriginalPostId: "mine", Type: "repost" },
    ]);
    await c("Posts_Likes").insertMany([{ postId: "adas", userId: ME }, { postId: "mine", userId: ADA }, { postId: "adas", userId: BOLA }]);
    await c("Posts_Bookmarks").insertMany([{ postId: "adas", userId: ME }]);
    await c("Followers").insertMany([{ followerId: ME, followedId: ADA }, { followerId: ADA, followedId: ME }]);
    await c("Statuses").insertOne({ userId: ME, mediaUrl: "https://post-s.s3.amazonaws.com/status-forward/x-pic.png" });
    await c("Chats").insertMany([
      { _id: dm, chatType: "DM", name: { [ME]: "Me", [ADA]: "Ada" }, adminIds: [ME, ADA] },
      { _id: group, chatType: "Group", name: { group: "Friends" }, adminIds: [ME] },
      { _id: alone, chatType: "Group", name: { group: "Just me" }, adminIds: [ME] },
      { _id: self, chatType: "Personal", name: { [ME]: "Me" }, adminIds: [ME] },
    ]);
    const member = (chatId: ObjectId, userId: string) => ({ chatId: String(chatId), userId, displayPicture: "p" });
    await c("Chat_Participants").insertMany([
      member(dm, ME), member(dm, ADA), member(group, ME), member(group, BOLA), member(group, ADA), member(alone, ME), member(self, ME),
    ]);
    await c("Chat_Messages").insertMany([
      { chatId: String(dm), sender: { id: ME, name: "Me", username: "me" }, content: "hello" },
      { chatId: String(self), sender: { id: ME }, content: "note", attachments: ["note.png"] },
    ]);
    await c("Notifications").insertMany([{ userId: ADA, actorId: ME }, { userId: ME, actorId: ADA }, { userId: ADA, actorId: BOLA }]);
    await c("Tokens").insertOne({ userId: ME, tokenHash: "h" });
    await c("User_Settings").insertMany([{ userId: ME }, { userId: ADA }]);
    await c("Two_Factor").insertOne({ _id: ME as never, enabled: true });
    await c("Verification_Payments").insertOne({ userId: ME, reference: "r" });
    await c("Reports").insertOne({ reporterId: ADA, targetUserId: ME });
    await c("Team_Members").insertMany([{ orgId: ME, userId: ADA }, { orgId: BOLA, userId: ME }, { orgId: BOLA, userId: ADA }]);
    await c("Team_Activity").insertMany([{ orgId: ME, actorId: ADA }, { orgId: BOLA, actorId: ME }, { orgId: BOLA, actorId: ADA, ref: ME }, { orgId: BOLA, actorId: ADA }]);
    await c("Teams").insertMany([{ _id: ME as never }, { _id: BOLA as never }]);
  });

  it("changes nothing during the 14 days, and can be called off from settings or the email", async () => {
    const first = await requestDeletion(ME);
    expect(await requestDeletion(ME)).toBeNull(); // asking twice does not move the date
    expect(await pendingDeletion(ME)).toEqual(first!.deleteAt);
    expect(await sweepAccountDeletions(later(DELETION_HOLD_MS - 60_000))).toEqual({ deleted: 0, failed: 0 });
    expect(await c("Users").countDocuments({ _id: me, suspended: { $exists: false } })).toBe(1);

    expect(await keepAccountByLink("x".repeat(43))).toBe(false);
    expect(await keepAccountByLink(first!.keepSecret)).toBe(true);
    await requestDeletion(ME);
    expect(await keepAccount(ME)).toBe(true);
    expect(await sweepAccountDeletions(later(DELETION_HOLD_MS * 2))).toEqual({ deleted: 0, failed: 0 });
  });

  it("removes the person, and leaves everyone else's things as they were", async () => {
    await requestDeletion(ME);
    expect(await sweepAccountDeletions(later(DELETION_HOLD_MS + 1))).toEqual({ deleted: 1, failed: 0 });

    expect(await c("Users").countDocuments({ _id: me })).toBe(0);
    for (const [name, filter] of [
      ["Posts", { UserId: ME }], ["Posts_Comments", { $or: [{ UserId: ME }, { ParentId: "mine" }] }],
      ["Posts_Shares", { $or: [{ UserId: ME }, { OriginalPostId: "mine" }] }], ["Posts_Likes", { $or: [{ userId: ME }, { postId: "mine" }] }],
      ["Posts_Bookmarks", {}], ["Followers", {}], ["Statuses", {}], ["Tokens", {}], ["Two_Factor", {}], ["User_Settings", { userId: ME }],
      ["Notifications", { $or: [{ userId: ME }, { actorId: ME }] }], ["Account_Deletions", {}],
    ] as const) {
      expect([name, await c(name).countDocuments(filter as object)]).toEqual([name, 0]);
    }

    expect(await c("Posts").findOne({ PostID: "adas" })).toMatchObject({ NoOfLikes: 3, NoOfComment: 3, NoOfShares: 2, NoOfBookmarks: 0 });
    expect(await c("Posts_Comments").countDocuments({ PostID: "c4" })).toBe(1);
    expect(await c("Users").findOne({ _id: ada })).toMatchObject({ followers: 4, following: 2 });
    expect(await c("Notifications").countDocuments()).toBe(1);
    // Other people's team stays, without any trace of this person.
    expect(await c("Team_Members").find({}, { projection: { _id: 0 } }).toArray()).toEqual([{ orgId: BOLA, userId: ADA }]);
    expect(await c("Team_Activity").find({}, { projection: { _id: 0 } }).toArray()).toEqual([{ orgId: BOLA, actorId: ADA }]);
    expect(await c("Teams").countDocuments()).toBe(1);
    expect(await c("Verification_Payments").countDocuments()).toBe(1);
    expect(await c("Reports").countDocuments()).toBe(1);

    // Only their own files, and not one that Ada's post still shows.
    const removed = mockFiles.mock.calls.flatMap(([bucket, keys]) => (keys as string[]).map((key) => `${bucket}:${key}`)).sort();
    expect(removed).toEqual(["chat:note.png", `post-s:2026/12/31/${ME}/a.png`, "post-s:status-forward/x-pic.png", `profile-display-images:2026/12/31/${ME}/me.png`]);
    expect(mockMail).toHaveBeenCalledWith("me@x.test");
  });

  it("keeps the chat for the other person, and hands a group on", async () => {
    await requestDeletion(ME);
    await sweepAccountDeletions(later(DELETION_HOLD_MS + 1));
    expect(await c("Chats").findOne({ _id: dm })).toMatchObject({ name: { [ME]: "Deleted user", [ADA]: "Ada" } });
    expect(await c("Chat_Participants").countDocuments({ chatId: String(dm) })).toBe(2);
    const message = await c("Chat_Messages").findOne({ chatId: String(dm) });
    expect(message?.sender).toEqual({ id: ME });
    expect(mergeSender(message!.sender as { id: string }).name).toBe("Deleted user");
    expect(await c("Chats").findOne({ _id: group })).toMatchObject({ adminIds: [BOLA] });
    expect(await c("Chats").countDocuments({ _id: { $in: [alone, self] } })).toBe(0);

    // When Ada goes too, nobody is left to read it.
    await requestDeletion(ADA);
    await sweepAccountDeletions(later(DELETION_HOLD_MS + 1));
    expect(await c("Chats").countDocuments({ _id: dm })).toBe(0);
    expect(await c("Chat_Messages").countDocuments()).toBe(0);
  });

  it("finishes later when something fails half way, without counting twice", async () => {
    await requestDeletion(ME);
    mockFiles.mockImplementation((bucket: string) => {
      if (bucket === "profile-display-images") throw new Error("storage is down");
    });
    const quiet = jest.spyOn(console, "error").mockImplementation(() => undefined);
    const start = DELETION_HOLD_MS + 1;
    expect(await sweepAccountDeletions(later(start))).toEqual({ deleted: 0, failed: 1 });
    quiet.mockRestore();
    expect(await c("Users").findOne({ _id: me })).toMatchObject({ suspended: true }); // locked, not half usable
    expect(await keepAccount(ME)).toBe(false);
    expect(await sweepAccountDeletions(later(start + 60_000))).toEqual({ deleted: 0, failed: 0 }); // not yet retried
    mockFiles.mockReset();
    expect(await sweepAccountDeletions(later(start + 31 * 60_000))).toEqual({ deleted: 1, failed: 0 });
    expect(await c("Posts").findOne({ PostID: "adas" })).toMatchObject({ NoOfLikes: 3, NoOfComment: 3 });
  });

  it("leaves someone alone who became an admin", async () => {
    await requestDeletion(ME);
    await c("Users").updateOne({ _id: me }, { $set: { role: "admin" } });
    expect(await sweepAccountDeletions(later(DELETION_HOLD_MS + 1))).toEqual({ deleted: 0, failed: 0 });
    expect(await c("Users").countDocuments({ _id: me })).toBe(1);
    expect(await pendingDeletion(ME)).toBeNull();
  });

  it("takes an emailed code once, from its own account, for 10 minutes", async () => {
    const code = await createDeletionCode(ME);
    expect(await spendDeletionCode(ADA, code)).toBe(false);
    expect(await spendDeletionCode(ME, code, Date.now() + DELETION_CODE_TTL_MS + 1)).toBe(false);
    expect(await spendDeletionCode(ME, { $ne: "" })).toBe(false);
    expect(await spendDeletionCode(ME, code)).toBe(true);
    expect(await spendDeletionCode(ME, code)).toBe(false);
    expect(deletionProof({ password: "hash" })).toBe("password");
    expect(deletionProof({ password: "hash", providers: { google: {} } })).toBe("code");
    expect(deletionProof({ password: "" })).toBe("code");
  });
});
