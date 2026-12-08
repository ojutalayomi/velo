/** @jest-environment node */
import type { NextApiRequest, NextApiResponse } from "next";

import { logAdminAction, requireAdmin } from "@/lib/admin";
import { HIDDEN_TREND_LIMIT } from "@/lib/hiddenTrends";
import { getTrendsSnapshot } from "@/lib/trendsServer";
import handle from "@/pages/api/admin/trends";

const findOne = jest.fn();
const find = jest.fn();
const countDocuments = jest.fn();
const updateOne = jest.fn();
const deleteOne = jest.fn();

jest.mock("@/lib/admin", () => ({ requireAdmin: jest.fn(), logAdminAction: jest.fn() }));
jest.mock("@/lib/trendsServer", () => ({ getTrendsSnapshot: jest.fn() }));
jest.mock("@/lib/mongodb", () => ({
  MongoDBClient: class {
    async init() {
      return {
        hiddenTrends: () => ({ findOne, find, countDocuments, updateOne, deleteOne }),
      };
    }
  },
}));

const snapshot = {
  generatedAt: "2026-11-02T12:00:00.000Z",
  windowHours: 24,
  inference: { enabled: true, baselineDays: 7, baselinePosts: 700 },
  data: [
    { tag: "velo", kind: "hashtag", postCount: 9, authorCount: 7 },
    { tag: "Fuel price", kind: "topic", postCount: 12, authorCount: 8 },
    { tag: "oops", kind: "hashtag", postCount: 4, authorCount: 3 },
  ],
};
const hiddenRows = [
  { _id: "oops", term: "oops", reason: "abusive", hiddenBy: "admin1", hiddenAt: "2026-11-02T11:00:00.000Z" },
];

function respond() {
  const res = { status: jest.fn(), json: jest.fn(), setHeader: jest.fn() };
  res.status.mockReturnValue(res);
  res.json.mockReturnValue(res);
  return res;
}
async function call(method: string, body?: unknown) {
  const res = respond();
  await handle({ method, body } as unknown as NextApiRequest, res as unknown as NextApiResponse);
  return res;
}
const sent = (res: ReturnType<typeof respond>) => res.json.mock.calls[0][0];

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(requireAdmin).mockResolvedValue({ _id: "admin1", username: "root" });
  jest.mocked(getTrendsSnapshot).mockResolvedValue(snapshot as never);
  find.mockReturnValue({ sort: () => ({ limit: () => ({ toArray: async () => hiddenRows }) }) });
  findOne.mockResolvedValue(null);
  countDocuments.mockResolvedValue(1);
  updateOne.mockResolvedValue({ upsertedCount: 1 });
  deleteOne.mockResolvedValue({ deletedCount: 1 });
  jest.spyOn(console, "error").mockImplementation(() => {});
});

describe("admin trends: who may use it", () => {
  it("does nothing for someone who is not a signed-in admin with a recent passkey check", async () => {
    jest.mocked(requireAdmin).mockResolvedValue(null);
    for (const method of ["GET", "POST", "DELETE"]) {
      const res = await call(method, { term: "oops", key: "oops" });
      expect(res.json).not.toHaveBeenCalled();
    }
    expect(find).not.toHaveBeenCalled();
    expect(updateOne).not.toHaveBeenCalled();
    expect(deleteOne).not.toHaveBeenCalled();
    expect(logAdminAction).not.toHaveBeenCalled();
  });

  it("never lets an answer be cached", async () => {
    const res = await call("GET");
    expect(res.setHeader).toHaveBeenCalledWith("Cache-Control", "no-store");
  });
});

describe("admin trends: GET", () => {
  it("lists what qualifies, marking what is hidden, and what is hidden", async () => {
    const res = await call("GET");
    expect(res.status).toHaveBeenCalledWith(200);
    const { data } = sent(res);
    expect(data.trending).toEqual([
      { tag: "velo", kind: "hashtag", postCount: 9, authorCount: 7, key: "velo", hiddenKey: null },
      { tag: "Fuel price", kind: "topic", postCount: 12, authorCount: 8, key: "fuelprice", hiddenKey: null },
      { tag: "oops", kind: "hashtag", postCount: 4, authorCount: 3, key: "oops", hiddenKey: "oops" },
    ]);
    expect(data.hidden).toEqual([
      { key: "oops", term: "oops", reason: "abusive", hiddenBy: "admin1", hiddenAt: "2026-11-02T11:00:00.000Z" },
    ]);
    expect(data.generatedAt).toBe(snapshot.generatedAt);
  });

  it("says whether plain-text topics are on, and what they need", async () => {
    jest.mocked(getTrendsSnapshot).mockResolvedValue({
      ...snapshot,
      inference: { enabled: false, baselineDays: 1, baselinePosts: 10 },
    } as never);
    const { data } = sent(await call("GET"));
    expect(data.inference).toEqual({
      enabled: false,
      baselineDays: 1,
      baselinePosts: 10,
      minDays: 2,
      minPosts: 50,
    });
  });

  it("names the hidden word that hides a phrase, so an admin knows what to show again", async () => {
    find.mockReturnValue({
      sort: () => ({ limit: () => ({ toArray: async () => [{ ...hiddenRows[0], _id: "price", term: "price" }] }) }),
    });
    const { data } = sent(await call("GET"));
    const phrase = data.trending.find((t: { tag: string }) => t.tag === "Fuel price");
    expect(phrase).toMatchObject({ key: "fuelprice", hiddenKey: "price" });
  });
});

describe("admin trends: hiding", () => {
  it("hides a term and records who did it and why", async () => {
    const res = await call("POST", { term: "  #Fuel   Price ", reason: " abusive " });
    expect(res.status).toHaveBeenCalledWith(201);
    expect(sent(res)).toEqual({ data: { key: "fuelprice", term: "fuel price" } });
    expect(updateOne).toHaveBeenCalledWith(
      { _id: "fuelprice" },
      {
        $setOnInsert: {
          term: "fuel price",
          hiddenBy: "admin1",
          hiddenAt: expect.any(String),
          reason: "abusive",
        },
      },
      { upsert: true }
    );
    expect(logAdminAction).toHaveBeenCalledWith({
      adminId: "admin1",
      action: "trend_hide",
      targetId: "fuelprice",
      details: { title: "fuel price", reason: "abusive" },
    });
  });

  it("does not log or change anything when it is already hidden", async () => {
    findOne.mockResolvedValue({ _id: "fuelprice" });
    const res = await call("POST", { term: "fuel price" });
    expect(res.status).toHaveBeenCalledWith(200);
    expect(sent(res).data.already).toBe(true);
    expect(updateOne).not.toHaveBeenCalled();
    expect(logAdminAction).not.toHaveBeenCalled();
  });

  it.each([
    ["no term", {}],
    ["a term that is not text", { term: 5 }],
    ["a term that is only a #", { term: "#" }],
    ["a term that is too short", { term: "a" }],
    ["a term that is too long", { term: "a".repeat(61) }],
    ["a reason that is too long", { term: "oops", reason: "x".repeat(201) }],
    ["a reason that is not text", { term: "oops", reason: 7 }],
  ])("rejects %s", async (_label, body) => {
    const res = await call("POST", body);
    expect(res.status).toHaveBeenCalledWith(400);
    expect(updateOne).not.toHaveBeenCalled();
    expect(logAdminAction).not.toHaveBeenCalled();
  });

  it("refuses when too many terms are hidden already", async () => {
    countDocuments.mockResolvedValue(HIDDEN_TREND_LIMIT);
    const res = await call("POST", { term: "oops" });
    expect(res.status).toHaveBeenCalledWith(409);
    expect(logAdminAction).not.toHaveBeenCalled();
  });

  it("copes with no body at all", async () => {
    const res = await call("POST");
    expect(res.status).toHaveBeenCalledWith(400);
  });
});

describe("admin trends: showing a term again", () => {
  it("removes it and records who did", async () => {
    findOne.mockResolvedValue(hiddenRows[0]);
    const res = await call("DELETE", { key: "oops" });
    expect(res.status).toHaveBeenCalledWith(200);
    expect(deleteOne).toHaveBeenCalledWith({ _id: "oops" });
    expect(logAdminAction).toHaveBeenCalledWith({
      adminId: "admin1",
      action: "trend_unhide",
      targetId: "oops",
      details: { title: "oops" },
    });
  });

  it("says so when the term is not hidden", async () => {
    const res = await call("DELETE", { key: "nothing" });
    expect(res.status).toHaveBeenCalledWith(404);
    expect(logAdminAction).not.toHaveBeenCalled();
  });

  it.each([{}, { key: "" }, { key: 5 }, { key: "x".repeat(201) }])("rejects %p", async (body) => {
    const res = await call("DELETE", body);
    expect(res.status).toHaveBeenCalledWith(400);
    expect(deleteOne).not.toHaveBeenCalled();
  });
});

describe("admin trends: everything else", () => {
  it("allows only GET, POST and DELETE", async () => {
    const res = await call("PUT", {});
    expect(res.status).toHaveBeenCalledWith(405);
    expect(res.setHeader).toHaveBeenCalledWith("Allow", "GET, POST, DELETE");
  });

  it("gives a generic error, not the database's, when something fails", async () => {
    jest.mocked(getTrendsSnapshot).mockRejectedValue(new Error("secret connection string"));
    const res = await call("GET");
    expect(res.status).toHaveBeenCalledWith(500);
    expect(JSON.stringify(sent(res))).not.toContain("secret");
  });
});
