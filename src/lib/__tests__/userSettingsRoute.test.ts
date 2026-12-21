/** @jest-environment node */
import handle from "@/pages/api/user/settings";

const updateOne = jest.fn();
const isTwoFactorEnabled = jest.fn();
const findOne = jest.fn();

jest.mock("@/lib/auth", () => ({ verifyToken: async () => ({ _id: "u1" }) }));
jest.mock("@/lib/mongodb", () => ({
  MongoDBClient: class {
    async init() {
      return { userSettings: () => ({ updateOne, findOne }) };
    }
  },
}));
jest.mock("@/lib/twoFactor", () => ({ isTwoFactorEnabled: (...a: unknown[]) => isTwoFactorEnabled(...a) }));

function call(method: string, body?: unknown) {
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn(), setHeader: jest.fn() };
  return handle({ method, body, cookies: { velo_12: "t" } } as never, res as never).then(() => res);
}

beforeEach(() => {
  [updateOne, isTwoFactorEnabled, findOne].forEach((m) => m.mockReset());
  findOne.mockResolvedValue(null);
  isTwoFactorEnabled.mockResolvedValue(false);
});

it("reports two-factor from its own store, next to the privacy switches", async () => {
  isTwoFactorEnabled.mockResolvedValue(true);
  const res = await call("GET");
  const data = res.json.mock.calls[0][0].data;
  expect(data.twoFactorAuth).toBe(true);
  expect(data.loginAlerts).toBe(true);
});

it("lets the person switch login alerts off", async () => {
  await call("PUT", { loginAlerts: false });
  expect(updateOne.mock.calls[0][1].$set).toEqual({ loginAlerts: false });
});

it("cannot turn two-factor on or off through this endpoint", async () => {
  const res = await call("PUT", { twoFactorAuth: false });
  expect(res.status).toHaveBeenCalledWith(400);
  expect(updateOne).not.toHaveBeenCalled();
});

it("ignores a two-factor field sent along with a real change", async () => {
  await call("PUT", { twoFactorAuth: false, showLastSeen: false });
  expect(updateOne.mock.calls[0][1].$set).toEqual({ showLastSeen: false });
});
