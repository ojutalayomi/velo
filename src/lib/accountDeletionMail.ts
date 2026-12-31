import { emailLogoUrl, generateEmailHtml, sendEmail } from "@/lib/email";
import { alertTime } from "@/lib/signInAlertText";

type Person = { firstname?: string; lastname?: string };

async function send(to: string, who: Person, subject: string, text: { heading: string; message: string; message1?: string }, button?: { link: string; label: string }) {
  await sendEmail({
    to,
    subject,
    html: generateEmailHtml({
      subject,
      ...text,
      firstname: who.firstname,
      lastname: who.lastname,
      display: button ? "block" : "none",
      imageAlt: "OyaGist",
      imageSrc: emailLogoUrl(),
      link: button?.link ?? "",
      Click: button?.label ?? "",
    }),
  });
}

/** The code that proves an account without a password is theirs. */
export const deletionCodeMail = (to: string, who: Person, code: string) =>
  send(to, who, "Your code to delete your OyaGist account", {
    heading: `Your code is ${code}`,
    message: "Enter it in OyaGist to confirm that you want to delete your account. It works for 10 minutes.",
    message1: "If you did not ask for this, someone may be using your account: do not share the code, and sign out of your other devices.",
  });

/** The account will go, when, and how to stop it. */
export const deletionScheduledMail = (to: string, who: Person, deleteAt: Date, keepLink: string) =>
  send(
    to,
    who,
    "Your OyaGist account will be deleted",
    {
      heading: "Your account will be deleted",
      message: `As you asked, your OyaGist account and what you posted will be deleted on ${alertTime(deleteAt)}. Until then you can use it as usual.`,
      message1: "Changed your mind, or it was not you? Keep the account with the button below.",
    },
    { link: keepLink, label: "Keep my account" }
  );

/** The last mail: it is done. */
export const accountDeletedMail = (to: string, who: Person) =>
  send(to, who, "Your OyaGist account was deleted", {
    heading: "Your account was deleted",
    message: "Your OyaGist account and what you posted are gone, and this address is free to use for a new account.",
    message1: "Messages you sent stay in the other person's chats, shown as from a deleted user.",
  });
