import { timingSafeEqual } from "node:crypto";

/** Is this the socket server? It proves itself with the secret it already uses to send pushes. */
export function sharedSecretMatches(provided: string | null, secret: string | undefined = process.env.PUSH_INTERNAL_SECRET): boolean {
  if (!secret || !provided) return false;
  const expected = Buffer.from(secret);
  const given = Buffer.from(provided);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

/**
 * Is this request from our scheduler? `Authorization: Bearer <CRON_SECRET>`, which is what Vercel Cron
 * sends when `CRON_SECRET` is set, and what any other scheduler (cron-job.org, GitHub Actions) can send.
 * No secret set means no one is let in: a missing setting must never open the route.
 */
export function cronAuthorized(authorization: string | null, secret: string | undefined = process.env.CRON_SECRET): boolean {
  if (!secret || secret.length < 16 || !authorization) return false;
  const expected = Buffer.from(`Bearer ${secret}`);
  const provided = Buffer.from(authorization);
  return expected.length === provided.length && timingSafeEqual(expected, provided);
}
