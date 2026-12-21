import { UserData } from "@/lib/types/user";

// 'use client'
interface FormData {
  UsernameOrEmail: string;
  password: string;
}

/** The password was right but the account has two-factor on: no session yet, a code is needed. */
export type TwoFactorChallenge = { twoFactorRequired: true; challenge: string };
export const needsTwoFactor = (result: UserData | TwoFactorChallenge): result is TwoFactorChallenge =>
  (result as TwoFactorChallenge).twoFactorRequired === true;

/** Thrown when the code step can no longer continue (the challenge timed out), so the form can start over. */
export class ChallengeExpiredError extends Error {}

export default async function SignInComponent(formData: FormData): Promise<UserData | TwoFactorChallenge> {
  const response = await fetch("/api/user", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(formData),
  });
  if (!response.ok) {
    // The body is not always JSON (a gateway error page, for example), so never let parsing throw.
    const errorJson: { error?: string; message?: string } | null = await response.json().catch(() => null);
    throw new Error(
      errorJson?.error ||
        errorJson?.message ||
        (response.status >= 500
          ? "The server had a problem. Please try again in a moment."
          : "Couldn't sign you in. Please try again.")
    );
  }
  return response.json();
}

/** The second step of a sign-in: the challenge from the first step and a code (or a recovery code). */
export async function verifyTwoFactorLogin(challenge: string, code: string): Promise<UserData> {
  const response = await fetch("/api/2fa/verify-login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ challenge, code }),
  });
  if (!response.ok) {
    const json: { error?: string; message?: string; code?: string } | null = await response.json().catch(() => null);
    const message = json?.error || json?.message || "Couldn't check that code. Please try again.";
    throw json?.code === "challenge_expired" ? new ChallengeExpiredError(message) : new Error(message);
  }
  return response.json();
}
