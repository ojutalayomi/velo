/**
 * @jest-environment node
 *
 * Teams against a real, throwaway MongoDB. Needs a `mongod` binary (on PATH or MONGOD_PATH); skipped without one.
 */
import { SignJWT } from "jose";
import { ObjectId, type Db } from "mongodb";
import { NextRequest } from "next/server";

import { POST as switchRoute } from "@/app/api/team/switch/route";
import { DELETE, GET, PATCH, POST } from "@/app/api/team/route";
import { POST as logout } from "@/app/api/logout/route";
import proxy from "@/proxy";

import { canRunMongod, startThrowawayMongod, type ThrowawayMongod } from "../devtools/throwawayMongod";
import { hashSecret } from "../accountTokens";
import { clearSessionCache, isSessionActive, revokeUserSessions } from "../sessions";
import { logTeamAction, type TeamView } from "../team";
import { forgetTeamAccess } from "../teamAccessState";
import { describeTeamAction } from "@/lib/teamRules";

const mockHarness: { db?: Db } = {};
jest.mock("../mongodb", () => {
  const client = { getDb: async () => mockHarness.db, tokens: () => mockHarness.db!.collection("Tokens"), users: () => mockHarness.db!.collection("Users") };
  return { MongoDBClient: class { async init() { return client; } } };
});
const mockClose = jest.fn();
jest.mock("../socket", () => ({ closeUserSockets: async (...a: unknown[]) => mockClose(...a) }));
const mockMail = jest.fn();
jest.mock("../verificationMail", () => ({ sendVerificationMail: async (...a: unknown[]) => mockMail(...a) }));
jest.mock("../emailChange", () => ({ applyDueEmailChanges: async () => {} }));
jest.mock("../signInAlert", () => ({ sendSignInAlert: jest.fn() }));
jest.mock("../redis", () => ({ getRedis: () => null }));
/** The browser's cookies. */
const jar = new Map<string, string>();
jest.mock("next/headers", () => ({
  cookies: async () => ({ get: (name: string) => (jar.has(name) ? { value: jar.get(name) } : undefined) }),
  headers: async () => new Headers(),
}));

const run = canRunMongod() ? describe : describe.skip;
const [org, ada, bola, chi] = [new ObjectId(), new ObjectId(), new ObjectId(), new ObjectId()];
const [ORG, ADA, BOLA] = [org, ada, bola].map(String);

run("teams", () => {
  let mongo: ThrowawayMongod;
  let db: Db;
  const c = (name: string) => db.collection<Record<string, unknown>>(name);

  const signIn = async (userId: string) => {
    const token = await new SignJWT({ _id: userId, jti: new ObjectId().toString() }).setProtectedHeader({ alg: "HS256" }).setExpirationTime("12d").sign(new TextEncoder().encode("secret"));
    await c("Tokens").insertOne({ userId, tokenHash: hashSecret(token) });
    return token;
  };
  const as = (token: string) => {
    jar.clear();
    jar.set("velo_12", token);
  };
  const call = async (handler: (r: NextRequest) => Promise<Response>, body: unknown) => {
    const res = await handler(new NextRequest("https://x.test/api/team", { method: "POST", body: JSON.stringify(body) }));
    return { status: res.status, body: await res.json() };
  };
  const switchTo = async (orgId: string | null) => {
    const res = await switchRoute(new NextRequest("https://x.test/api/team/switch", { method: "POST", body: JSON.stringify({ orgId }) }));
    // What a browser does with the answer.
    for (const cookie of (res as Response & { cookies: { getAll(): { name: string; value: string }[] } }).cookies.getAll()) {
      if (cookie.value) jar.set(cookie.name, cookie.value);
      else jar.delete(cookie.name);
    }
    return res.status;
  };
  const visit = async (path: string, method = "GET") => {
    const cookie = [...jar].map(([name, value]) => `${name}=${value}`).join("; ");
    const res = await proxy(new NextRequest(`https://x.test${path}`, { method, headers: { cookie } }));
    return res.headers.get("location")?.replace("https://x.test", "") ?? res.status;
  };
  /** Ada joins the team and is signed in as herself. */
  const join = async (role = "editor") => {
    as(await signIn(ORG));
    expect((await call(POST, { username: "ada", role })).status).toBe(200);
    as(await signIn(ADA));
    expect((await call(PATCH, { orgId: ORG, accept: true })).status).toBe(200);
  };

  beforeAll(async () => {
    process.env.JWT_SECRET = "secret";
    mongo = await startThrowawayMongod("velo-team-");
    db = mockHarness.db = mongo.client.db("test");
  }, 60_000);
  afterAll(() => mongo?.stop());

  beforeEach(async () => {
    for (const { name } of await db.listCollections().toArray()) await c(name).deleteMany({});
    jar.clear();
    clearSessionCache();
    forgetTeamAccess();
    mockClose.mockReset();
    mockMail.mockReset();
    await c("Users").insertMany([
      { _id: org, name: "OyaGist", username: "oyagist", verified: true, verifiedKind: "organization" },
      { _id: ada, name: "Ada Obi", username: "ada" },
      { _id: bola, name: "Bola", username: "bola" },
      { _id: chi, name: "Chi", username: "chi", verified: true, verifiedKind: "organization" },
    ]);
  });

  it("invites, and the person joins and switches there and back", async () => {
    await join();
    expect(mockMail).toHaveBeenCalledWith(ADA, { kind: "team_invite", organization: "OyaGist", role: "Editor" });
    expect(await c("Notifications").countDocuments()).toBe(0); // answered, so gone
    const own = jar.get("velo_12");
    expect(await switchTo(ORG)).toBe(200);
    expect(jar.get("velo_12")).not.toBe(own);
    expect(jar.get("velo_12_own")).toBe(own);
    const view = (await call(GET as never, {})).body.data as TeamView;
    expect(view.team?.you).toBe("editor");
    expect(view.team?.people.map((p) => [p.username, p.role, p.canManage])).toEqual([["ada", "editor", false]]);
    expect(await switchTo(null)).toBe(200);
    expect(jar.get("velo_12")).toBe(own);
    expect(jar.has("velo_12_own")).toBe(false);
    expect(await c("Tokens").countDocuments({ actorId: ADA })).toBe(0);
  });

  it("is only for verified organizations and real members", async () => {
    as(await signIn(BOLA));
    expect((await call(POST, { username: "ada", role: "editor" })).status).toBe(403);
    expect(await switchTo(ORG)).toBe(403);
    as(await signIn(ORG));
    expect((await call(POST, { username: "chi", role: "editor" })).status).toBe(400);
    expect((await call(POST, { username: "nobody", role: "editor" })).status).toBe(404);
    expect((await call(POST, { username: "ada", role: "owner" })).status).toBe(400);
    await call(POST, { username: "ada", role: "editor" });
    as(await signIn(ADA));
    expect(await switchTo(ORG)).toBe(403); // invited, not yet accepted
  });

  it("holds 10 people, also when invitations arrive together", async () => {
    await c("Users").insertMany(Array.from({ length: 13 }, (_, i) => ({ _id: new ObjectId(), name: `P${i}`, username: `person${i}` })));
    as(await signIn(ORG));
    const results = await Promise.all(Array.from({ length: 13 }, (_, i) => call(POST, { username: `person${i}`, role: "editor" })));
    expect(results.filter((r) => r.status === 200)).toHaveLength(10);
    expect(await c("Team_Members").countDocuments({ orgId: ORG })).toBe(10);
  });

  it("lets a member do what the role allows and nothing of the owner's", async () => {
    await join();
    await switchTo(ORG);
    expect(await visit("/api/posts")).toBe(200);
    expect(await visit("/api/chats")).toBe(200);
    expect(await visit("/api/2fa/setup", "POST")).toBe(403);
    expect(await visit("/api/passkey/register/options", "POST")).toBe(403);
    expect(await visit("/api/account/delete", "POST")).toBe(403);
    expect(await visit("/admin")).toBe("/home");
    expect((await call(POST, { username: "bola", role: "editor" })).status).toBe(403);
    expect((await call(PATCH, { editorsReadChats: true })).status).toBe(403);
    expect((await call(PATCH, { userId: ADA, role: "admin" })).status).toBe(403);
  });

  it("closes chats to editors, not admins, when the switch is off", async () => {
    await join();
    await switchTo(ORG);
    const member = new Map(jar);
    as(await signIn(ORG));
    expect((await call(PATCH, { editorsReadChats: false })).status).toBe(200);
    expect(mockClose).toHaveBeenCalledWith(ORG, { sid: hashSecret(member.get("velo_12")!) });
    const owner = jar.get("velo_12")!;
    member.forEach((value, name) => jar.set(name, value));
    expect(await visit("/api/chats")).toBe(403);
    expect(await visit("/chats")).toBe("/home");
    expect(await visit("/api/posts")).toBe(200);
    as(owner);
    await call(PATCH, { userId: ADA, role: "admin" });
    member.forEach((value, name) => jar.set(name, value));
    expect(await visit("/api/chats")).toBe(200);
  });

  it("notes a role change, and someone made an editor keeps the chats while the switch is on", async () => {
    await join("admin");
    await switchTo(ORG);
    const member = new Map(jar);
    as(await signIn(ORG));
    await call(PATCH, { userId: ADA, role: "editor" });
    await call(PATCH, { userId: ADA, role: "editor" }); // no change, so no second line
    const { team } = (await call(GET as never, {})).body.data as TeamView;
    expect(team?.activity.map((a) => describeTeamAction(a.action, a.count, a.target))).toEqual([
      "made @ada an editor",
      "joined the team",
      "invited @ada",
    ]);
    jar.clear();
    member.forEach((value, name) => jar.set(name, value));
    expect(await visit("/chats")).toBe(200);
    // Changed by another server instance, which can't clear this one's memory.
    await c("Teams").updateOne({ _id: ORG as never }, { $set: { editorsReadChats: false } }, { upsert: true });
    expect(await visit("/chats")).toBe("/home");
    await c("Teams").updateOne({ _id: ORG as never }, { $set: { editorsReadChats: true } });
    expect(await visit("/chats")).toBe(200);
  });

  it("sends a member the organization's notifications only once they ask, for themselves", async () => {
    await join();
    const mine = async () => ((await call(GET as never, {})).body.data as TeamView).memberOf[0].notify;
    expect(await mine()).toBe(false);
    expect((await call(PATCH, { orgId: ORG, notify: true })).status).toBe(200);
    expect(await mine()).toBe(true);
    as(await signIn(BOLA));
    expect((await call(PATCH, { orgId: ORG, notify: true })).status).toBe(404);
  });

  it("lets an admin look after editors but not other admins", async () => {
    await join("admin");
    await c("Team_Members").insertMany([
      { orgId: ORG, userId: BOLA, role: "admin", status: "active", at: new Date() },
      { orgId: ORG, userId: String(new ObjectId()), role: "editor", status: "active", at: new Date() },
    ]);
    await switchTo(ORG);
    expect((await call(DELETE, { userId: BOLA })).status).toBe(403);
    expect((await call(POST, { username: "chi", role: "admin" })).status).toBe(403);
    const editor = await c("Team_Members").findOne({ role: "editor" });
    expect((await call(DELETE, { userId: editor!.userId })).status).toBe(200);
  });

  it("ends access at once when a member is removed, and takes them back to their own account", async () => {
    await join();
    const own = jar.get("velo_12");
    await switchTo(ORG);
    const member = new Map(jar);
    as(await signIn(ORG));
    await call(DELETE, { userId: ADA });
    expect(mockClose).toHaveBeenCalledWith(ORG, { sid: hashSecret(member.get("velo_12")!) });
    jar.clear();
    member.forEach((value, name) => jar.set(name, value));
    expect(await visit("/api/posts")).toBe(401);
    expect(await visit("/home")).toBe("/accounts/switch");
    expect(await switchTo(null)).toBe(200);
    expect(jar.get("velo_12")).toBe(own);
    expect(await visit("/home")).toBe(200);
  });

  it("stops while the organization isn't verified", async () => {
    await join();
    await switchTo(ORG);
    await c("Users").updateOne({ _id: org }, { $set: { verified: false } });
    forgetTeamAccess();
    expect(await visit("/api/posts")).toBe(401);
  });

  it("ends with the member's own sign-in, and with the organization's", async () => {
    await join();
    await switchTo(ORG);
    const token = jar.get("velo_12")!;
    expect(await isSessionActive(token, ORG)).toBe(true);
    await revokeUserSessions(ADA); // e.g. Ada's password was reset
    expect(await isSessionActive(token, ORG)).toBe(false);
    expect(await switchTo(null)).toBe(401);
    expect(jar.size).toBe(0);

    as(await signIn(ADA));
    await switchTo(ORG);
    await revokeUserSessions(ORG);
    expect(await isSessionActive(jar.get("velo_12")!, ORG)).toBe(false);
  });

  it("signs the person out completely from an organization", async () => {
    await join();
    await switchTo(ORG);
    await c("Tokens").deleteMany({ userId: ORG, actorId: { $exists: false } });
    expect((await logout(new NextRequest("https://x.test/api/logout", { method: "POST" }))).status).toBe(200);
    expect(await c("Tokens").countDocuments()).toBe(0);
  });

  it("refuses a member when the membership can't be read", async () => {
    await join();
    await switchTo(ORG);
    forgetTeamAccess();
    const real = mockHarness.db;
    jest.spyOn(console, "error").mockImplementation(() => {});
    mockHarness.db = { collection: () => { throw new Error("down"); } } as never;
    expect(await visit("/api/posts")).toBe(503);
    mockHarness.db = real;
    jest.restoreAllMocks();
  });

  it("notes who did what, with messages counted by day and nothing for the owner", async () => {
    await join();
    await logTeamAction(ORG, ADA, "post", "p1");
    for (let i = 0; i < 3; i++) await logTeamAction(ORG, ADA, "message");
    await logTeamAction(ORG, null, "post", "p2");
    as(await signIn(ORG));
    const { team } = (await call(GET as never, {})).body.data as TeamView;
    expect(team?.activity.map((a) => [a.who?.username ?? "owner", a.action, a.count, a.postId ?? a.target])).toEqual([
      ["ada", "message", 3, undefined],
      ["ada", "post", 1, "p1"],
      ["ada", "joined", 1, undefined],
      ["owner", "invited", 1, "ada"],
    ]);
  });
});
