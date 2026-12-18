import { accountLinks, isAccountsPath, prefersWelcome } from "../accountLinks";

describe("account links", () => {
  it("keeps where the visitor was going", () => {
    expect(accountLinks("/chats?x=1")).toEqual({
      welcome: "/accounts?backto=%2Fchats%3Fx%3D1",
      login: "/accounts/login?backto=%2Fchats%3Fx%3D1",
      signup: "/accounts/signup?backto=%2Fchats%3Fx%3D1",
    });
    expect(accountLinks(null).login).toBe("/accounts/login");
  });

  it("sends phones to the welcome screen and everything else to the form", () => {
    expect(prefersWelcome("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Mobile/15E148")).toBe(true);
    expect(prefersWelcome("Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/126 Mobile Safari/537.36")).toBe(true);
    expect(prefersWelcome("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605.1.15")).toBe(false);
    expect(prefersWelcome("Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15")).toBe(false);
    expect(prefersWelcome(null)).toBe(false);
  });

  it("knows the account screens", () => {
    expect(isAccountsPath("/accounts")).toBe(true);
    expect(isAccountsPath("/accounts/login")).toBe(true);
    expect(isAccountsPath("/accounts/confirm-email/pending")).toBe(true);
    expect(isAccountsPath("/accountsx")).toBe(false);
    expect(isAccountsPath("/home")).toBe(false);
    expect(isAccountsPath(null)).toBe(false);
  });
});
