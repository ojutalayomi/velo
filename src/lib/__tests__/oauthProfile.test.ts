import { isTrustedOAuthProfile } from "../oauthProfile";

it("trusts only Google, with an address and email_verified exactly true", () => {
  expect(isTrustedOAuthProfile("google", "a@b.co", { email_verified: true })).toBe(true);
  expect(isTrustedOAuthProfile("google", "a@b.co", { email_verified: false })).toBe(false);
  expect(isTrustedOAuthProfile("google", "a@b.co", { email_verified: "true" })).toBe(false);
  expect(isTrustedOAuthProfile("google", "a@b.co", {})).toBe(false);
  expect(isTrustedOAuthProfile("google", "a@b.co", null)).toBe(false);
  expect(isTrustedOAuthProfile("google", "", { email_verified: true })).toBe(false);
  expect(isTrustedOAuthProfile("google", undefined, { email_verified: true })).toBe(false);
  expect(isTrustedOAuthProfile("facebook", "a@b.co", { email_verified: true })).toBe(false);
  expect(isTrustedOAuthProfile(undefined, "a@b.co", { email_verified: true })).toBe(false);
});
