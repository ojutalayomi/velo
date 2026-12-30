import { isAnnouncementLive } from "@/lib/adminFormat";
import { MongoDBClient } from "@/lib/mongodb";
import { SITE_SETTINGS_ID } from "@/lib/readOnly";

export interface AuditEntry {
  adminId: string;
  action: string;
  targetId: string;
  time: string;
}

export interface AdminOverview {
  openReports: number;
  verificationRequests: number;
  totalUsers: number;
  suspendedUsers: number;
  liveAnnouncements: number;
  hiddenTrends: number;
  recentActions: AuditEntry[];
}

/** The numbers on the admin landing page. Call only after the admin check in the layout. */
export async function getAdminOverview(): Promise<AdminOverview> {
  const db = await new MongoDBClient().init();
  const raw = await db.getDb();
  const [openReports, verificationRequests, totalUsers, suspendedUsers, announcements, hiddenTrends, recent] =
    await Promise.all([
      raw.collection("Reports").countDocuments({ status: "open" }),
      Promise.all([
        raw.collection("Verification_Requests").countDocuments({ status: "pending" }),
        raw.collection("Verifications").countDocuments({ "nameCheck.status": "waiting" }),
      ]).then(([applications, names]) => applications + names),
      db.users().estimatedDocumentCount(),
      db.users().countDocuments({ suspended: true }),
      db
        .announcements()
        .find({ active: true }, { projection: { active: 1, expiresAt: 1 } })
        .limit(200)
        .toArray(),
      db.hiddenTrends().estimatedDocumentCount(),
      raw
        .collection("Admin_Audit_Log")
        .find({}, { projection: { _id: 0, adminId: 1, action: 1, targetId: 1, time: 1 } })
        .sort({ time: -1 })
        .limit(6)
        .toArray(),
    ]);

  return {
    openReports,
    verificationRequests,
    totalUsers,
    suspendedUsers,
    liveAnnouncements: announcements.filter((a) => isAnnouncementLive(a)).length,
    hiddenTrends,
    recentActions: recent.map((r) => ({
      adminId: String(r.adminId ?? ""),
      action: String(r.action ?? ""),
      targetId: String(r.targetId ?? ""),
      time: String(r.time ?? ""),
    })),
  };
}

/** The site-wide read-only switch as the admin sees it. */
export async function getSiteReadOnly(): Promise<{ on: boolean; message: string }> {
  try {
    const db = await new MongoDBClient().init();
    const doc = await (await db.getDb()).collection("Site_Settings").findOne({ _id: SITE_SETTINGS_ID as never });
    return { on: doc?.readOnly === true, message: typeof doc?.readOnlyMessage === "string" ? doc.readOnlyMessage : "" };
  } catch (error) {
    console.error("Could not read the site settings:", error);
    return { on: false, message: "" };
  }
}

/** Whether people may change their email address (on unless an admin switched it off). */
export async function getAllowEmailChange(): Promise<boolean> {
  try {
    const db = await new MongoDBClient().init();
    const doc = await (await db.getDb()).collection("Site_Settings").findOne({ _id: SITE_SETTINGS_ID as never });
    return doc?.allowEmailChange !== false;
  } catch (error) {
    console.error("Could not read the email change setting:", error);
    return true;
  }
}
