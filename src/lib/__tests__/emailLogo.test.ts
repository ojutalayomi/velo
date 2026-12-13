/** @jest-environment node */
import { emailLogoUrl } from "@/lib/email";

it("builds the logo address from the configured site, without a doubled slash", () => {
  expect(emailLogoUrl("https://oyagist.app")).toBe("https://oyagist.app/logo.png");
  expect(emailLogoUrl("https://oyagist.app/")).toBe("https://oyagist.app/logo.png");
  expect(emailLogoUrl(" https://example.test// ")).toBe("https://example.test/logo.png");
});

it("falls back to the production domain when none is configured, never the old host", () => {
  expect(emailLogoUrl("")).toBe("https://oyagist.app/logo.png");
  expect(emailLogoUrl(undefined as unknown as string)).not.toContain("vercel.app");
});
