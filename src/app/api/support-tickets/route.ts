import { ObjectId } from "mongodb";
import { NextResponse } from "next/server";

import { getSessionUserId } from "@/lib/auth";
import { sendEmail } from "@/lib/email";
import { MongoDBClient } from "@/lib/mongodb";
import { parseTicket, TICKETS_PER_DAY } from "@/lib/supportTicket";

const SUPPORT_INBOX = process.env.SUPPORT_EMAIL || "support@oyagist.app";

export async function POST(request: Request) {
  const userId = await getSessionUserId();
  if (!userId) return NextResponse.json({ message: "Unauthorized" }, { status: 401 });

  const parsed = parseTicket(await request.json().catch(() => null));
  if (!parsed.ok) return NextResponse.json({ message: parsed.message }, { status: 400 });

  const db = await new MongoDBClient().init();
  const tickets = db.supportTickets();
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
  if ((await tickets.countDocuments({ userId, createdAt: { $gte: since } })) >= TICKETS_PER_DAY) {
    return NextResponse.json(
      { message: "You've sent a lot of tickets today. Please try again tomorrow." },
      { status: 429 }
    );
  }

  const { insertedId } = await tickets.insertOne({
    userId,
    ...parsed.ticket,
    status: "open",
    createdAt: new Date(),
  });
  const reference = insertedId.toString().slice(-6).toUpperCase();

  // Best effort: the ticket is saved even if the email can't be sent.
  try {
    const user = await db.users().findOne({ _id: new ObjectId(userId) }, { projection: { email: 1, username: 1 } });
    await sendEmail({
      to: SUPPORT_INBOX,
      ...(user?.email ? { replyTo: String(user.email) } : {}),
      subject: `[Ticket ${reference}] [${parsed.ticket.priority}] ${parsed.ticket.subject}`,
      text: `From: ${user?.username ?? userId}\n\n${parsed.ticket.description}`,
    });
  } catch {
    /* the ticket is still stored */
  }

  return NextResponse.json({ reference }, { status: 201 });
}
