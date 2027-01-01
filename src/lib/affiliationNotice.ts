import type { AffiliatePerson } from "@/lib/types/user";

/**
 * The entry in the invited person's notifications. Same shape as the ones the socket server writes
 * (`velo-socket/src/notifications/inApp.ts`); it is written here because the invitation is.
 */
export function buildAffiliationInvite(
  userId: string,
  org: Pick<AffiliatePerson, "_id"> & Partial<AffiliatePerson>,
  now = new Date(),
  type: "affiliation_invite" | "team_invite" = "affiliation_invite"
) {
  return {
    userId,
    actorId: org._id,
    actor: {
      id: org._id,
      name: org.name || org.username || "Someone",
      username: org.username ?? "",
      displayPicture: org.displayPicture ?? "",
      verified: org.verified === true,
    },
    type,
    targetType: "user" as const,
    targetId: org._id,
    groupKey: `${type}:user:${org._id}`,
    dedupeKey: `${type}:user:${org._id}:${userId}:${org._id}`,
    url: type === "team_invite" ? "/account/team" : "/account/affiliation",
    createdAt: now,
    readAt: null,
  };
}
