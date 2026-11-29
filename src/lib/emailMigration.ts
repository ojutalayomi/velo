import { normalizeEmail } from "@/lib/emailRules";

export type EmailRow = { _id: unknown; email?: unknown };

export type EmailPlan = {
  /** Accounts whose stored address is not in its normalized form and can be changed safely. */
  rewrite: { _id: unknown; from: string; to: string }[];
  /** Addresses shared by more than one account once case is ignored: someone has to merge or remove one. */
  collisions: { email: string; ids: unknown[] }[];
  /** Accounts with no usable address (left alone). */
  missing: unknown[];
};

/** Works out what the migration would do, without touching anything. */
export function planEmailMigration(rows: EmailRow[]): EmailPlan {
  const groups = new Map<string, EmailRow[]>();
  const missing: unknown[] = [];
  for (const row of rows) {
    if (typeof row.email !== "string" || !row.email.trim()) {
      missing.push(row._id);
      continue;
    }
    const key = normalizeEmail(row.email);
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }

  const rewrite: EmailPlan["rewrite"] = [];
  const collisions: EmailPlan["collisions"] = [];
  for (const [email, group] of groups) {
    if (group.length > 1) {
      collisions.push({ email, ids: group.map((r) => r._id) });
      continue;
    }
    const [row] = group;
    if (row.email !== email) rewrite.push({ _id: row._id, from: row.email as string, to: email });
  }
  return { rewrite, collisions, missing };
}
