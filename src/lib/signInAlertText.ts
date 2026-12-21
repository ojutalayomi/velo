import { methodLabel } from "@/lib/sessionDisplay";
import { locationLabel, type SessionOrigin, type SignInMethod } from "@/lib/sessionMeta";

/** "21 Dec 2026, 14:03 UTC": the server's clock, so it names its zone. */
export function alertTime(at: Date): string {
  const date = at.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  const time = at.toLocaleTimeString("en", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "UTC" });
  return `${date}, ${time} UTC`;
}

/** The two sentences of the sign-in alert: what happened, and where from. */
export function signInAlertText(info: { at: Date; device: string; origin?: SessionOrigin; method?: SignInMethod }): { message: string; details: string } {
  const place = locationLabel(info.origin?.location);
  const method = methodLabel(info.method);
  const where = [place, info.origin?.ip && `IP ${info.origin.ip}`].filter(Boolean).join(" · ");
  return {
    message: `Someone signed in to your OyaGist account on ${alertTime(info.at)}.`,
    details: [`Device: ${info.device}`, method && `Signed in with: ${method}`, where && `Where: ${where}`].filter(Boolean).join(". ") +
      ". If this was you, there is nothing to do. If not, change your password now; that signs out every device.",
  };
}
