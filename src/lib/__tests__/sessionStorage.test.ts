/** @jest-environment node */
import { hashSecret } from "@/lib/accountTokens";
import { SocialMediaUser } from "@/lib/class/User";

jest.mock("mongodb", () => ({
  ObjectId: class {
    private v = Math.random().toString(16).slice(2).padEnd(24, "0").slice(0, 24);
    toString() {
      return this.v;
    }
    static isValid() {
      return true;
    }
  },
}));
jest.mock("@/lib/mongodb", () => ({ MongoDBClient: class {} }));
jest.mock("@/lib/suspension", () => ({
  AccountSuspendedError: class extends Error {},
  isUserSuspended: async () => false,
}));

async function signIn() {
  const { ObjectId } = await import("mongodb");
  const insertOne = jest.fn();
  const setCookie = jest.fn();
  process.env.JWT_SECRET = "test-secret";
  const user = new SocialMediaUser({ _id: new ObjectId(), username: "ada" } as never);
  await user.setSession({ tokens: () => ({ insertOne }) } as never, "jest", "app", undefined, setCookie);
  return { row: insertOne.mock.calls[0][0], cookieToken: setCookie.mock.calls[0][1] as string };
}

it("stores the hash of the session token and not the token", async () => {
  const { row, cookieToken } = await signIn();
  expect(row.tokenHash).toBe(hashSecret(cookieToken));
  expect(row.token).toBeUndefined();
  expect(JSON.stringify(row)).not.toContain(cookieToken);
});

it("still gives the browser the real token", async () => {
  const { cookieToken } = await signIn();
  expect(cookieToken.split(".")).toHaveLength(3);
});

it("gives each sign-in its own row", async () => {
  const a = await signIn();
  const b = await signIn();
  expect(a.row.tokenHash).not.toBe(b.row.tokenHash);
});
