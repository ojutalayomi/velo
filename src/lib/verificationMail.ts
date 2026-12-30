import { ObjectId } from "mongodb";

import { emailLogoUrl, generateEmailHtml, sendEmail } from "@/lib/email";
import { MongoDBClient } from "@/lib/mongodb";
import { formatPrice } from "@/lib/verificationRules";

export type VerificationMail =
  | { kind: "approved"; paid: boolean; packageName: string }
  | { kind: "rejected"; note: string }
  | { kind: "paid"; amount: number; packageName: string; expiresAt: Date | null; card?: string }
  | { kind: "ending"; packageName: string; expiresAt: Date; autoRenew?: { amount: number; card: string } }
  | { kind: "ended"; packageName: string }
  | { kind: "renewal_failed"; packageName: string; expiresAt: Date }
  | { kind: "name_approved"; name: string; badge: boolean }
  | { kind: "name_refused"; name: string; note: string }
  | { kind: "terms_changed"; packageName: string; expiresAt: Date };

const day = (date: Date) => date.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

/** Subject and words of each message. Pure, so it can be tested. */
export function verificationMailText(mail: VerificationMail): { subject: string; message: string; more?: string; button: string } {
  switch (mail.kind) {
    case "approved":
      return mail.paid
        ? { subject: "Your verification was approved", message: `You've been approved for ${mail.packageName}. Pay for it to get your badge.`, button: "Pay now" }
        : { subject: "You're verified on OyaGist", message: `You've been approved for ${mail.packageName}, and your badge is on your profile now.`, button: "See your verification" };
    case "rejected":
      return {
        subject: "Your verification application",
        message: "We looked at your application and can't verify your account right now.",
        more: `${mail.note ? `Note from the reviewer: ${mail.note} ` : ""}You can apply again in 7 days.`,
        button: "See details",
      };
    case "paid":
      return {
        subject: "Payment received: you're verified",
        message: `We received ${formatPrice(mail.amount)} for ${mail.packageName}.${mail.expiresAt ? ` Your badge lasts until ${day(mail.expiresAt)}.` : ""}`,
        more: mail.card ? `It renews automatically with ${mail.card}. You can turn that off any time.` : undefined,
        button: "See your verification",
      };
    case "ending":
      return mail.autoRenew
        ? {
            subject: "Your verification renews soon",
            message: `${mail.packageName} runs until ${day(mail.expiresAt)}. We'll charge ${formatPrice(mail.autoRenew.amount)} to ${mail.autoRenew.card} in the last day before it ends.`,
            more: "To stop it, turn off automatic renewal before then.",
            button: "Manage renewal",
          }
        : {
            subject: "Your verification ends soon",
            message: `${mail.packageName} ends on ${day(mail.expiresAt)}. Renew it to keep your badge.`,
            button: "Renew",
          };
    case "ended":
      return { subject: "Your verification has ended", message: `${mail.packageName} has ended and your badge was removed. You can renew it without applying again.`, button: "Renew" };
    case "renewal_failed":
      return {
        subject: "We couldn't renew your verification",
        message: `The card for ${mail.packageName} was declined. We'll try again before it ends on ${day(mail.expiresAt)}.`,
        more: "You can also pay yourself now, with a card, bank transfer or USSD.",
        button: "Pay now",
      };
    case "name_approved":
      return {
        subject: "Your new name was approved",
        message: `We approved your new name, ${mail.name}.${mail.badge ? " Your badge is back on your profile." : ""}`,
        button: "See your verification",
      };
    case "name_refused":
      return {
        subject: "Your new name wasn't approved",
        message: `We can't verify your account under the name ${mail.name}, so your badge stays hidden.`,
        more: `${mail.note ? `Note from the reviewer: ${mail.note} ` : ""}Change back to your approved name and username to get it back at once, or choose another name and we'll look at it.`,
        button: "See details",
      };
    case "terms_changed":
      return {
        subject: "Your verification won't renew automatically",
        message: `The price or length of ${mail.packageName} changed, so we won't charge your card. It ends on ${day(mail.expiresAt)}.`,
        more: "To keep your badge, renew it at the new price.",
        button: "See the new price",
      };
  }
}

/** Emails the account's owner. A mail failure is logged and never undoes what already happened. */
export async function sendVerificationMail(userId: string, mail: VerificationMail): Promise<void> {
  try {
    if (!ObjectId.isValid(userId)) return;
    const db = await new MongoDBClient().init();
    const user = await db
      .users()
      .findOne({ _id: new ObjectId(userId) }, { projection: { email: 1, firstname: 1, lastname: 1 } });
    if (!user?.email) return;
    const { subject, message, more, button } = verificationMailText(mail);
    const base = (process.env.NEXT_PUBLIC_BASE_URL || "https://oyagist.app").replace(/\/+$/, "");
    await sendEmail({
      to: user.email,
      subject,
      html: generateEmailHtml({
        subject,
        heading: subject,
        message,
        message1: more,
        firstname: user.firstname,
        lastname: user.lastname,
        display: "block",
        link: `${base}/account/verification`,
        Click: button,
        imageAlt: "OyaGist",
        imageSrc: emailLogoUrl(),
      }),
    });
  } catch (error) {
    console.error("Could not send a verification email:", error);
  }
}
