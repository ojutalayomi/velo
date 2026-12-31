/**
 * What `GET /api/users/[username]` may reveal about an account to whoever asks, signed in or not.
 *
 * This is a whitelist on purpose. The old route hid a handful of secrets and returned everything
 * else, so each new field on a user (email, passkeys, role, last login...) leaked the day it was
 * added. A field is public only if it is named here.
 */

/** Stored fields the profile route may read from the database. */
export const PUBLIC_PROFILE_FIELDS = [
  "_id",
  "userId",
  "username",
  "name",
  "firstname",
  "lastname",
  "bio",
  "displayPicture",
  "coverPhoto",
  "website",
  "location",
  "followers",
  "following",
  "noOfUpdates",
  "isPrivate",
  "verified",
  "verifiedKind",
  "verifiedGovernment",
  "accountType",
  "time",
  "dob",
] as const;

/** Mongo projection for the fields above. */
export const PUBLIC_PROFILE_PROJECTION: Record<string, 1> = Object.fromEntries(
  PUBLIC_PROFILE_FIELDS.map((field) => [field, 1])
);

/** The year shown for everyone but the owner. 2000 is a leap year, so 29 February survives. */
const PLACEHOLDER_YEAR = "2000";

/**
 * The profile shows a birthday as "Mar 5" to other people and with the year only to the owner.
 * Everyone else gets the same month and day with a placeholder year, so the birth year itself
 * never leaves the server. Anything that is not a plain ISO date is dropped.
 */
export function publicBirthday(dob: unknown, isOwner: boolean): string | undefined {
  if (typeof dob !== "string" || !/^\d{4}-\d{2}-\d{2}/.test(dob)) return undefined;
  return isOwner ? dob : `${PLACEHOLDER_YEAR}${dob.slice(4)}`;
}

/** Picks only the public fields from a stored user and redacts the birthday for non-owners. */
export function toPublicProfile(
  user: Record<string, unknown>,
  viewerId?: string | null
): Record<string, unknown> {
  const isOwner = !!viewerId && String(user._id) === viewerId;
  const profile: Record<string, unknown> = {};
  for (const field of PUBLIC_PROFILE_FIELDS) {
    if (field !== "dob" && user[field] !== undefined) profile[field] = user[field];
  }
  const dob = publicBirthday(user.dob, isOwner);
  if (dob) profile.dob = dob;
  return profile;
}
