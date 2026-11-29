/** @jest-environment node */
import handler from "@/pages/api/explore/people";

const find = jest.fn();
const calls: { filter?: Record<string, unknown> } = {};

jest.mock("@/lib/auth", () => ({ verifyToken: async () => null }));
jest.mock("@/lib/mongodb", () => ({
  MongoDBClient: class {
    async init() {
      return { users: () => ({ find }) };
    }
  },
}));

beforeEach(() => {
  find.mockReset().mockImplementation((filter: Record<string, unknown>) => {
    calls.filter = filter;
    const c: Record<string, unknown> = { sort: () => c, skip: () => c, limit: () => c, toArray: async () => [] };
    return c;
  });
});

it("suggests only people who may be found", async () => {
  const res: { status: jest.Mock; json: jest.Mock } = { status: jest.fn(() => res), json: jest.fn(() => res) };
  await handler({ method: "GET", query: {}, cookies: {} } as never, res as never);
  expect(res.status).toHaveBeenCalledWith(200);
  expect(calls.filter).toMatchObject({ suspended: { $ne: true }, isEmailConfirmed: { $ne: false } });
});
