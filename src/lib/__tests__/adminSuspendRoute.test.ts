/** @jest-environment node */
import handle from "@/pages/api/admin/users";

const updateOne = jest.fn();
const findOne = jest.fn();
const deleteMany = jest.fn();
const emit = jest.fn();
const closeSockets = jest.fn();
const clearCache = jest.fn();

jest.mock("mongodb", () => ({
  ObjectId: class {
    constructor(public value: string) {}
    static isValid(input: string): boolean {
      return /^[0-9a-f]{24}$/.test(input);
    }
  },
}));
jest.mock("@/lib/admin", () => ({
  requireAdmin: async () => ({ _id: "admin1" }),
  logAdminAction: jest.fn(),
}));
jest.mock("@/lib/mongodb", () => ({
  MongoDBClient: class {
    async init() {
      return { users: () => ({ findOne, updateOne }), tokens: () => ({ deleteMany }) };
    }
  },
}));
jest.mock("@/lib/socket", () => ({
  emitViaSocketServer: (...a: unknown[]) => emit(...a),
  closeUserSockets: (...a: unknown[]) => closeSockets(...a),
}));
const grant = jest.fn();
const revoke = jest.fn();
jest.mock("@/lib/verification", () => ({
  grantByAdmin: (...a: unknown[]) => grant(...a),
  revokeByAdmin: (...a: unknown[]) => revoke(...a),
}));
jest.mock("@/lib/readOnlyState", () => ({ clearReadOnlyCache: (...a: unknown[]) => clearCache(...a) }));
jest.mock("@/lib/suspension", () => ({ clearSuspensionCache: (...a: unknown[]) => clearCache(...a) }));

const target = "64b7f0c2a1b2c3d4e5f60718";

function call(action: string) {
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn(), setHeader: jest.fn() };
  return handle({ method: "PATCH", body: { id: target, action } } as never, res as never).then(() => res);
}

beforeEach(() => {
  [updateOne, findOne, deleteMany, emit, clearCache, closeSockets].forEach((m) => m.mockReset());
  deleteMany.mockResolvedValue({ deletedCount: 1 });
  findOne.mockResolvedValue({ _id: target, role: "user", username: "bob" });
  jest.spyOn(console, "error").mockImplementation(() => {});
});

describe("admin suspend", () => {
  it("locks the user out everywhere: sessions deleted, answer forgotten, live connections dropped", async () => {
    const res = await call("suspend");
    expect(updateOne).toHaveBeenCalledWith(expect.anything(), { $set: { suspended: true } });
    expect(deleteMany).toHaveBeenCalledWith({ userId: target });
    expect(closeSockets).toHaveBeenCalledWith(target);
    expect(clearCache).toHaveBeenCalledWith(target);
    expect(emit).toHaveBeenCalledWith("admin1", "account:suspended", { userId: target });
    expect(res.status).toHaveBeenCalledWith(200);
  });

  it("still succeeds when the socket server cannot be reached", async () => {
    emit.mockRejectedValue(new Error("down"));
    const res = await call("suspend");
    expect(res.status).toHaveBeenCalledWith(200);
    expect(deleteMany).toHaveBeenCalled();
  });

  it("unsuspending forgets the answer but doesn't touch sessions or sockets", async () => {
    await call("unsuspend");
    expect(clearCache).toHaveBeenCalledWith(target);
    expect(deleteMany).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });

  it("verify doesn't affect sessions", async () => {
    await call("verify");
    expect(deleteMany).not.toHaveBeenCalled();
  });
});

describe("admin read-only (account)", () => {
  it("sets the flag and clears the cache", async () => {
    const res = await call("readonly");
    expect(updateOne.mock.calls[0][1]).toEqual({ $set: { readOnly: true } });
    expect(clearCache).toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(200);
  });
  it("lifts it", async () => {
    await call("unreadonly");
    expect(updateOne.mock.calls[0][1]).toEqual({ $set: { readOnly: false } });
  });
  it("will not make an admin read-only", async () => {
    findOne.mockResolvedValue({ _id: target, role: "admin", username: "root" });
    const res = await call("readonly");
    expect(res.status).toHaveBeenCalledWith(400);
    expect(updateOne).not.toHaveBeenCalled();
  });
});

it("verifies and unverifies through the verification record, not by setting the flag", async () => {
  await call("verify");
  expect(grant).toHaveBeenCalledWith(target);
  await call("unverify");
  expect(revoke).toHaveBeenCalledWith(target);
  expect(updateOne).not.toHaveBeenCalled();
});
