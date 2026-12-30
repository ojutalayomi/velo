/**
 * How long a caption may be. An admin sets both numbers (`Site_Settings.postLimits`); these are the
 * defaults and the rules for a valid pair. Mirrored in `velo/src/lib/postLimits.ts` and
 * `velo-socket/src/lib/postLimits.ts` (keep in step). Pure: no database here.
 */
export type PostLimits = { standard: number; verified: number };

export const DEFAULT_POST_LIMITS: PostLimits = { standard: 1000, verified: 10_000 };
export const MIN_CAPTION_LIMIT = 100;
export const MAX_CAPTION_LIMIT = 25_000;

const isLimit = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= MIN_CAPTION_LIMIT && value <= MAX_CAPTION_LIMIT;

/** Why this pair can't be used, or null when it can. */
export function postLimitsProblem(input: unknown): string | null {
  const { standard, verified } = (input ?? {}) as Partial<PostLimits>;
  if (!isLimit(standard) || !isLimit(verified)) {
    return `Each limit must be a whole number from ${MIN_CAPTION_LIMIT} to ${MAX_CAPTION_LIMIT}.`;
  }
  if (verified < standard) return "The limit for verified people can't be lower than the one for everyone else.";
  return null;
}

/** The stored pair, or the defaults when nothing valid is stored. */
export function readPostLimits(stored: unknown): PostLimits {
  if (postLimitsProblem(stored)) return DEFAULT_POST_LIMITS;
  const { standard, verified } = stored as PostLimits;
  return { standard, verified };
}

export function captionLimitFor(verified: unknown, limits: PostLimits): number {
  return verified === true ? limits.verified : limits.standard;
}
