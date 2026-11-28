import { ObjectId } from "mongodb";

/** What `POST /api/follow` accepts, decided before anything is read or written. */

export type FollowRequest = { followerId: string; followedId: string; follow: boolean };

export type FollowValidation =
  | ({ ok: true } & FollowRequest)
  | { ok: false; status: 400 | 403; error: string };

const isObjectId = (value: unknown): value is string =>
  typeof value === "string" && ObjectId.isValid(value) && /^[0-9a-f]{24}$/i.test(value);

/**
 * Both ids must be real ids, the follower must be the signed-in user (nobody follows on someone
 * else's behalf), and nobody follows themselves. The client's own `time` is ignored on purpose:
 * the server's clock decides when a follow happened.
 */
export function validateFollowRequest(body: unknown, callerId: string): FollowValidation {
  const input = body && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : null;
  if (!input || !isObjectId(input.followerId) || !isObjectId(input.followedId) || typeof input.follow !== "boolean") {
    return { ok: false, status: 400, error: "Missing or invalid fields" };
  }
  if (input.followerId !== callerId) {
    return { ok: false, status: 403, error: "Forbidden" };
  }
  if (input.followerId === input.followedId) {
    return { ok: false, status: 400, error: "You can't follow yourself" };
  }
  return { ok: true, followerId: input.followerId, followedId: input.followedId, follow: input.follow };
}
