import { UAParser } from "ua-parser-js";

import { generateEmailHtml, sendEmail } from "@/lib/email";
import { deviceTitle } from "@/lib/sessionDisplay";
import type { SessionOrigin, SignInMethod } from "@/lib/sessionMeta";
import { signInAlertText } from "@/lib/signInAlertText";
import { getPrivacySettings } from "@/lib/userPrivacy";

/**
 * Tells the owner someone signed in, unless they switched "Login alerts" off. A failure to send is
 * logged and swallowed: the person has already signed in, and a mail outage must not turn that into an error.
 */
export async function sendSignInAlert(
  user: { _id: unknown; email: string; firstname?: string; lastname?: string },
  info: { userAgent?: string; origin?: SessionOrigin; method?: SignInMethod; at?: Date }
): Promise<void> {
  try {
    if (!(await getPrivacySettings(String(user._id))).loginAlerts) return;
    const { message, details } = signInAlertText({
      at: info.at ?? new Date(),
      device: deviceTitle(new UAParser(info.userAgent || "").getResult()),
      origin: info.origin,
      method: info.method,
    });
    const base = process.env.NEXT_PUBLIC_BASE_URL || "https://oyagist.app";
    await sendEmail({
      to: user.email,
      subject: "New sign-in to your OyaGist account",
      html: generateEmailHtml({
        subject: "New sign-in to your OyaGist account",
        heading: "New sign-in",
        message,
        message1: details,
        firstname: user.firstname,
        lastname: user.lastname,
        display: "block",
        link: `${base}/accounts/forgot-password`,
        Click: "This wasn't me",
        imageAlt: "Sign-in notice",
        imageSrc: "https://ojutalayomi.github.io/feetbook/FeetBook/public/images/icon-success.png",
      }),
    });
  } catch (error) {
    console.error("Could not send the sign-in alert:", error);
  }
}
