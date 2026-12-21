import { emailChangeBlocker, maskEmail, validateNewEmail } from "@/lib/emailChangeRules";

describe("maskEmail", () => {
  it("keeps the first letter and the domain", () => {
    expect(maskEmail("ada.lovelace@example.com")).toBe("a***@example.com");
  });
  it("hides an address it cannot read", () => {
    expect(maskEmail("nonsense")).toBe("***");
  });
});

describe("validateNewEmail", () => {
  it("folds case and space", () => {
    expect(validateNewEmail("  New@Example.COM ", "old@example.com")).toEqual({ ok: true, email: "new@example.com" });
  });
  it.each([undefined, 5, "", "not-an-email", `${"a".repeat(250)}@x.com`])("refuses %p", (raw) => {
    expect(validateNewEmail(raw, "old@example.com").ok).toBe(false);
  });
  it("refuses the address the account already has, whatever its case", () => {
    expect(validateNewEmail("OLD@example.com", "old@example.com")).toEqual({ ok: false, message: "That is already your email address" });
  });
});

describe("emailChangeBlocker", () => {
  it("lets an account with a password and no linked provider change it", () => {
    expect(emailChangeBlocker({ password: "hash", providers: {} })).toBeNull();
    expect(emailChangeBlocker({ password: "hash" })).toBeNull();
  });
  it("blocks a Google-linked account: its sign-in finds the account by address", () => {
    expect(emailChangeBlocker({ password: "hash", providers: { google: { id: "1" } } })).toMatch(/Google/);
  });
  it("blocks an account with no password", () => {
    expect(emailChangeBlocker({ password: "" })).toMatch(/Set a password/);
  });
});
