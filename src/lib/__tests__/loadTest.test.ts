/** @jest-environment node */
import { isLoadTestMode } from "@/lib/loadTest";

describe("isLoadTestMode", () => {
  it("is off unless LOAD_TEST_MODE is 1", () => {
    expect(isLoadTestMode({})).toBe(false);
    expect(isLoadTestMode({ LOAD_TEST_MODE: "true" })).toBe(false);
    expect(isLoadTestMode({ LOAD_TEST_MODE: "1" })).toBe(true);
  });

  it("is on in preview and local deployments", () => {
    expect(isLoadTestMode({ LOAD_TEST_MODE: "1", VERCEL_ENV: "preview" })).toBe(true);
    expect(isLoadTestMode({ LOAD_TEST_MODE: "1", VERCEL_ENV: "development" })).toBe(true);
  });

  it("never turns on in the production deployment", () => {
    expect(isLoadTestMode({ LOAD_TEST_MODE: "1", VERCEL_ENV: "production" })).toBe(false);
  });
});
