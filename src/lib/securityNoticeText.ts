import { alertTime } from "@/lib/signInAlertText";
import { locationLabel, type SessionOrigin } from "@/lib/sessionMeta";

/** The account changes we email about. */
export type SecurityNoticeKind =
  | "password_changed"
  | "two_factor_enabled"
  | "two_factor_disabled"
  | "recovery_codes_regenerated"
  | "passkey_added"
  | "passkey_removed"
  | "sessions_ended";

const COPY: Record<SecurityNoticeKind, { heading: string; what: string }> = {
  password_changed: { heading: "Your password was changed", what: "The password for your OyaGist account was changed" },
  two_factor_enabled: { heading: "Two-factor sign-in is on", what: "Two-factor authentication was turned on for your OyaGist account" },
  two_factor_disabled: { heading: "Two-factor sign-in was turned off", what: "Two-factor authentication was turned off for your OyaGist account" },
  recovery_codes_regenerated: { heading: "New recovery codes", what: "New two-factor recovery codes were created for your OyaGist account, and the old ones stopped working" },
  passkey_added: { heading: "A passkey was added", what: "A passkey was added to your OyaGist account" },
  passkey_removed: { heading: "A passkey was removed", what: "A passkey was removed from your OyaGist account" },
  sessions_ended: { heading: "Signed out of other devices", what: "Every other device was signed out of your OyaGist account" },
};

/** Subject, heading and the two sentences of a security notice. Pure, so it can be tested. */
export function securityNoticeText(
  kind: SecurityNoticeKind,
  info: { at: Date; device?: string; origin?: SessionOrigin }
): { subject: string; heading: string; message: string; details: string } {
  const { heading, what } = COPY[kind];
  const place = locationLabel(info.origin?.location);
  const where = [place, info.origin?.ip && `IP ${info.origin.ip}`].filter(Boolean).join(" · ");
  const facts = [info.device && `Device: ${info.device}`, where && `Where: ${where}`].filter(Boolean).join(". ");
  return {
    subject: `${heading} - OyaGist`,
    heading,
    message: `${what} on ${alertTime(info.at)}.`,
    details:
      (facts ? `${facts}. ` : "") +
      "If this was you, there is nothing to do. If not, reset your password now; that signs out every device.",
  };
}
