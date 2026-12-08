import { randomBytes } from "node:crypto";

import bcrypt from "bcrypt";
import type { NextApiRequest, NextApiResponse } from "next";
import nodemailer from "nodemailer";

import { SocialMediaUser } from "@/lib/class/User";
import { clientAddress, consumeThrottles, loginThrottleRules } from "@/lib/authThrottle";
import { generateEmailHtml } from "@/lib/email";
import { isLoadTestMode } from "@/lib/loadTest";
import { parseLoginBody } from "@/lib/loginRules";
import { EMAIL_COLLATION, normalizeEmail } from "@/lib/emailRules";
import { MongoDBClient } from "@/lib/mongodb";
import { AccountSuspendedError, SUSPENDED_MESSAGE } from "@/lib/suspension";
import { timeFormatter } from "@/templates/PostProps";

const transporter = nodemailer.createTransport({
  host: "smtp.gmail.com",
  port: 465,
  secure: true,
  service: "gmail",
  auth: {
    user: process.env.EMAIL_USER,
    pass: process.env.EMAIL_PASS,
  },
});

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

    // const following = (await db.followers().find({ followerId: user._id.toString() }).toArray()).length;

    const time = new Date().toLocaleString();
    const formattedDate = timeFormatter(time);

    await collection.updateOne({ _id: user._id }, { $set: { lastLogin: formattedDate } });

    await user.setSession(db, req.headers["user-agent"], "page", res);

    // Answer first, so signing in never waits on Gmail. The handler still awaits the email below,
    // so the function stays alive until it is sent; a failed email no longer fails the sign-in.
    res.status(200).json(user.getClientSafeData());

    if (!isLoadTestMode()) {
      try {
        await sendSignInEmail(user.email, user.firstname, user.lastname, time);
      } catch (error) {
        console.error("Failed to send sign-in email:", error);
      }
    }
  } catch (error) {
    if (error instanceof AccountSuspendedError) {
      return res.status(403).json({ error: SUSPENDED_MESSAGE, code: "suspended" });
    }
    console.error("An error occurred:", error);
    res.status(500).json({ error: "Internal Server Error" });
  }
}

const sendSignInEmail = async (
  email: string,
  firstname: string,
  lastname: string,
  time: string
) => {
  // send mail with defined transport object
  const info = await transporter.sendMail({
    from: '"Velo App" noreply@ayocodex.site', // sender address
    to: email, // list of receivers
    subject: "Sign-in Successful", // Subject line
    html: generateEmailHtml({
      subject: "Sign-in Successful",
      heading: "You have successfully signed in to Velo App!",
      message: `I hope you enjoy your time on our app. You signed in at ${time}.`,
      firstname,
      lastname,
      display: "none",
      imageAlt: "Success Image",
      imageSrc: "https://ojutalayomi.github.io/feetbook/FeetBook/public/images/icon-success.png",
    }),
  });

  console.log("Message sent: %s", info.messageId);
};
