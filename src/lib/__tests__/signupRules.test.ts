/** @jest-environment node */
import { parseSignupBody } from "@/lib/signupRules";

const good = { accountType: "human", firstname: "Ada", lastname: "L", email: "ada@example.com", username: "ada", password: "pw", displayPicture: "https://x/p.png" };

describe("parseSignupBody", () => {
  it("accepts a normal sign-up and defaults a missing picture to empty", () => {
    expect(parseSignupBody(good)).toEqual(good);
    expect(parseSignupBody({ ...good, displayPicture: undefined })).toMatchObject({ displayPicture: "" });
    expect(parseSignupBody({ ...good, lastname: "" })).toMatchObject({ lastname: "" });
  });

  it("treats a missing account type as a person, and takes only the two real choices", () => {
    expect(parseSignupBody({ ...good, accountType: undefined })).toMatchObject({ accountType: "human" });
    for (const accountType of ["bot", "", "Organization", null, 1, { $ne: null }]) {
      expect(parseSignupBody({ ...good, accountType })).toBeNull();
    }
  });

  it("keeps an organization's name whole, drops any last name, and needs a real name", () => {
    const org = { ...good, accountType: "organization", firstname: "  Acme   Foods Ltd ", lastname: "left over" };
    expect(parseSignupBody(org)).toMatchObject({ accountType: "organization", firstname: "Acme Foods Ltd", lastname: "" });
    for (const firstname of ["", "   "]) expect(parseSignupBody({ ...org, firstname })).toBeNull();
  });

  it("refuses any field that is not a plain string", () => {
    for (const field of ["email", "username", "password", "firstname", "lastname"]) {
      for (const value of [{ $ne: null }, { $regex: "." }, ["a"], 5, true, null, undefined]) {
        expect(parseSignupBody({ ...good, [field]: value })).toBeNull();
      }
    }
    for (const displayPicture of [{ a: 1 }, ["x"], 7]) {
      expect(parseSignupBody({ ...good, displayPicture })).toBeNull();
    }
  });

  it("refuses empty identifiers and oversized values", () => {
    for (const field of ["email", "username", "password"]) expect(parseSignupBody({ ...good, [field]: "" })).toBeNull();
    expect(parseSignupBody({ ...good, email: "a".repeat(255) })).toBeNull();
    expect(parseSignupBody({ ...good, username: "a".repeat(51) })).toBeNull();
    expect(parseSignupBody({ ...good, password: "p".repeat(257) })).toBeNull();
    expect(parseSignupBody({ ...good, firstname: "a".repeat(101) })).toBeNull();
    expect(parseSignupBody({ ...good, displayPicture: "h".repeat(1025) })).toBeNull();
  });

  it("refuses bodies that are not objects", () => {
    for (const body of [null, undefined, "x", 3, [], [good]]) expect(parseSignupBody(body)).toBeNull();
  });
});
