/**
 * @jest-environment node
 *
 * Who of a team gets an organization's pushes, against a real, throwaway MongoDB. Skipped without a `mongod` binary.
 */
import { ObjectId, type Db } from "mongodb";

import { canRunMongod, startThrowawayMongod, type ThrowawayMongod } from "../devtools/throwawayMongod";
import { isAboutChats, sendPushToTeams } from "../teamPush";

const mockHarness: { db?: Db } = {};
jest.mock("../mongodb", () => ({ MongoDBClient: class { async init() { return { getDb: async () => mockHarness.db }; } } }));
const mockSend = jest.fn();
jest.mock("../push", () => ({ sendPushToUserIds: async (...a: unknown[]) => mockSend(...a) }));

const org = new ObjectId();
const ORG = String(org);
const message = { title: "Bola", body: "Hi there", url: "/chats/c1", tag: "chat:c1" };
const post = { title: "Bola", body: "@oyagist", url: "/notifications", tag: "mention:p1" };
const ring = { title: "Incoming audio call", body: "Bola is calling you", url: "/chats", tag: "call:1" };

it("counts anything unclear as about chats", () => {
  expect([message, ring, { url: undefined, tag: "call:1" }, { url: "/chats?x" }, {}].map(isAboutChats)).toEqual([true, true, true, true, true]);
  expect([post, { url: "/chatsworth" }].map(isAboutChats)).toEqual([false, false]);
});

(canRunMongod() ? describe : describe.skip)("team pushes", () => {
  let mongo: ThrowawayMongod;
  let db: Db;
  const c = (name: string) => db.collection<Record<string, unknown>>(name);
  const told = async (payload: object, actorId?: string, now?: Date) => {
    mockSend.mockClear();
    await sendPushToTeams([ORG, "x"], payload as never, actorId, now);
    return mockSend.mock.calls.flatMap(([ids]) => ids as string[]).sort();
  };

  beforeAll(async () => {
    mongo = await startThrowawayMongod("velo-team-push-");
    db = mockHarness.db = mongo.client.db("test");
  }, 60_000);
  afterAll(() => mongo?.stop());
  beforeEach(async () => {
    for (const { name } of await db.listCollections().toArray()) await c(name).deleteMany({});
    await c("Users").insertOne({ _id: org, name: "OyaGist", username: "oyagist", verified: true, verifiedKind: "organization" });
    await c("Team_Members").insertMany([
      { orgId: ORG, userId: "admin", role: "admin", status: "active", notify: true },
      { orgId: ORG, userId: "editor", role: "editor", status: "active", notify: true },
      { orgId: ORG, userId: "quiet", role: "admin", status: "active" },
      { orgId: ORG, userId: "invited", role: "admin", status: "invited", notify: true },
      { orgId: "other", userId: "stranger", role: "admin", status: "active", notify: true },
    ]);
  });

  it("goes to the members who asked, names the organization and opens its account", async () => {
    expect(await told(message)).toEqual(["admin", "editor"]);
    expect(mockSend.mock.calls[0][1]).toEqual({
      title: "OyaGist: Bola",
      body: "Hi there",
      tag: `org:${ORG}:chat:c1`,
      url: `/accounts/switch?to=${ORG}&next=%2Fchats%2Fc1`,
      data: { orgPath: "/chats/c1" },
    });
  });

  it("keeps messages and calls from editors without chats, and nothing else", async () => {
    await c("Teams").insertOne({ _id: ORG as never, editorsReadChats: false });
    expect(await told(message)).toEqual(["admin"]);
    expect(await told(ring)).toEqual(["admin"]);
    expect(await told(post)).toEqual(["admin", "editor"]);
  });

  it("leaves out whoever caused it, and join requests", async () => {
    expect(await told(ring, "admin")).toEqual(["editor"]);
    expect(await told({ ...ring, tag: "call-ask:1" })).toEqual([]);
  });

  it("stops when the badge or the membership goes", async () => {
    await c("Team_Members").deleteOne({ userId: "editor" });
    expect(await told(message)).toEqual(["admin"]);
    await c("Users").updateOne({ _id: org }, { $set: { verified: false } });
    expect(await told(message)).toEqual([]);
  });

  it("follows the member's own quiet hours, except for calls, and hidden previews", async () => {
    await c("User_Settings").insertMany([
      { userId: "admin", notifications: { dnd: { enabled: true, start: "22:00", end: "08:00", timezone: "UTC" } } },
      { userId: "editor", notifications: { hideMessagePreview: true } },
    ]);
    const night = new Date("2027-01-01T23:00:00Z");
    expect(await told(message, undefined, night)).toEqual(["editor"]);
    expect(mockSend.mock.calls[0][1].body).toBe("New message");
    expect(await told(ring, undefined, night)).toEqual(["admin", "editor"]);
    expect(mockSend.mock.calls[0][1].body).toBe("Bola is calling you");
  });

  it("closes the same notification when a call was handled", async () => {
    await told({ title: "", body: "", action: "close", tag: "call:1" });
    expect(mockSend.mock.calls[0][1]).toEqual({ title: "", body: "", action: "close", tag: `org:${ORG}:call:1` });
  });
});
