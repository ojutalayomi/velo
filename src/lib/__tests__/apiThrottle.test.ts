import { UNKNOWN_ADDRESS } from "@/lib/authThrottle";
import {
  apiThrottleRules,
  SEARCH_LIMIT_PER_MINUTE,
  GETUSER_LIMIT_PER_MINUTE,
  INVITE_LIMIT_PER_MINUTE,
  isThrottledApiPath,
  USER_LIMIT_PER_MINUTE,
  VISITOR_LIMIT_PER_MINUTE,
} from "@/lib/apiThrottle";

const invite = "/api/invites/" + "a".repeat(48);

describe("invite links", () => {
  it("get their own, much tighter limit on top of the general one", () => {
    const rules = apiThrottleRules(invite, null, "1.2.3.4");
    expect(rules.map((r) => r.name)).toEqual(["api-address", "api-invite"]);
    expect(rules[1]).toMatchObject({ subject: "address:1.2.3.4", limit: INVITE_LIMIT_PER_MINUTE, windowSeconds: 60 });
    expect(INVITE_LIMIT_PER_MINUTE).toBeLessThan(VISITOR_LIMIT_PER_MINUTE);
  });

  it("count a signed-in caller as the account, not the shared address", () => {
    const rules = apiThrottleRules(invite, "u1", "1.2.3.4");
    expect(rules.map((r) => r.subject)).toEqual(["user:u1", "user:u1"]);
    expect(rules[0].limit).toBe(USER_LIMIT_PER_MINUTE);
  });

  it("are not counted at all when there is nothing to count by", () => {
    expect(apiThrottleRules(invite, null, UNKNOWN_ADDRESS)).toEqual([]);
  });

  it("leave other routes with only the general limit", () => {
    expect(apiThrottleRules("/api/chats", "u1", "1.2.3.4").map((r) => r.name)).toEqual(["api-user"]);
    expect(apiThrottleRules("/api/invites-ish", null, "1.2.3.4").map((r) => r.name)).toEqual(["api-address"]);
  });
});

it("keeps the getuser limit and the server-to-server exemption", () => {
  expect(apiThrottleRules("/api/getuser", "u1", "x").map((r) => r.limit)).toEqual([USER_LIMIT_PER_MINUTE, GETUSER_LIMIT_PER_MINUTE]);
  expect(isThrottledApiPath("/api/push/send")).toBe(false);
  expect(isThrottledApiPath(invite)).toBe(true);
  expect(isThrottledApiPath("/chats")).toBe(false);
});

it("counts search and hashtag pages against a tighter limit", () => {
  for (const path of ["/api/search", "/api/hashtag/velo"]) {
    const rules = apiThrottleRules(path, null, "1.2.3.4");
    expect(rules.map((r) => r.name)).toEqual(["api-address", "api-search"]);
    expect(rules[1]).toMatchObject({ limit: SEARCH_LIMIT_PER_MINUTE, windowSeconds: 60 });
  }
  expect(apiThrottleRules("/api/searching", null, "1.2.3.4").map((r) => r.name)).toEqual(["api-address"]);
});

describe("chat message search", () => {
  it("is counted like the other searches", () => {
    const names = apiThrottleRules("/api/chats/search", "u1", "1.2.3.4").map((rule) => rule.name);
    expect(names).toContain("api-search");
    expect(apiThrottleRules("/api/chats", "u1", "1.2.3.4").map((rule) => rule.name)).not.toContain("api-search");
  });
});
