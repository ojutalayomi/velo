/**
 * One spelling per address. Mail providers ignore case, so `Ada@x.com` and `ada@x.com` are one
 * inbox; stored and compared as written they would be two accounts (or a sign-in that "fails").
 * Only case and surrounding space are folded: dots and `+tags` are left alone, since not every
 * provider treats them as the same.
 */
export const normalizeEmail = (email: string): string => email.trim().toLowerCase();

/**
 * Looks an address up whatever case it was stored in (accounts made before addresses were
 * normalized). Pairs with the `email_ci_unique` index from `npm run migrate:emails`, which makes
 * the lookup use an index and makes two accounts with one address impossible.
 */
export const EMAIL_COLLATION = { locale: "en", strength: 2 } as const;
export const EMAIL_INDEX_NAME = "email_ci_unique";
