import { ObjectId } from "mongodb";
import type { NextApiRequest, NextApiResponse } from "next";

import { logAdminAction, requireAdmin } from "@/lib/admin";
import { isPaystackConfigured } from "@/lib/paystack";
import { publicPackage, relabelPackage, reviewApplication, reviewNames, verificationCollections } from "@/lib/verification";
import { accountNames, parsePackage, type AccountNames } from "@/lib/verificationRules";

const PAGE_SIZE = 20;
const STATUSES = ["pending", "approved", "rejected"];

const seenNames = (value: unknown): AccountNames | null => {
  const { name, username } = (value ?? {}) as Record<string, unknown>;
  return typeof name === "string" && typeof username === "string" ? { name, username } : null;
};

/**
 * Verification for admins. GET `?status=&page=` lists applications, with every package and any
 * payment that has to be returned, and new names of verified people that wait for a look.
 * PATCH `{ id, approve, note?, seen }` decides an application, `{ nameOf: userId, ... }` a new name;
 * `seen` is the `{ name, username }` that was on the screen.
 * POST `{ package }` adds a package, PUT `{ id, package }` changes one (packages are switched off,
 * never deleted: people may still be on them).
 */
export default async function handle(req: NextApiRequest, res: NextApiResponse) {
  const admin = await requireAdmin(req, res);
  if (!admin) return;

  try {
    const all = await verificationCollections();

    if (req.method === "GET") {
      const status = STATUSES.includes(String(req.query.status)) ? String(req.query.status) : "pending";
      const page = Math.max(1, parseInt(String(req.query.page || "1"), 10) || 1);
      const filter = { status: status as "pending" };
      const [rows, total, packages, refunds, renamed] = await Promise.all([
        all.requests
          .find(filter)
          .sort({ createdAt: status === "pending" ? 1 : -1 })
          .skip((page - 1) * PAGE_SIZE)
          .limit(PAGE_SIZE)
          .toArray(),
        all.requests.countDocuments(filter),
        all.packages.find().sort({ active: -1, price: 1, _id: 1 }).toArray(),
        all.payments.find({ needsRefund: true }).sort({ createdAt: -1 }).limit(50).toArray(),
        all.verifications.find({ "nameCheck.status": "waiting" }).sort({ "nameCheck.at": 1 }).limit(50).toArray(),
      ]);
      const applied = await all.requests
        .find({ userId: { $in: renamed.map((r) => r.userId) }, status: "approved" }, { projection: { userId: 1, fullName: 1, organization: 1 } })
        .toArray();
      const appliedAs = new Map(applied.map((r) => [r.userId, [r.organization, r.fullName].filter(Boolean).join(", ")]));
      const ids = [...new Set([...rows, ...refunds, ...renamed].map((r) => r.userId))].filter((id) => ObjectId.isValid(id));
      const users = await all.users
        .find({ _id: { $in: ids.map((id) => new ObjectId(id)) } }, { projection: { username: 1, name: 1, firstname: 1, lastname: 1, displayPicture: 1, time: 1 } })
        .toArray();
      const running = new Set(
        (await all.verifications.find({ userId: { $in: ids }, active: true }, { projection: { userId: 1 } }).toArray()).map((v) => v.userId)
      );
      const byId = new Map(users.map((u) => [String(u._id), u]));
      const names = new Map(packages.map((p) => [String(p._id), p.name]));
      return res.status(200).json({
        data: rows.map((r) => ({
          _id: String(r._id),
          username: byId.get(r.userId)?.username ?? "",
          name: accountNames(byId.get(r.userId) ?? {}).name,
          displayPicture: byId.get(r.userId)?.displayPicture ?? "",
          packageName: names.get(String(r.packageId)) ?? "",
          kind: r.kind,
          renewal: r.status === "pending" && running.has(r.userId),
          fullName: r.fullName,
          organization: r.organization,
          reason: r.reason,
          links: r.links,
          note: r.note ?? "",
          createdAt: r.createdAt,
        })),
        total,
        page,
        pageSize: PAGE_SIZE,
        packages: packages.map(publicPackage),
        refunds: refunds.map((p) => ({ reference: p.reference, amount: p.amount, username: byId.get(p.userId)?.username ?? "" })),
        renamed: renamed.map((r) => ({
          userId: r.userId,
          ...accountNames(byId.get(r.userId) ?? {}),
          displayPicture: byId.get(r.userId)?.displayPicture ?? "",
          approved: r.approvedName ?? { name: "", username: "" },
          appliedAs: appliedAs.get(r.userId) ?? "",
          at: r.nameCheck?.at,
        })),
        paymentsAvailable: isPaystackConfigured(),
      });
    }

    const { id, nameOf, approve, note, seen: onScreen, package: input } = req.body || {};
    const _id = typeof id === "string" && ObjectId.isValid(id) ? new ObjectId(id) : null;

    if (req.method === "PATCH") {
      const text = typeof note === "string" ? note.trim().slice(0, 500) : "";
      const seen = seenNames(onScreen);
      if (typeof approve !== "boolean" || !seen) return res.status(400).json({ message: "Invalid request" });
      if (typeof nameOf === "string") {
        const result = await reviewNames(nameOf, approve, text, seen);
        if (!result.ok) return res.status(result.status).json({ message: result.message });
        await logAdminAction({
          adminId: admin._id,
          action: approve ? "verified_name_approved" : "verified_name_rejected",
          targetId: nameOf,
          details: { ...seen, ...(text ? { note: text } : {}) },
        });
        return res.status(200).json({ success: true });
      }
      if (!_id) return res.status(400).json({ message: "Invalid request" });
      const result = await reviewApplication(_id, admin._id, approve, text, seen);
      if (!result.ok) return res.status(result.status).json({ message: result.message });
      await logAdminAction({
        adminId: admin._id,
        action: approve ? "verification_approved" : "verification_rejected",
        targetId: result.userId ?? id,
        details: text ? { note: text } : {},
      });
      return res.status(200).json({ success: true });
    }

    if (req.method === "POST" || req.method === "PUT") {
      const parsed = parsePackage(input);
      if (!parsed.ok) return res.status(400).json({ message: parsed.message });
      const value = parsed.value;
      if (value.active && value.price > 0 && !isPaystackConfigured()) {
        return res.status(400).json({ message: "Set PAYSTACK_SECRET_KEY before switching on a paid package." });
      }
      const now = new Date();
      let doc;
      if (req.method === "POST") {
        doc = { _id: new ObjectId(), ...value, createdAt: now, updatedAt: now };
        await all.packages.insertOne(doc);
      } else {
        // Who it is for stays as it was: people have already applied on those terms.
        const { kind: _kind, ...changes } = value;
        void _kind;
        doc = _id && (await all.packages.findOneAndUpdate({ _id }, { $set: { ...changes, updatedAt: now } }, { returnDocument: "after" }));
        if (!doc) return res.status(404).json({ message: "Package not found" });
        await relabelPackage(doc._id, value.government);
      }
      await logAdminAction({
        adminId: admin._id,
        action: req.method === "POST" ? "verification_package_added" : "verification_package_changed",
        targetId: String(doc._id),
        details: { name: doc.name, price: doc.price, months: doc.months, active: doc.active },
      });
      return res.status(200).json({ data: publicPackage(doc) });
    }

    res.setHeader("Allow", "GET, PATCH, POST, PUT");
    return res.status(405).json({ message: "Method Not Allowed" });
  } catch (error) {
    console.error("Admin verification error:", error);
    return res.status(500).json({ message: "Internal Server Error" });
  }
}
