import { ObjectId } from "mongodb";
import { UAParser } from "ua-parser-js";

import { generateEmailHtml, sendEmail } from "@/lib/email";
import { MongoDBClient } from "@/lib/mongodb";
import { deviceTitle } from "@/lib/sessionDisplay";
import { originFromHeaders } from "@/lib/sessionOrigin";
import type { SessionOrigin } from "@/lib/sessionMeta";
import { securityNoticeText, type SecurityNoticeKind } from "@/lib/securityNoticeText";

/**
 * Emails the owner that a security setting changed (password, two-factor, passkeys, sessions).
 * Unlike the sign-in alert this has no switch: it is the only way to hear that someone else changed
 * these, and the person who did it has already finished. A failure is logged and swallowed, so a
 * mail outage never turns a change that has happened into an error.
 */
export async function sendSecurityNotice(
  userId: string,
  kind: SecurityNoticeKind,
  info: { userAgent?: string; origin?: SessionOrigin; at?: Date } = {}
): Promise<void> {
  try {
    if (!ObjectId.isValid(userId)) return;
    const db = await new MongoDBClient().init();
    const user = await db.users().findOne(
      { _id: new ObjectId(userId) },
      { projection: { email: 1, firstname: 1, lastname: 1 } }
    );
    if (!user?.email) return;

    const { subject, heading, message, details } = securityNoticeText(kind, {
      at: info.at ?? new Date(),
      device: info.userAgent ? deviceTitle(new UAParser(info.userAgent).getResult()) : undefined,
      origin: info.origin,
    });
    const base = process.env.NEXT_PUBLIC_BASE_URL || "https://oyagist.app";
    await sendEmail({
      to: user.email,
      subject,
      html: generateEmailHtml({
        subject,
        heading,
        message,
        message1: details,
        firstname: user.firstname,
        lastname: user.lastname,
        display: "block",
        link: `${base}/accounts/forgot-password`,
        Click: "This wasn't me",
        imageAlt: "Security notice",
        imageSrc: "https://ojutalayomi.github.io/feetbook/FeetBook/public/images/icon-success.png",
      }),
    });
  } catch (error) {
    console.error("Could not send the security notice:", error);
  }
}

/** The device and place a request came from, read from its headers, for the notice. */
export function requestInfo(headers: Headers, remoteAddress?: string): { userAgent: string; origin: SessionOrigin } {
  return {
    userAgent: headers.get("user-agent") || "",
    origin: originFromHeaders((name) => headers.get(name), remoteAddress),
  };
}
