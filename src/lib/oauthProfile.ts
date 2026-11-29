/** Providers we accept. Each must report whether the address on the profile has been verified. */
const SUPPORTED_PROVIDERS = new Set(["google"]);

/**
 * Whether a social sign-in may be matched to (or create) an account by its email address. Only a
 * supported provider that says, with `email_verified: true`, that the owner confirmed the address.
 * A missing or non-boolean flag counts as not verified.
 */
export function isTrustedOAuthProfile(provider: unknown, email: unknown, profile: unknown): boolean {
  if (typeof provider !== "string" || !SUPPORTED_PROVIDERS.has(provider)) return false;
  if (typeof email !== "string" || !email.includes("@")) return false;
  return (profile as { email_verified?: unknown } | null | undefined)?.email_verified === true;
}
