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

describe("admin site read-only", () => {
  it("reads the switch", async () => {
    findOne.mockResolvedValue({ readOnly: true, readOnlyMessage: "Back at 5" });
    const res = await call("GET");
    expect(res.json).toHaveBeenCalledWith({ data: { readOnly: true, message: "Back at 5", since: null } });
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
