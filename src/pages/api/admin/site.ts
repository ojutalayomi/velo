import type { NextApiRequest, NextApiResponse } from "next";

import { logAdminAction, requireAdmin } from "@/lib/admin";
import { MongoDBClient } from "@/lib/mongodb";
import { postLimitsProblem, readPostLimits } from "@/lib/postLimits";
import { clearPostLimitsCache } from "@/lib/postLimitsState";
import { cleanReadOnlyMessage, SITE_SETTINGS_ID } from "@/lib/readOnly";
import { clearReadOnlyCache } from "@/lib/readOnlyState";

/**
 * The site-wide switches. GET reads them; PATCH `{ readOnly, message? }` turns read-only mode on or off,
 * PATCH `{ allowEmailChange }` lets people change their email address or stops them,
 * PATCH `{ postLimits: { standard, verified } }` sets how long a caption may be.
 */
export default async function handle(req: NextApiRequest, res: NextApiResponse) {
  const admin = await requireAdmin(req, res);
  if (!admin) return;

  try {
    const db = await new MongoDBClient().init();
    const settings = (await db.getDb()).collection("Site_Settings");

    if (req.method === "GET") {
      const doc = await settings.findOne({ _id: SITE_SETTINGS_ID as never });
      return res.status(200).json({
        data: {
          readOnly: doc?.readOnly === true,
          message: doc?.readOnlyMessage ?? "",
          since: doc?.readOnlySince ?? null,
          allowEmailChange: doc?.allowEmailChange !== false,
          postLimits: readPostLimits(doc?.postLimits),
        },
      });
    }

    if (req.method === "PATCH") {
      const { readOnly, message, allowEmailChange, postLimits } = req.body || {};
      if (readOnly === undefined && postLimits !== undefined) {
        const problem = postLimitsProblem(postLimits);
        if (problem) return res.status(400).json({ message: problem });
        const limits = readPostLimits(postLimits);
        await settings.updateOne({ _id: SITE_SETTINGS_ID as never }, { $set: { postLimits: limits } }, { upsert: true });
        clearPostLimitsCache();
        await logAdminAction({
          adminId: admin._id,
          action: "site_caption_limits",
          targetId: SITE_SETTINGS_ID,
          details: limits,
        });
        return res.status(200).json({ data: { postLimits: limits } });
      }
      // Whether people may change their email address. Its own switch: it does not touch read-only mode.
      if (readOnly === undefined && typeof allowEmailChange === "boolean") {
        await settings.updateOne({ _id: SITE_SETTINGS_ID as never }, { $set: { allowEmailChange } }, { upsert: true });
        await logAdminAction({
          adminId: admin._id,
          action: allowEmailChange ? "site_email_change_on" : "site_email_change_off",
          targetId: SITE_SETTINGS_ID,
        });
        return res.status(200).json({ data: { allowEmailChange } });
      }
      if (typeof readOnly !== "boolean") return res.status(400).json({ message: "Invalid request" });
      const text = cleanReadOnlyMessage(message);
      await settings.updateOne(
        { _id: SITE_SETTINGS_ID as never },
        readOnly
          ? { $set: { readOnly: true, readOnlyMessage: text, readOnlySince: new Date().toISOString(), readOnlyBy: admin._id } }
          : { $set: { readOnly: false }, $unset: { readOnlyMessage: "", readOnlySince: "", readOnlyBy: "" } },
        { upsert: true }
      );
      clearReadOnlyCache();
      await logAdminAction({
        adminId: admin._id,
        action: readOnly ? "site_readonly_on" : "site_readonly_off",
        targetId: SITE_SETTINGS_ID,
        details: text ? { message: text } : {},
      });
      return res.status(200).json({ data: { readOnly, message: text } });
    }

    res.setHeader("Allow", "GET, PATCH");
    return res.status(405).json({ message: "Method Not Allowed" });
  } catch (error) {
    console.error("Admin site settings error:", error);
    return res.status(500).json({ message: "Internal Server Error" });
  }
}
