import bcrypt from "bcrypt";
import { ObjectId } from "mongodb";
import { headers } from "next/headers";
import { after, NextRequest, NextResponse } from "next/server";

import { clientAddress, consumeThrottles, emailChangeThrottleRules } from "@/lib/authThrottle";
import { accountExistsEmail } from "@/lib/email";
import {
  applyDueEmailChanges,
  dropPendingEmailChange,
  emailInUse,
  isEmailChangeAllowed,
  pendingEmailChange,
  startEmailChange,
} from "@/lib/emailChange";
import { emailChangeConfirmMail, emailChangeRequestedMail } from "@/lib/emailChangeMail";
import { EMAIL_CHANGES_OFF_MESSAGE, emailChangeBlocker, validateNewEmail } from "@/lib/emailChangeRules";
import { MongoDBClient } from "@/lib/mongodb";
import { siteUrl } from "@/lib/siteUrl";
import { isTwoFactorEnabled, verifySecondFactor } from "@/lib/twoFactor";
import { noStore, readBody, requireUser } from "@/lib/twoFactorRoute";

/** What the settings page needs: may this person change their email, and is a change waiting? */
export async function GET() {
  const auth = await requireUser();
  if ("response" in auth) return auth.response;
  try {
    await applyDueEmailChanges({ userId: auth.userId }); // a hold that ended while they were away
    const db = await new MongoDBClient().init();
    const user = ObjectId.isValid(auth.userId)
      ? await db.users().findOne({ _id: new ObjectId(auth.userId) }, { projection: { password: 1, providers: 1 } })
      : null;
    if (!user) return NextResponse.json({ message: "User not found" }, { status: 404 });
    const [allowed, twoFactor, pending] = await Promise.all([
      isEmailChangeAllowed(),
      isTwoFactorEnabled(auth.userId).catch(() => false),
      pendingEmailChange(auth.userId),
    ]);
    return NextResponse.json(
      { data: { allowed, blocker: emailChangeBlocker(user), twoFactor, pending } },
      { headers: noStore }
    );
  } catch (error) {
    console.error("Email change status error:", error);
    return NextResponse.json({ message: "Internal Server Error" }, { status: 500 });
  }
}

/**
 * Ask to change the email address: POST { newEmail, password, code? }
 * Needs the password (and a current code when two-factor is on). Nothing changes yet: a link goes to
 * the new address, and a notice with a cancel link goes to the old one. The answer is the same
 * whether or not the new address already has an account.
 */
export async function POST(request: NextRequest) {
  const auth = await requireUser();
  if ("response" in auth) return auth.response;
  try {
    if (!(await isEmailChangeAllowed())) {
      return NextResponse.json({ message: EMAIL_CHANGES_OFF_MESSAGE, code: "email_change_off" }, { status: 403 });
    }

    const db = await new MongoDBClient().init();
    const user = ObjectId.isValid(auth.userId)
      ? await db.users().findOne({ _id: new ObjectId(auth.userId) })
      : null;
    if (!user) return NextResponse.json({ message: "User not found" }, { status: 404 });

    const blocker = emailChangeBlocker(user);
    if (blocker) return NextResponse.json({ message: blocker }, { status: 409 });

    const body = await readBody(request);
    const checked = validateNewEmail(body.newEmail, user.email);
    if (!checked.ok) return NextResponse.json({ message: checked.message }, { status: 400 });

    // Every try counts, right or wrong, before the password is looked at.
    const throttle = await consumeThrottles(
      await db.getDb(),
      emailChangeThrottleRules(auth.userId, clientAddress(Object.fromEntries(request.headers)))
    );
    if (!throttle.allowed) {
      return NextResponse.json(
        { message: "Too many attempts. Please try again later." },
        { status: 429, headers: { "Retry-After": String(throttle.retryAfterSeconds) } }
      );
    }

    const password = typeof body.password === "string" && body.password.length <= 256 ? body.password : "";
    if (!password || !(await bcrypt.compare(password, user.password))) {
      return NextResponse.json({ message: "That password isn't right." }, { status: 400 });
    }
    if (await isTwoFactorEnabled(auth.userId)) {
      if (!(await verifySecondFactor(auth.userId, body.code)).ok) {
        return NextResponse.json({ message: "That code isn't right." }, { status: 400 });
      }
    }

    const base = siteUrl(await headers());
    const newEmail = checked.email;
    const send = (job: () => Promise<unknown>) =>
      after(async () => {
        try {
          await job();
        } catch (error) {
          console.error("Failed to send an email-change email:", error);
        }
      });

    const taken = await emailInUse(newEmail);
    if (taken) {
      // Same answer as a free address; the owner of that address hears about it instead.
      send(() => accountExistsEmail(newEmail, taken.firstname ?? "", taken.lastname ?? "", base + "accounts/login"));
      return NextResponse.json({ data: { pending: { newEmail, held: false, expiresAt: Date.now() + 60 * 60 * 1000 } } });
    }

    const { confirmSecret, cancelSecret, expiresAt } = await startEmailChange(auth.userId, newEmail);
    send(() => emailChangeConfirmMail(newEmail, user, `${base}accounts/confirm-email-change?token=${confirmSecret}`));
    send(() => emailChangeRequestedMail(user.email, user, newEmail, `${base}accounts/cancel-email-change?token=${cancelSecret}`));
    return NextResponse.json({ data: { pending: { newEmail, held: false, expiresAt } } });
  } catch (error) {
    console.error("Email change request error:", error);
    return NextResponse.json({ message: "Internal Server Error" }, { status: 500 });
  }
}

/** The owner withdraws a waiting request. */
export async function DELETE() {
  const auth = await requireUser();
  if ("response" in auth) return auth.response;
  try {
    await dropPendingEmailChange(auth.userId);
    return NextResponse.json({ data: { pending: null } });
  } catch (error) {
    console.error("Email change cancel error:", error);
    return NextResponse.json({ message: "Internal Server Error" }, { status: 500 });
  }
}
