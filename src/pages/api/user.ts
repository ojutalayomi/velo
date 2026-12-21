import { randomBytes } from "node:crypto";

import bcrypt from "bcrypt";
import type { NextApiRequest, NextApiResponse } from "next";

import { SocialMediaUser } from "@/lib/class/User";
import { clientAddress, consumeThrottles, loginThrottleRules } from "@/lib/authThrottle";
import { parseLoginBody } from "@/lib/loginRules";
import { originFromNodeHeaders } from "@/lib/sessionOrigin";
import { sendSignInAlert } from "@/lib/signInAlert";
import { isTwoFactorEnabled } from "@/lib/twoFactor";
import { signLoginChallenge } from "@/lib/twoFactorChallenge";
import { EMAIL_COLLATION, normalizeEmail } from "@/lib/emailRules";
import { applyDueEmailChanges } from "@/lib/emailChange";
import { MongoDBClient } from "@/lib/mongodb";
import { AccountSuspendedError, SUSPENDED_MESSAGE } from "@/lib/suspension";
import { timeFormatter } from "@/templates/PostProps";

/**
 * Compared against when no account matches, so a wrong username takes as long to answer as a wrong
 * password and the response time does not reveal which accounts exist. Same cost as signup (10).
 */
let decoyHash: string | null = null;
const getDecoyHash = () => (decoyHash ??= bcrypt.hashSync(randomBytes(16).toString("hex"), 10));

export default async function handle(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "POST") {
    return res.status(405).json({ message: "Method Not Allowed" });
  }

  const input = parseLoginBody(req.body);
  if (!input) {
    return res.status(400).json({ error: "Enter your username or email and your password" });
  }
  const { identifier, password } = input;

  try {
    const db = await new MongoDBClient().init();

    // Counted before anything is looked up, so guessing is slowed whether or not the account exists.
    const throttle = await consumeThrottles(
      await db.getDb(),
      loginThrottleRules(identifier, clientAddress(req.headers, req.socket?.remoteAddress))
    );
    if (!throttle.allowed) {
      res.setHeader("Retry-After", String(throttle.retryAfterSeconds));
      return res.status(429).json({ error: "Too many sign-in attempts. Please try again later." });
    }

    const collection = db.users();
    // An email change whose 24 hours are over takes effect before the address is looked up.
    if (identifier.includes("@")) await applyDueEmailChanges({ email: identifier });
    const user = new SocialMediaUser(
      // Usernames cannot contain "@", so the two kinds of identifier never overlap.
      (identifier.includes("@")
        ? await collection.findOne({ email: normalizeEmail(identifier) }, { collation: EMAIL_COLLATION })
        : await collection.findOne({ username: identifier })) as SocialMediaUser
    );

    // Always run one bcrypt comparison: with the real hash if there is one, with a decoy if not.
    const storedHash = !user.isUserNull() && typeof user.password === "string" ? user.password : null;
    const passwordMatch = await bcrypt.compare(password, storedHash ?? getDecoyHash());
    if (!storedHash || !passwordMatch) {
      return res.status(401).json({ error: "Invalid credentials" });
    }

    // Only someone who knows the password learns the account is waiting for confirmation.
    if (!user.isEmailConfirmed) {
      return res.status(401).json({ error: "Account not confirmed" });
    }

    // Two-factor: the password was right, but there is no session until the code is too.
    if (await isTwoFactorEnabled(String(user._id))) {
      return res.status(200).json({ twoFactorRequired: true, challenge: await signLoginChallenge(String(user._id)) });
    }

    // const following = (await db.followers().find({ followerId: user._id.toString() }).toArray()).length;

    const time = new Date().toLocaleString();
    const formattedDate = timeFormatter(time);

    await collection.updateOne({ _id: user._id }, { $set: { lastLogin: formattedDate } });

    const origin = originFromNodeHeaders(req.headers, req.socket?.remoteAddress);
    await user.setSession(db, req.headers["user-agent"], "page", res, undefined, { ...origin, method: "password" });

    await sendSignInAlert(user, { userAgent: req.headers["user-agent"], origin, method: "password" });

    res.status(200).json(user.getClientSafeData());
  } catch (error) {
    if (error instanceof AccountSuspendedError) {
      return res.status(403).json({ error: SUSPENDED_MESSAGE, code: "suspended" });
    }
    console.error("An error occurred:", error);
    res.status(500).json({ error: "Internal Server Error" });
  }
}
