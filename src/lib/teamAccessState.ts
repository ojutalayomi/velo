import { ObjectId } from "mongodb";

import { MongoDBClient } from "@/lib/mongodb";
import { isTeamRole, mayUseChats, type TeamAccess } from "@/lib/teamRules";
import { getTeamActorId } from "@/lib/teamSession";
import { isOrganization } from "@/lib/verificationRules";

/** How long the session check may reuse an answer. What a member may do (`proxy.ts`) is always read fresh. */
export const TEAM_ACCESS_CACHE_MS = 10_000;
const MAX_ENTRIES = 5000;
const cache = new Map<string, { access: TeamAccess | null; at: number }>();

/**
 * What this person may do as this organization, or null when they may not act as it (not a member, or
 * the organization isn't verified right now). Throws when the database can't be read: the caller must refuse.
 */
export async function teamAccess(orgId: string, userId: string, options: { fresh?: boolean } = {}): Promise<TeamAccess | null> {
  const key = `${orgId}:${userId}`;
  const hit = cache.get(key);
  if (!options.fresh && hit && Date.now() - hit.at < TEAM_ACCESS_CACHE_MS) return hit.access;
  if (!ObjectId.isValid(orgId)) return null;
  const db = await (await new MongoDBClient().init()).getDb();
  const [member, org, team] = await Promise.all([
    db.collection("Team_Members").findOne({ orgId, userId, status: "active" }, { projection: { role: 1 } }),
    db.collection("Users").findOne({ _id: new ObjectId(orgId) }, { projection: { verified: 1, verifiedKind: 1, suspended: 1 } }),
    db.collection<{ _id: string; editorsReadChats?: boolean }>("Teams").findOne({ _id: orgId }),
  ]);
  const access: TeamAccess | null =
    member && isTeamRole(member.role) && isOrganization(org)
      ? { role: member.role, chats: mayUseChats(member.role, team?.editorsReadChats) }
      : null;
  if (cache.size >= MAX_ENTRIES) cache.clear();
  cache.set(key, { access, at: Date.now() });
  return access;
}

/** Whether whoever is signed in may see chats: always, unless they act for an organization in a role without them. */
export async function mayReadChats(userId: string): Promise<boolean> {
  const actorId = await getTeamActorId();
  return !actorId || (await teamAccess(userId, actorId, { fresh: true }))?.chats === true;
}

export function forgetTeamAccess(orgId?: string) {
  if (!orgId) return cache.clear();
  for (const key of cache.keys()) if (key.startsWith(`${orgId}:`)) cache.delete(key);
}
