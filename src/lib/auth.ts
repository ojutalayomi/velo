import { ObjectId } from "bson";
import { jwtVerify, SignJWT } from "jose";
import { cookies, headers } from "next/headers";
import { AuthOptions as NextAuthOptions, User, Account, Profile } from "next-auth";
import { AdapterUser } from "next-auth/adapters";
import GoogleProvider from "next-auth/providers/google";
import { v4 as uuidv4 } from "uuid";

import { EMAIL_COLLATION, normalizeEmail } from "@/lib/emailRules";
import { isTrustedOAuthProfile } from "@/lib/oauthProfile";
import { MongoDBClient } from "@/lib/mongodb";
import { originFromHeaders } from "@/lib/sessionOrigin";
import { sendSignInAlert } from "@/lib/signInAlert";
import { isSessionActive, sessionKey } from "@/lib/sessions";
import { isUserSuspended } from "@/lib/suspension";

import { SocialMediaUser, UserSchema } from "./class/User";
import { AccountType } from "./types/user";

/**
 * Checks the signature, the expiry and that the session has not been ended (signed out, removed
 * as a device, password reset, suspended). Use `verifyToken` unless a suspended user must be told why.
 */
export async function verifyTokenIgnoringSuspension(token: string) {
  try {
    const secret = new TextEncoder().encode(process.env.JWT_SECRET);
    const { payload } = await jwtVerify(token, secret);
    if (typeof payload._id !== "string" || !(await isSessionActive(token, payload._id))) return null;
    return payload;
  } catch (error) {
    console.error("Token verification error:", error);
    return null;
  }
}

/** The session payload, or null when the token is bad, expired, or belongs to a suspended account. */
export async function verifyToken(token: string) {
  const payload = await verifyTokenIgnoringSuspension(token);
  if (payload && typeof payload._id === "string" && (await isUserSuspended(payload._id))) return null;
  return payload;
}

/** Reads the `velo_12` session cookie and returns the authenticated user id. */
export async function getSessionUserId(): Promise<string | null> {
  const cookieStore = await cookies();
  const token = decodeURIComponent(cookieStore.get("velo_12")?.value || "").replace(/"/g, "");
  if (!token) return null;

  const payload = (await verifyToken(token)) as { _id?: unknown } | null;
  return typeof payload?._id === "string" && payload._id ? payload._id : null;
}

/**
 * The signed-in user and which session they are using (`sid`: the hash that identifies this
 * session's row in `Tokens`), or null when nobody is signed in.
 */
export async function getSession(): Promise<{ userId: string; sid: string } | null> {
  const cookieStore = await cookies();
  const token = decodeURIComponent(cookieStore.get("velo_12")?.value || "").replace(/"/g, "");
  if (!token) return null;

  const payload = (await verifyToken(token)) as { _id?: unknown } | null;
  return typeof payload?._id === "string" && payload._id ? { userId: payload._id, sid: sessionKey(token) } : null;
}

export const authOptions: NextAuthOptions = {
  providers: [
    GoogleProvider({
      clientId: process.env.GOOGLE_CLIENT_ID!,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET!,
    }),
  ],
  secret: process.env.NEXTAUTH_SECRET,
  pages: {
    signIn: "/accounts/login",
    error: "/auth/error",
    verifyRequest: "/auth/verify-request",
  },
  callbacks: {
    async signIn({
      user,
      account,
      profile,
    }: {
      user: User | AdapterUser;
      account: Account | null;
      profile?: Profile | undefined;
      email?: { verificationRequest?: boolean | undefined } | undefined;
      credentials?: Record<string, unknown> | undefined;
    }) {
      // The address decides which account this is, so the provider must vouch that its owner has
      // proved they control it. Without this, anyone could register someone else's address with the
      // provider (unverified) and be signed in to, or offered a link to, that person's account.
      if (!isTrustedOAuthProfile(account?.provider, user.email, profile)) {
        console.warn("OAuth sign-in refused: the provider did not verify the email address");
        return false;
      }

      try {
        const db = await new MongoDBClient().init();
        const users = db.users();
        // Extract device information
        const requestHeaders = await headers();
        const userAgent = requestHeaders.get("user-agent") || "";
        const { searchParams } = new URL((await headers()).get("referer") || "");
        const backTo = searchParams.get("backTo") || "";

        // The provider's spelling of the address may differ in case from the one we stored.
        const email = normalizeEmail(user.email as string);

        // Check if user exists
        const existingUser = new SocialMediaUser(
          (await users.findOne({ email }, { collation: EMAIL_COLLATION })) as UserSchema | null
        );

        if (!existingUser.isUserNull()) {
          // Check if user has this provider already
          const hasProvider =
            existingUser.providers &&
            Object.keys(existingUser.providers).includes(account?.provider || "");

          if (hasProvider) {
            // User already has this provider, update and proceed
            await users.updateOne(
              { _id: existingUser._id },
              {
                $set: {
                  lastLogin: new Date().toISOString(),
                  [`providers.${account?.provider}`]: {
                    id: profile?.sub,
                    lastUsed: new Date().toISOString(),
                  },
                },
              }
            );
            const origin = originFromHeaders((name) => requestHeaders.get(name));
            await existingUser.setSession(db, userAgent, "app", undefined, setCookie, { ...origin, method: "google" });
            await sendSignInAlert(existingUser, { userAgent, origin, method: "google" });
            return backTo || "/home";
          } else {
            // User doesn't have this provider yet, redirect to consent page
            // Store provider info temporarily in a token
            const secret = new TextEncoder().encode(process.env.JWT_SECRET);

            const providerConsentToken = await new SignJWT({
              email,
              provider: account?.provider,
              providerId: profile?.sub,
              backTo: backTo || "/home",
            })
              .setProtectedHeader({ alg: "HS256" })
              .setExpirationTime("15m")
              .sign(secret);

            // Redirect to consent page with token
            return `/auth/provider-consent?token=${encodeURIComponent(providerConsentToken)}`;
          }
        }

        // Create new user
        const newUser = new SocialMediaUser({
          _id: new ObjectId(),
          time: new Date().toISOString(),
          userId: uuidv4(),
          firstname: user.name?.split(" ")[0] || "",
          lastname: user.name?.split(" ")[1] || "",
          email,
          name: user.name as string,
          password: "",
          providers: {
            [account?.provider || "unknown"]: {
              id: profile?.sub,
              lastUsed: new Date().toISOString(),
            },
          },
          username: (user.name?.split(" ")[0] || "") + uuidv4().split("-")[0],
          displayPicture: user.image || "",
          isEmailConfirmed: true,
          signUpCount: 1,
          // The badge is only ever given by lib/verification.ts, after an admin approves.
          verified: false,
          followers: 0,
          following: 0,
          lastUpdate: [],
          bio: "",
          coverPhoto: "",
          dob: "",
          location: "",
          noOfUpdates: 0,
          website: "",
          lastLogin: new Date().toISOString(),
          accountType: AccountType.HUMAN,
        });

        await newUser.storeInDB(db);
        await newUser.createPersonalChatForUser(db);

        await newUser.setSession(db, userAgent, "app", undefined, setCookie, {
          ...originFromHeaders((name) => requestHeaders.get(name)),
          method: "google",
        });

        return `/accounts/signup-complete?email=${encodeURIComponent(email)}&backTo=${backTo}`;
      } catch (error) {
        const { searchParams } = new URL((await headers()).get("referer") || "");
        const backTo = searchParams.get("backTo") || "";
        console.error("Auth error:", error);
        return `/auth/error?error=DatabaseError&backTo=${backTo}`;
      }
    },

    async session({ session, user }: { session: any; user: User | AdapterUser }) {
      try {
        const db = await new MongoDBClient().init();
        const dbUser = await db
          .users()
          .findOne({ email: normalizeEmail(user.email as string) }, { collation: EMAIL_COLLATION });

        if (dbUser) {
          session.user = {
            ...session.user,
            id: dbUser.userId,
            username: dbUser.username,
            verified: dbUser.verified,
          };
        }

        return session;
      } catch (error) {
        console.error("Session error:", error);
        return session;
      }
    },
  },
};

export async function setCookie(name: string, token: string, cookieOptions: any) {
  (await cookies()).set(name, token, cookieOptions);
}
