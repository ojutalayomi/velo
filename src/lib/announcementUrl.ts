const UNSAFE_URL_CHARS = /[\\\u0000-\u001f\u007f\s]/;

/** A link an announcement may carry: an app path or an https URL, with no backslashes, spaces or control characters (browsers treat "/\host" as "//host"). */
export const isSafeUrl = (u: string) =>
  !UNSAFE_URL_CHARS.test(u) && ((u.startsWith("/") && !u.startsWith("//")) || /^https:\/\//i.test(u));
