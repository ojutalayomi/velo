import { ObjectId } from "mongodb";

import { profileAffiliation } from "@/lib/affiliations";
import type { AffiliatePerson } from "@/lib/types/user";
import { verificationCollections } from "@/lib/verification";
import { accountNames, verifiedLabel } from "@/lib/verificationRules";

/** What anyone may read by tapping a badge. Nothing about the package, its price or when it ends. */
export type VerificationAbout = {
  name: string;
  username: string;
  type: string;
  /** ISO date, or null when the badge is older than our records. */
  since: string | null;
  /** An application was read and approved, rather than the badge being given by hand. */
  reviewed: boolean;
  organization: boolean;
  affiliation?: AffiliatePerson;
  affiliateCount?: number;
};

/** Null when the account does not exist or has no badge right now. */
export async function verificationAbout(userId: string): Promise<VerificationAbout | null> {
  if (!ObjectId.isValid(userId)) return null;
  const { users, verifications } = await verificationCollections();
  const user = await users.findOne(
    { _id: new ObjectId(userId), verified: true, suspended: { $ne: true } },
    { projection: { name: 1, firstname: 1, lastname: 1, username: 1, verified: 1, verifiedKind: 1, verifiedGovernment: 1, suspended: 1 } }
  );
  if (!user) return null;
  const [found, affiliation] = await Promise.all([verifications.findOne({ userId }), profileAffiliation(user)]);
  const labelled = user as { verified?: unknown; verifiedKind?: unknown; verifiedGovernment?: unknown };
  const row = found?.active ? found : null;
  return {
    ...accountNames(user),
    type: verifiedLabel(labelled) ?? "Individual",
    since: row ? row.startedAt.toISOString() : null,
    reviewed: !!row?.requestId,
    organization: user.verifiedKind === "organization",
    ...affiliation,
  };
}
