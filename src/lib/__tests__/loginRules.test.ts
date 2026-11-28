import { MAX_IDENTIFIER_LENGTH, MAX_PASSWORD_LENGTH, parseLoginBody } from "@/lib/loginRules";

describe("parseLoginBody", () => {
  it("accepts two plain strings and trims the identifier", () => {
    expect(parseLoginBody({ UsernameOrEmail: "  ada  ", password: "pw" })).toEqual({ identifier: "ada", password: "pw" });
  });

  it("refuses query operators and other non-strings", () => {
    for (const UsernameOrEmail of [{ $regex: "^a" }, { $ne: null }, ["ada"], 5, null, undefined, true]) {
      expect(parseLoginBody({ UsernameOrEmail, password: "pw" })).toBeNull();
    }
    for (const password of [{ $ne: "" }, ["pw"], 5, null, undefined]) {
      expect(parseLoginBody({ UsernameOrEmail: "ada", password })).toBeNull();
    }
  });

  it("refuses empty, blank and oversized values and non-object bodies", () => {
    expect(parseLoginBody({ UsernameOrEmail: "   ", password: "pw" })).toBeNull();
    expect(parseLoginBody({ UsernameOrEmail: "ada", password: "" })).toBeNull();
    expect(parseLoginBody({ UsernameOrEmail: "a".repeat(MAX_IDENTIFIER_LENGTH + 1), password: "pw" })).toBeNull();
    expect(parseLoginBody({ UsernameOrEmail: "ada", password: "p".repeat(MAX_PASSWORD_LENGTH + 1) })).toBeNull();
    for (const body of [null, undefined, "x", 3, [], [{ UsernameOrEmail: "a", password: "b" }]]) {
      expect(parseLoginBody(body)).toBeNull();
    }
  });
});
