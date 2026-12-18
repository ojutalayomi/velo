/** Where the account screens point at each other, carrying `backto` (where the visitor was heading). */
export function accountLinks(backTo: string | null | undefined) {
  const query = backTo ? `?backto=${encodeURIComponent(backTo)}` : "";
  return {
    welcome: `/accounts${query}`,
    login: `/accounts/login${query}`,
    signup: `/accounts/signup${query}`,
  };
}

/**
 * Whether a signed-out visitor should meet the welcome screen (/accounts) before the login form:
 * phones do. Anything else, including a request with no user agent, goes to the form.
 */
export function prefersWelcome(userAgent: string | null | undefined): boolean {
  return /iPhone|iPod|Android.+Mobile|Mobi/i.test(userAgent ?? "");
}

/** On the account screens (/accounts, /accounts/login...) the page itself is the way to sign in. */
export function isAccountsPath(pathname: string | null | undefined): boolean {
  return pathname === "/accounts" || (pathname ?? "").startsWith("/accounts/");
}
