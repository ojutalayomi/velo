import { ObjectId } from "mongodb";

import { REPORT_REASONS, type ReportReason, type ReportType } from "@/lib/reports";

/** What `POST /api/reports` accepts. Who the report is *about* is never taken from the client. */

export const MAX_REPORT_DETAILS = 500;
const MAX_TARGET_ID = 100;

export type ReportRequest = {
  type: ReportType;
  targetId: string;
  reason: ReportReason;
  details?: string;
};

export type ReportValidation = ({ ok: true } & ReportRequest) | { ok: false; error: string };

const isObjectId = (value: string) => ObjectId.isValid(value) && /^[0-9a-f]{24}$/i.test(value);

export function validateReportBody(body: unknown, reporterId: string): ReportValidation {
  const input = body && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : null;
  if (!input) return { ok: false, error: "Invalid report" };

  const { type, targetId, reason, details } = input;
  if (type !== "post" && type !== "user" && type !== "group") {
    return { ok: false, error: "Invalid report type" };
  }
  if (typeof targetId !== "string" || !targetId || targetId.length > MAX_TARGET_ID) {
    return { ok: false, error: "Invalid target" };
  }
  // Users and groups are database ids; a post id only has to be a sane string (a lookup decides).
  if (type !== "post" && !isObjectId(targetId)) {
    return { ok: false, error: "Invalid target" };
  }
  if (typeof reason !== "string" || !REPORT_REASONS.some((r) => r.value === reason)) {
    return { ok: false, error: "Invalid reason" };
  }
  if (details !== undefined && (typeof details !== "string" || details.length > MAX_REPORT_DETAILS)) {
    return { ok: false, error: "Details too long" };
  }
  if (type === "user" && targetId === reporterId) {
    return { ok: false, error: "You cannot report yourself" };
  }
  return {
    ok: true,
    type,
    targetId,
    reason: reason as ReportReason,
    details: typeof details === "string" ? details.trim() || undefined : undefined,
  };
}

/** Ten reports an hour and thirty a day is far more than anyone files in good faith. */
export const REPORT_LIMITS = [
  { name: "report-hour", limit: 10, windowSeconds: 60 * 60 },
  { name: "report-day", limit: 30, windowSeconds: 24 * 60 * 60 },
] as const;

export const reportThrottleRules = (reporterId: string) =>
  REPORT_LIMITS.map((rule) => ({ ...rule, subject: reporterId }));
