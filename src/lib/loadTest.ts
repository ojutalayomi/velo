/**
 * Load-test mode, for staging only. When on, the auth rate limits are skipped and sign-up and
 * sign-in emails are not sent, so a load test measures the server and database rather than the
 * limiter and Gmail.
 *
 * Turned on with LOAD_TEST_MODE=1. It can never turn on in the production deployment on Vercel,
 * even if the variable is set there by mistake.
 */
export function isLoadTestMode(env: Record<string, string | undefined> = process.env): boolean {
  return env.LOAD_TEST_MODE === "1" && env.VERCEL_ENV !== "production";
}
