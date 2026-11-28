/** @jest-environment node */
import { validateFollowRequest } from "@/lib/followRules";

const A = "64b7f0c2a1b2c3d4e5f60718";
const B = "64b7f0c2a1b2c3d4e5f60999";

describe("validateFollowRequest", () => {
  it("accepts a follow or unfollow made by the signed-in user", () => {
    expect(validateFollowRequest({ followerId: A, followedId: B, follow: true }, A)).toEqual({ ok: true, followerId: A, followedId: B, follow: true });
    expect(validateFollowRequest({ followerId: A, followedId: B, follow: false }, A)).toMatchObject({ ok: true, follow: false });
  });

  it("refuses to follow on someone else's behalf", () => {
    expect(validateFollowRequest({ followerId: B, followedId: A, follow: true }, A)).toEqual({ ok: false, status: 403, error: "Forbidden" });
  });

  it("refuses following yourself", () => {
    expect(validateFollowRequest({ followerId: A, followedId: A, follow: true }, A)).toMatchObject({ ok: false, status: 400 });
  });

  it("refuses ids that are not object ids, or are not strings", () => {
    for (const followedId of ["undefined", "", "123", "zzzzzzzzzzzzzzzzzzzzzzzz", "a".repeat(12), { $ne: null }, ["x"], 5, null, undefined]) {
      expect(validateFollowRequest({ followerId: A, followedId, follow: true }, A)).toMatchObject({ ok: false, status: 400 });
    }
    expect(validateFollowRequest({ followerId: { $ne: "" }, followedId: B, follow: true }, A)).toMatchObject({ ok: false, status: 400 });
  });

  it("needs a boolean follow flag and an object body", () => {
    for (const follow of ["true", 1, null, undefined]) {
      expect(validateFollowRequest({ followerId: A, followedId: B, follow }, A)).toMatchObject({ ok: false, status: 400 });
    }
    for (const body of [null, undefined, "x", [], 3]) {
      expect(validateFollowRequest(body, A)).toMatchObject({ ok: false, status: 400 });
    }
  });
});
