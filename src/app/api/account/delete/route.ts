import bcrypt from "bcrypt";
import { ObjectId } from "mongodb";
import { headers } from "next/headers";
import { after, NextRequest, NextResponse } from "next/server";

import { keepAccount, pendingDeletion, requestDeletion, spendDeletionCode } from "@/lib/accountDeletion";
import { deletionScheduledMail } from "@/lib/accountDeletionMail";
import { deletionBlocker, deletionProof } from "@/lib/accountDeletionRules";
import { accountDeletionThrottleRules, clientAddress, consumeThrottles } from "@/lib/authThrottle";
import { MongoDBClient } from "@/lib/mongodb";
import { siteUrl } from "@/lib/siteUrl";
import { isTwoFactorEnabled, verifySecondFactor } from "@/lib/twoFactor";
import { noStore, readBody, requireUser } from "@/lib/twoFactorRoute";
import { stopAutoRenew } from "@/lib/verification";

const failed = (what: string, error: unknown) => {
  console.error(`${what} error:`, error);
  return NextResponse.json({ message: "Internal Server Error" }, { status: 500 });
};

async function findUser(userId: string) {
  const db = await new MongoDBClient().init();
  return ObjectId.isValid(userId) ? db.users().findOne({ _id: new ObjectId(userId) }) : null;
}

/** What the settings page needs: is a deletion waiting, and how does this person confirm one? */
export async function GET() {
  const auth = await requireUser();
  if ("response" in auth) return auth.response;
  try {
    const user = await findUser(auth.userId);
    if (!user) return NextResponse.json({ message: "User not found" }, { status: 404 });
    const [deleteAt, twoFactor] = await Promise.all([pendingDeletion(auth.userId), isTwoFactorEnabled(auth.userId)]);
    return NextResponse.json(
      { data: { deleteAt, twoFactor, proof: deletionProof(user), blocker: deletionBlocker(user) } },
      { headers: noStore }
    );
  } catch (error) {
    return failed("Account deletion status", error);
  }
}

/** Ask for the account to be deleted: POST { password | emailCode, code? }. It goes 14 days later. */
export async function POST(request: NextRequest) {
  const auth = await requireUser();
  if ("response" in auth) return auth.response;
  const { userId } = auth;
  try {
    const user = await findUser(userId);
    if (!user) return NextResponse.json({ message: "User not found" }, { status: 404 });
    const blocker = deletionBlocker(user);
    if (blocker) return NextResponse.json({ message: blocker }, { status: 409 });

    // Every try counts, right or wrong, before anything is checked.
    const throttle = await consumeThrottles(
      await (await new MongoDBClient().init()).getDb(),
      accountDeletionThrottleRules("confirm", userId, clientAddress(Object.fromEntries(request.headers)))
    );
    if (!throttle.allowed) {
      return NextResponse.json(
        { message: "Too many attempts. Please try again later." },
        { status: 429, headers: { "Retry-After": String(throttle.retryAfterSeconds) } }
      );
    }

    const body = await readBody(request);
    const usesPassword = deletionProof(user) === "password";
    if (usesPassword) {
      const password = typeof body.password === "string" && body.password.length <= 256 ? body.password : "";
      if (!password || !(await bcrypt.compare(password, user.password))) {
        return NextResponse.json({ message: "That password isn't right." }, { status: 400 });
      }
    }
    if ((await isTwoFactorEnabled(userId)) && !(await verifySecondFactor(userId, body.code)).ok) {
      return NextResponse.json({ message: "That authentication code isn't right." }, { status: 400 });
    }
    // Last, because checking it spends it.
    if (!usesPassword && !(await spendDeletionCode(userId, body.emailCode))) {
      return NextResponse.json({ message: "That emailed code isn't right, or it has expired." }, { status: 400 });
    }

    const request_ = await requestDeletion(userId);
    if (!request_) return NextResponse.json({ data: { deleteAt: await pendingDeletion(userId) } }); // asked twice
    // Nobody should pay for an account that is going. It stays off if they keep the account.
    await stopAutoRenew(userId).catch((error) => console.error("Could not stop the automatic renewal:", error));

    const link = `${siteUrl(await headers())}accounts/keep-account?token=${request_.keepSecret}`;
    after(() =>
      deletionScheduledMail(user.email, user, request_.deleteAt, link).catch((error) =>
        console.error("Could not send the account-deletion email:", error)
      )
    );
    return NextResponse.json({ data: { deleteAt: request_.deleteAt } });
  } catch (error) {
    return failed("Account deletion request", error);
  }
}

/** The owner keeps the account. */
export async function DELETE() {
  const auth = await requireUser();
  if ("response" in auth) return auth.response;
  try {
    if (!(await keepAccount(auth.userId)) && (await pendingDeletion(auth.userId))) {
      return NextResponse.json({ message: "Your account is already being deleted." }, { status: 409 });
    }
    return NextResponse.json({ data: { deleteAt: null } });
  } catch (error) {
    return failed("Account deletion cancel", error);
  }
}
