import { ObjectId, type Document } from "mongodb";

import { MongoDBClient } from "@/lib/mongodb";
import { isWithinQuietHours, mergeNotificationPreferences } from "@/lib/notificationSettings";
import { sendPushToUserIds, type PushPayload } from "@/lib/push";
import { isTeamRole, mayUseChats } from "@/lib/teamRules";
import { switchLink } from "@/lib/teamSwitchLink";
import { accountNames, isOrganization } from "@/lib/verificationRules";

/*
 * An organization's pushes, for the members of its team who asked for them (`Team_Members.notify`, off until
 * then). Who may see what is checked here for every push, so it stops with the membership, the role's chats and
 * the badge. The organization's own notification settings were applied before; the member's quiet hours and
 * "Hide message previews" are applied here.
 */

/** Messages and calls. Whatever isn't clearly something else counts, so a new kind is kept from editors without chats. */
export const isAboutChats = ({ url, tag }: Pick<PushPayload, "url" | "tag">): boolean =>
  !url || /^\/chats(\/|\?|#|$)/.test(url) || /^(chat|call)/.test(tag ?? "");

/** The same push, told apart from the member's own: it names the organization and opens its account. */
export function teamPayload(org: { _id: string; name: string }, payload: PushPayload): PushPayload {
  const tag = payload.tag && `org:${org._id}:${payload.tag}`;
  if (payload.action === "close") return { ...payload, tag };
  const path = payload.url || "/notifications";
  return { ...payload, tag, title: `${org.name}: ${payload.title}`, url: switchLink(org._id, path), data: { ...payload.data, orgPath: path } };
}

/** `actorId` is who caused it: a member who messages or calls the organization from their own account isn't told about it. */
export async function sendPushToTeams(orgIds: string[], payload: PushPayload, actorId?: string, now = new Date()): Promise<void> {
  // Someone asking to join a call is answered by the person who is in it.
  if (payload.tag?.startsWith("call-ask:")) return;
  try {
    const ids = [...new Set(orgIds)].filter((id) => ObjectId.isValid(id));
    const db = await (await new MongoDBClient().init()).getDb();
    const members = await db
      .collection("Team_Members")
      .find({ orgId: { $in: ids }, status: "active", notify: true, ...(actorId ? { userId: { $ne: actorId } } : {}) })
      .toArray();
    if (members.length === 0) return;
    const wanted = [...new Set(members.map((m) => m.orgId as string))];
    const [orgs, teams, settings] = await Promise.all([
      db.collection("Users").find({ _id: { $in: wanted.map((id) => new ObjectId(id)) } }).toArray(),
      db.collection<{ _id: string; editorsReadChats?: boolean }>("Teams").find({ _id: { $in: wanted } }).toArray(),
      db.collection("User_Settings").find({ userId: { $in: members.map((m) => m.userId) } }, { projection: { userId: 1, notifications: 1 } }).toArray(),
    ]);
    const preferences = (userId: string) => mergeNotificationPreferences(settings.find((s: Document) => s.userId === userId)?.notifications);
    const chats = isAboutChats(payload);
    const isCall = /^call/.test(payload.tag ?? "");

    await Promise.all(
      orgs.filter((org) => isOrganization(org)).map(async (org) => {
        const orgId = String(org._id);
        const editorsReadChats = teams.find((team) => team._id === orgId)?.editorsReadChats;
        const shown: string[] = [];
        const hidden: string[] = [];
        for (const { userId, role, orgId: of } of members) {
          if (of !== orgId || !isTeamRole(role) || (chats && !mayUseChats(role, editorsReadChats))) continue;
          const { dnd, hideMessagePreview } = preferences(userId);
          if (!isCall && payload.action !== "close" && isWithinQuietHours(now, dnd)) continue;
          (hideMessagePreview && chats && !isCall ? hidden : shown).push(userId);
        }
        const push = teamPayload({ _id: orgId, name: accountNames(org).name || accountNames(org).username }, payload);
        await Promise.all([
          shown.length > 0 && sendPushToUserIds(shown, push),
          hidden.length > 0 && sendPushToUserIds(hidden, { ...push, body: "New message" }),
        ]);
      })
    );
  } catch (error) {
    console.error("Could not notify a team:", error); // the organization's own devices were served separately
  }
}
