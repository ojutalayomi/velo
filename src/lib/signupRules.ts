/**
 * The shape of a sign-up request. Types only: every field the route uses must be a plain string.
 * A JSON body can carry objects such as `{"$ne": null}`; dropped into a database query they match
 * other people's accounts, and stored as a username they corrupt the record.
 */

/** What a person may say about their account at sign-up. "bot" is never theirs to choose. */
export type SignupAccountType = "human" | "organization";

export type SignupInput = {
  /** Only what they told us: it shows nowhere on the profile until they are verified. */
  accountType: SignupAccountType;
  firstname: string;
  lastname: string;
  email: string;
  username: string;
  password: string;
  displayPicture: string;
};

const MAX_NAME = 100;
const MAX_EMAIL = 254;
const MAX_USERNAME = 50;
// bcrypt reads 72 bytes; this only stops a huge body from costing anything.
const MAX_PASSWORD = 256;
const MAX_PICTURE = 1024;

// Profile pictures and covers are only ever ones the app uploaded itself (the page uploads first).
const PROFILE_PICTURE_HOST = /^profile-display-images\.s3([.-][a-z0-9-]+)*\.amazonaws\.com$/;
const COVER_PHOTO_HOST = /^profile-banner-images\.s3([.-][a-z0-9-]+)*\.amazonaws\.com$/;

/** "" (no picture) or an https link into our profile-picture bucket. */
export function isAllowedProfilePicture(value: string): boolean {
  return isOurImage(value, PROFILE_PICTURE_HOST);
}

/** "" (no cover) or an https link into our banner bucket. */
export function isAllowedCoverPhoto(value: string): boolean {
  return isOurImage(value, COVER_PHOTO_HOST);
}

function isOurImage(value: string, hostPattern: RegExp): boolean {
  if (value === "") return true;
  // Looked at before parsing: `new URL` quietly resolves "/a/../b" and decodes nothing, so the
  // dangerous spellings are only visible in the raw text.
  if (/\s|\\|%2e|%2f|%5c|(^|\/)\.{1,2}(\/|$)/i.test(value)) return false;
  try {
    const url = new URL(value);
    return (
      url.protocol === "https:" &&
      hostPattern.test(url.hostname) &&
      !url.username &&
      !url.password &&
      !url.port &&
      !url.search &&
      !url.hash &&
      url.pathname.length > 1
    );
  } catch {
    return false;
  }
}

export function parseSignupBody(body: unknown): SignupInput | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const { accountType = "human", firstname, lastname, email, username, password, displayPicture } = body as Record<string, unknown>;

  if (accountType !== "human" && accountType !== "organization") return null;
  if (typeof email !== "string" || !email || email.length > MAX_EMAIL) return null;
  if (typeof username !== "string" || !username || username.length > MAX_USERNAME) return null;
  if (typeof password !== "string" || !password || password.length > MAX_PASSWORD) return null;
  if (typeof firstname !== "string" || firstname.length > MAX_NAME) return null;
  if (typeof lastname !== "string" || lastname.length > MAX_NAME) return null;
  if (displayPicture !== undefined && displayPicture !== null && (typeof displayPicture !== "string" || displayPicture.length > MAX_PICTURE)) {
    return null;
  }

  const rest = { email, username, password, displayPicture: displayPicture ?? "" };
  if (accountType === "organization") {
    // One name, kept whole in `firstname`.
    const name = firstname.trim().replace(/\s+/g, " ");
    return name ? { accountType, firstname: name, lastname: "", ...rest } : null;
  }
  return { accountType, firstname, lastname, ...rest };
}
