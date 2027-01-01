import { ObjectId } from "mongodb";
import { NextRequest, NextResponse } from "next/server";

import { verifyTokenIgnoringSuspension } from "@/lib/auth";
import { MongoDBClient } from "@/lib/mongodb";
import { teamAccess } from "@/lib/teamAccessState";
import { accountNames } from "@/lib/verificationRules";

interface Payload {
  _id: ObjectId;
  by?: string;
  exp: number;
}

export async function GET(request: NextRequest) {
  const token = request.cookies.get("velo_12")?.value;

  if (!token) {
    return NextResponse.json({ message: "login" }, { status: 401 });
  }

  try {
    const payload = (await verifyTokenIgnoringSuspension(token)) as unknown as Payload;

    const db = await new MongoDBClient().init();

    const userCollection = db.users();
    const user = await userCollection.findOne(
      { _id: new ObjectId(payload._id) },
      {
        projection: {
          _id: 1,
          firstname: 1,
          lastname: 1,
          name: 1,
          email: 1,
          username: 1,
          coverPhoto: 1,
          displayPicture: 1,
          verified: 1,
          userId: 1,
          role: 1,
          suspended: 1,
          bio: 1,
          location: 1,
          website: 1,
          dob: 1,
          isPrivate: 1,
          theme: 1,
          bottomBar: 1,
          usernameChangedAt: 1,
          isEmailConfirmed: 1,
          accountType: 1,
        },
      }
    );

    if (!user) {
      return NextResponse.json({ error: "User not found" }, { status: 404 });
    }

    if (user.suspended) {
      return NextResponse.json(
        { error: "Account suspended", code: "suspended" },
        { status: 403, headers: { "Cache-Control": "no-store" } }
      );
    }

    // Only an explicit `false` is unconfirmed; accounts created before this
    // flag existed have no value and stay allowed.
    if (user.isEmailConfirmed === false) {
      return NextResponse.json(
        { error: "Email not confirmed", code: "email_unconfirmed", email: user.email },
        { status: 403 }
      );
    }

    if (payload.by) {
      const [access, member] = await Promise.all([
        teamAccess(String(payload._id), payload.by, { fresh: true }),
        userCollection.findOne({ _id: new ObjectId(payload.by) }, { projection: { name: 1, firstname: 1, lastname: 1, username: 1 } }),
      ]);
      if (!access || !member) return NextResponse.json({ message: "login" }, { status: 401 });
      // The address the organization signs in with is the owner's business.
      return NextResponse.json({ ...user, email: "", role: undefined, team: { ...access, member: accountNames(member) } });
    }

    return NextResponse.json(user);
  } catch (error) {
    return NextResponse.json({ error: "Invalid token" }, { status: 401 });
  }
}
