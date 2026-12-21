import { emailLogoUrl, generateEmailHtml, sendEmail } from "@/lib/email";
import { maskEmail } from "@/lib/emailChangeRules";
import { alertTime } from "@/lib/signInAlertText";

type Person = { firstname?: string; lastname?: string };

/** To the NEW address: the link that makes it the account's email. */
export async function emailChangeConfirmMail(to: string, who: Person, link: string): Promise<void> {
  const subject = "Confirm your new OyaGist email address";
  await sendEmail({
    to,
    subject,
    html: generateEmailHtml({
      subject,
      heading: "Confirm your new email",
      message:
        "Someone asked to use this address as the email for an OyaGist account. The link works once and expires in 1 hour. Once you confirm, the change takes effect 24 hours later, and then you sign in with this address. If it was not you, ignore this email: nothing changes.",
      firstname: who.firstname,
      lastname: who.lastname,
      display: "block",
      imageAlt: "Confirm email",
      imageSrc: emailLogoUrl(),
      link,
      Click: "Confirm new email",
    }),
  });
}

/** To the OLD address: a change was asked for, and here is how to stop it. */
export async function emailChangeRequestedMail(
  to: string,
  who: Person,
  newEmail: string,
  cancelLink: string,
  at: Date = new Date()
): Promise<void> {
  const subject = "Email change requested on your OyaGist account";
  await sendEmail({
    to,
    subject,
    html: generateEmailHtml({
      subject,
      heading: "Email change requested",
      message: `On ${alertTime(at)} someone asked to change the email on your OyaGist account to ${maskEmail(newEmail)}. Nothing changes until that address confirms, and then not for 24 hours.`,
      message1: "If this was you, there is nothing to do. If not, cancel it now and change your password.",
      firstname: who.firstname,
      lastname: who.lastname,
      display: "block",
      imageAlt: "Security notice",
      imageSrc: emailLogoUrl(),
      link: cancelLink,
      Click: "Cancel this change",
    }),
  });
}

/** To the OLD address when the new one has confirmed: the change is on hold, and can still be stopped. */
export async function emailChangeHeldMail(to: string, who: Person, newEmail: string, applyAt: number, cancelLink: string, at: Date = new Date()): Promise<void> {
  const subject = "Your OyaGist email will change in 24 hours";
  await sendEmail({
    to,
    subject,
    html: generateEmailHtml({
      subject,
      heading: "Your email will change",
      message: `On ${alertTime(at)} ${maskEmail(newEmail)} confirmed the change. The email on your OyaGist account will change on ${alertTime(new Date(applyAt))}. Until then you can keep signing in with this address.`,
      message1: "If this was not you, cancel it now and change your password.",
      firstname: who.firstname,
      lastname: who.lastname,
      display: "block",
      imageAlt: "Security notice",
      imageSrc: emailLogoUrl(),
      link: cancelLink,
      Click: "Cancel this change",
    }),
  });
}

/** To the OLD address, after the fact: the account now uses a different address. */
export async function emailChangedMail(to: string, who: Person, newEmail: string, supportLink: string, at: Date = new Date()): Promise<void> {
  const subject = "Your OyaGist email address was changed";
  await sendEmail({
    to,
    subject,
    html: generateEmailHtml({
      subject,
      heading: "Your email was changed",
      message: `On ${alertTime(at)} the email on your OyaGist account was changed to ${maskEmail(newEmail)}. You can no longer sign in with this address, and every device was signed out.`,
      message1: "If this was not you, contact support right away.",
      firstname: who.firstname,
      lastname: who.lastname,
      display: "block",
      imageAlt: "Security notice",
      imageSrc: emailLogoUrl(),
      link: supportLink,
      Click: "Contact support",
    }),
  });
}
