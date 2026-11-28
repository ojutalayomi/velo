import { randomBytes } from "node:crypto";

import { S3Client } from "@aws-sdk/client-s3";
import { createPresignedPost } from "@aws-sdk/s3-presigned-post";
import { NextResponse } from "next/server";

import { getSessionUserId } from "@/lib/auth";
import { createRateLimiter } from "@/lib/rateLimit";
import { planUpload } from "@/lib/uploadRules";
import { timeFormatter } from "@/lib/utils";

// Per instance and best effort (see lib/rateLimit). Signed-in users are keyed by account, the
// public signup avatar path by IP, and that one is much tighter.
const userLimiter = createRateLimiter(60, 60_000);
const anonymousLimiter = createRateLimiter(5, 60_000);

function clientIp(request: Request) {
  return request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
}

export async function POST(request: Request) {
  try {
    if (!request.headers.get("content-type")?.startsWith("application/json")) {
      return NextResponse.json({ error: "Content-Type must be application/json" }, { status: 415 });
    }

    const userId = await getSessionUserId();
    const limit = userId ? userLimiter(userId) : anonymousLimiter(clientIp(request));
    if (!limit.allowed) {
      return NextResponse.json(
        { error: "Too many requests" },
        { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } }
      );
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON format" }, { status: 400 });
    }

    const plan = planUpload(body, {
      authenticated: !!userId,
      userId: userId ?? undefined,
      datePrefix: timeFormatter(),
      random: randomBytes(8).toString("hex"),
    });
    if (!plan.ok) {
      return NextResponse.json({ error: plan.error }, { status: plan.status });
    }

    const client = new S3Client({
      region: process.env.AWS_REGION,
      credentials: {
        accessKeyId: process.env.AWS_ACCESS_KEY_ || "",
        secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY || "",
      },
    });

    const { url, fields } = await createPresignedPost(client, {
      Bucket: plan.bucket,
      Key: plan.key,
      Conditions: [["content-length-range", 1, plan.maxBytes]],
      Fields: {
        acl: "public-read",
        // Signed as an exact match: the object is served with the type we approved, nothing else.
        "Content-Type": plan.contentType,
      },
    });

    return NextResponse.json({ url, fields });
  } catch (error) {
    console.error("Upload error:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
