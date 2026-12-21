import { jwtVerify } from "jose";
import { AccountSuspendedError, SUSPENDED_MESSAGE } from "@/lib/suspension";
import { headers } from "next/headers";
import { NextRequest, NextResponse } from "next/server";

import { setCookie } from "@/lib/auth";
import { originFromHeaders } from "@/lib/sessionOrigin";
import { sendSignInAlert } from "@/lib/signInAlert";
import { clientAddress, consumeThrottles, emailLinkThrottleRules } from "@/lib/authThrottle";
import { SocialMediaUser, UserSchema } from "@/lib/class/User";
import { EMAIL_COLLATION, normalizeEmail } from "@/lib/emailRules";
import { MongoDBClient } from "@/lib/mongodb";

/** A 429 response when this address has used up its allowance, otherwise null. */
async function tooManyAttempts(request: NextRequest): Promise<NextResponse | null> {
  const db = await new MongoDBClient().init();
  const throttle = await consumeThrottles(
    await db.getDb(),
    emailLinkThrottleRules("provider-consent", clientAddress(Object.fromEntries(request.headers)))
  );
  if (throttle.allowed) return null;
  return NextResponse.json(
    { error: "Too many attempts. Please try again later." },
    { status: 429, headers: { "Retry-After": String(throttle.retryAfterSeconds) } }
  );
}

export async function GET(request: NextRequest) {
  try {
    const limited = await tooManyAttempts(request);
    if (limited) return limited;
    const searchParams = request.nextUrl.searchParams;
    const token = searchParams.get("token");

    if (!token) {
      return NextResponse.json({ error: "Token is required" }, { status: 400 });
    }

    // Verify the token
    const secret = new TextEncoder().encode(process.env.JWT_SECRET);
    const { payload } = await jwtVerify(token, secret);

    if (!payload || typeof payload !== "object") {
      return NextResponse.json({ error: "Invalid token" }, { status: 400 });
    }

    const { email, provider, providerId, backTo } = payload as {
      email?: string;
      provider?: string;
      providerId?: string;
      backTo?: string;
    };

    if (!email || !provider || !providerId) {
      return NextResponse.json({ error: "Invalid token payload" }, { status: 400 });
    }

    return NextResponse.json({
      provider,
      email,
      backTo: backTo || "/home",
    });
  } catch (error: any) {
    console.error("Provider consent verification error:", error);
    if (error.code === "ERR_JWT_EXPIRED") {
      return NextResponse.json({ error: "Token has expired" }, { status: 400 });
    }
    return NextResponse.json({ error: "Invalid or expired token" }, { status: 400 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const limited = await tooManyAttempts(request);
    if (limited) return limited;
    const body = await request.json();
    const { token } = body;

    if (!token) {
      return NextResponse.json({ error: "Token is required" }, { status: 400 });
    }

    // Verify the token
    const secret = new TextEncoder().encode(process.env.JWT_SECRET);
    const { payload } = await jwtVerify(token, secret);

    if (!payload || typeof payload !== "object") {
      return NextResponse.json({ error: "Invalid token" }, { status: 400 });
    }

    const { email, provider, providerId, backTo } = payload as {
      email?: string;
      provider?: string;
      providerId?: string;
      backTo?: string;
    };

    if (!email || !provider || !providerId) {
      return NextResponse.json({ error: "Invalid token payload" }, { status: 400 });
    }

    // Update the user's provider field
    const db = await new MongoDBClient().init();
    const users = db.users();

    const user = await users.findOne({ email: normalizeEmail(email) }, { collation: EMAIL_COLLATION });

    if (!user) {
      return NextResponse.json({ error: "User not found" }, { status: 404 });
    }

    const existingUser = new SocialMediaUser(user as UserSchema);

    // Update providers field
    const currentProviders = existingUser.providers || {};
    await users.updateOne(
      { _id: user._id },
      {
        $set: {
          lastLogin: new Date().toISOString(),
          providers: {
            ...currentProviders,
            [provider]: {
              id: providerId,
              lastUsed: new Date().toISOString(),
            },
          },
        },
      }
    );

    // Create session for the user
    const requestHeaders = await headers();
    const userAgent = requestHeaders.get("user-agent") || "";
    const origin = originFromHeaders((name) => requestHeaders.get(name));
    await existingUser.setSession(db, userAgent, "app", undefined, setCookie, { ...origin, method: "google" });
    await sendSignInAlert(existingUser, { userAgent, origin, method: "google" });

    return NextResponse.json({
      success: true,
      redirectTo: backTo || "/home",
    });
  } catch (error: any) {
    if (error instanceof AccountSuspendedError) {
      return NextResponse.json({ error: SUSPENDED_MESSAGE, code: "suspended" }, { status: 403 });
    }
    console.error("Provider consent update error:", error);
    if (error.code === "ERR_JWT_EXPIRED") {
      return NextResponse.json({ error: "Token has expired" }, { status: 400 });
    }
    return NextResponse.json(
      { error: error.message || "Failed to update provider" },
      { status: 500 }
    );
  }
}
