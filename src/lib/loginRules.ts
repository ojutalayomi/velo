/** What a sign-in request must look like before it touches the database. */

export const MAX_IDENTIFIER_LENGTH = 254;
// bcrypt only reads the first 72 bytes; the cap keeps a huge body from costing anything.
export const MAX_PASSWORD_LENGTH = 256;

export type LoginInput = { identifier: string; password: string };

/**
 * Both fields must be plain strings. A JSON body can carry objects such as `{"$regex": "^a"}`, and
 * handed to a query they would match accounts instead of naming one.
 */
export function parseLoginBody(body: unknown): LoginInput | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const { UsernameOrEmail, password } = body as Record<string, unknown>;
  if (typeof UsernameOrEmail !== "string" || typeof password !== "string") return null;
  const identifier = UsernameOrEmail.trim();
  if (!identifier || identifier.length > MAX_IDENTIFIER_LENGTH) return null;
  if (!password || password.length > MAX_PASSWORD_LENGTH) return null;
  return { identifier, password };
}
