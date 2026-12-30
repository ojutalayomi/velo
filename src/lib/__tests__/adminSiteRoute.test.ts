/** @jest-environment node */
import handle from "@/pages/api/admin/site";

const updateOne = jest.fn();
const findOne = jest.fn();
const clearCache = jest.fn();
const log = jest.fn();

jest.mock("@/lib/admin", () => ({
  requireAdmin: async () => ({ _id: "admin1" }),
  logAdminAction: (...a: unknown[]) => log(...a),
}));
jest.mock("@/lib/mongodb", () => ({
  MongoDBClient: class {
    async init() {
      return { getDb: async () => ({ collection: () => ({ findOne, updateOne }) }) };
    }
  },
}));
jest.mock("@/lib/readOnlyState", () => ({ clearReadOnlyCache: () => clearCache() }));

function call(method: string, body?: unknown) {
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn(), setHeader: jest.fn() };
  return handle({ method, body } as never, res as never).then(() => res);
}

beforeEach(() => {
  [updateOne, findOne, clearCache, log].forEach((m) => m.mockReset());
  jest.spyOn(console, "error").mockImplementation(() => {});
});

describe("admin site email changes", () => {
  it("reports them as allowed unless switched off", async () => {
    findOne.mockResolvedValue({ allowEmailChange: false });
    const res = await call("GET");
    expect(res.json).toHaveBeenCalledWith({ data: expect.objectContaining({ allowEmailChange: false }) });
  });

  it("turns them off, logs it, and leaves read-only mode alone", async () => {
    const res = await call("PATCH", { allowEmailChange: false });
    expect(updateOne.mock.calls[0][1]).toEqual({ $set: { allowEmailChange: false } });
    expect(updateOne.mock.calls[0][2]).toEqual({ upsert: true });
    expect(log).toHaveBeenCalledWith(expect.objectContaining({ action: "site_email_change_off" }));
    expect(clearCache).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(200);
  });

  it("turns them back on", async () => {
    await call("PATCH", { allowEmailChange: true });
    expect(log).toHaveBeenCalledWith(expect.objectContaining({ action: "site_email_change_on" }));
  });
});

describe("admin site read-only", () => {
  it("reads the switch", async () => {
    findOne.mockResolvedValue({ readOnly: true, readOnlyMessage: "Back at 5" });
    const res = await call("GET");
    expect(res.json).toHaveBeenCalledWith({ data: { readOnly: true, message: "Back at 5", since: null, allowEmailChange: true, postLimits: { standard: 1000, verified: 10000 } } });
  });

  it("turns it on with a message, clears the cache and logs it", async () => {
    const res = await call("PATCH", { readOnly: true, message: " Back at 5 " });
    expect(updateOne.mock.calls[0][1].$set).toMatchObject({ readOnly: true, readOnlyMessage: "Back at 5" });
    expect(clearCache).toHaveBeenCalled();
    expect(log).toHaveBeenCalledWith(expect.objectContaining({ action: "site_readonly_on" }));
    expect(res.status).toHaveBeenCalledWith(200);
  });

  it("turns it off and forgets the message", async () => {
    await call("PATCH", { readOnly: false });
    expect(updateOne.mock.calls[0][1]).toEqual({
      $set: { readOnly: false },
      $unset: { readOnlyMessage: "", readOnlySince: "", readOnlyBy: "" },
    });
    expect(log).toHaveBeenCalledWith(expect.objectContaining({ action: "site_readonly_off" }));
  });

  it("rejects a non-boolean", async () => {
    const res = await call("PATCH", { readOnly: "yes" });
    expect(res.status).toHaveBeenCalledWith(400);
    expect(updateOne).not.toHaveBeenCalled();
  });
});

describe("admin site caption limits", () => {
  it("reads the stored pair", async () => {
    findOne.mockResolvedValue({ postLimits: { standard: 500, verified: 12000 } });
    const res = await call("GET");
    expect(res.json).toHaveBeenCalledWith({ data: expect.objectContaining({ postLimits: { standard: 500, verified: 12000 } }) });
  });

  it("saves a valid pair, only those two numbers, and logs it", async () => {
    const res = await call("PATCH", { postLimits: { standard: 500, verified: 12000, extra: 1 } });
    expect(updateOne.mock.calls[0][1]).toEqual({ $set: { postLimits: { standard: 500, verified: 12000 } } });
    expect(log).toHaveBeenCalledWith(expect.objectContaining({ action: "site_caption_limits" }));
    expect(res.status).toHaveBeenCalledWith(200);
  });

  it("refuses a pair that makes no sense", async () => {
    for (const postLimits of [{ standard: 5, verified: 500 }, { standard: 900, verified: 800 }, { standard: "500", verified: 900 }, null]) {
      const res = await call("PATCH", { postLimits });
      expect(res.status).toHaveBeenCalledWith(400);
    }
    expect(updateOne).not.toHaveBeenCalled();
  });
});
