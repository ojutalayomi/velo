import {
  cleanReadOnlyMessage,
  DEFAULT_SITE_MESSAGE,
  isBlockedWhenReadOnly,
  MAX_READ_ONLY_MESSAGE,
  readOnlyReason,
  USER_READ_ONLY_MESSAGE,
} from "@/lib/readOnly";

describe("readOnlyReason", () => {
  it("allows when neither switch is on", () => {
    expect(readOnlyReason({ site: false, user: false })).toBeNull();
  });
  it("uses the site message or a default", () => {
    expect(readOnlyReason({ site: true, siteMessage: " Back at 5 ", user: false })).toBe("Back at 5");
    expect(readOnlyReason({ site: true, siteMessage: "  ", user: false })).toBe(DEFAULT_SITE_MESSAGE);
  });
  it("gives the account message alone, and the site one when both are on", () => {
    expect(readOnlyReason({ site: false, user: true })).toBe(USER_READ_ONLY_MESSAGE);
    expect(readOnlyReason({ site: true, user: true })).toBe(DEFAULT_SITE_MESSAGE);
  });
  it("does not hold admins with the site switch, only with their own", () => {
    expect(readOnlyReason({ site: true, user: false, admin: true })).toBeNull();
    expect(readOnlyReason({ site: true, user: true, admin: true })).toBe(USER_READ_ONLY_MESSAGE);
  });
});

describe("isBlockedWhenReadOnly", () => {
  it("lets reads through", () => {
    expect(isBlockedWhenReadOnly("GET", "/api/posts")).toBe(false);
    expect(isBlockedWhenReadOnly("HEAD", "/api/posts")).toBe(false);
  });
  it("stops writes to content", () => {
    for (const [m, p] of [["POST", "/api/posts"], ["PATCH", "/api/user"], ["DELETE", "/api/post/1"], ["POST", "/api/statuses/share-post"], ["post", "/api/signup"]]) {
      expect(isBlockedWhenReadOnly(m, p)).toBe(true);
    }
  });
  it("keeps sign-in, admin tools and safety actions working", () => {
    for (const p of ["/api/auth/callback/credentials", "/api/logout", "/api/admin/site", "/api/admin/users", "/api/reports", "/api/blocks", "/api/push/subscribe", "/api/passkey/authenticate/verify", "/api/2fa/verify-login", "/api/2fa/disable"]) {
      expect(isBlockedWhenReadOnly("POST", p)).toBe(false);
    }
  });
  it("matches whole path segments, not prefixes of other names", () => {
    expect(isBlockedWhenReadOnly("POST", "/api/authors")).toBe(true);
    expect(isBlockedWhenReadOnly("POST", "/api/calls-archive")).toBe(true);
  });
});

describe("cleanReadOnlyMessage", () => {
  it("trims, bounds and ignores non-strings", () => {
    expect(cleanReadOnlyMessage("  hi ")).toBe("hi");
    expect(cleanReadOnlyMessage("x".repeat(500))).toHaveLength(MAX_READ_ONLY_MESSAGE);
    expect(cleanReadOnlyMessage(5)).toBe("");
  });
});
