import { isOAuthFlowRequest } from "../oauthRoutes";

describe("isOAuthFlowRequest", () => {
  it.each([
    ["GET", "/api/auth/signin/google"],
    ["GET", "/api/auth/callback/facebook"],
    ["GET", "/api/auth/signout"],
    ["POST", "/api/auth/signin/google"],
    ["POST", "/api/auth/callback/credentials"],
  ])("counts %s %s", (method, path) => expect(isOAuthFlowRequest(method, path)).toBe(true));

  it.each([
    ["GET", "/api/auth/session"],
    ["GET", "/api/auth/csrf"],
    ["GET", "/api/auth/providers"],
    ["POST", "/api/auth/_log"],
    ["GET", "/api/auth"],
  ])("does not count %s %s", (method, path) => expect(isOAuthFlowRequest(method, path)).toBe(false));
});
