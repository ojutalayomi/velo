/**
 * The shape of a sign-up request. Types only: every field the route uses must be a plain string.
 * A JSON body can carry objects such as `{"$ne": null}`; dropped into a database query they match
 * other people's accounts, and stored as a username they corrupt the record.
 */

export type SignupInput = {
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

export function parseSignupBody(body: unknown): SignupInput | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const { firstname, lastname, email, username, password, displayPicture } = body as Record<string, unknown>;

  if (typeof email !== "string" || !email || email.length > MAX_EMAIL) return null;
  if (typeof username !== "string" || !username || username.length > MAX_USERNAME) return null;
  if (typeof password !== "string" || !password || password.length > MAX_PASSWORD) return null;
  if (typeof firstname !== "string" || firstname.length > MAX_NAME) return null;
  if (typeof lastname !== "string" || lastname.length > MAX_NAME) return null;
  if (displayPicture !== undefined && displayPicture !== null && (typeof displayPicture !== "string" || displayPicture.length > MAX_PICTURE)) {
    return null;
  }

  return { firstname, lastname, email, username, password, displayPicture: displayPicture ?? "" };
}
