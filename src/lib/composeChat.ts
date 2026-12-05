import type { ConvoType } from "@/lib/types/type";

/** The server accepts up to these lengths (see the `name` and `groupDescription` checks in `api/chats`). */
export const GROUP_NAME_MAX = 100;
export const GROUP_DESCRIPTION_MAX = 500;
/** A group is you plus at least one other person. */
export const MIN_GROUP_MEMBERS = 2;

/**
 * What to search for: the people search only understands letters, digits and spaces, so anything
 * else is dropped, and a leading "@" (people type handles) is ignored. Empty means "no search".
 */
export function normalizePeopleQuery(raw: string): string {
  return raw.replace(/^\s*@+/, "").replace(/[^a-zA-Z0-9\s]/g, "").trim();
}

/**
 * The conversation you already have with this person, if any: your own space for yourself,
 * otherwise a one-to-one chat (a two-person group is not a conversation with them).
 */
export function existingDirectChat(
  conversations: Pick<ConvoType, "id" | "type" | "participants">[],
  selfId: string,
  otherId: string
): string | undefined {
  const match =
    otherId === selfId
      ? conversations.find((c) => c.participants.length === 1 && c.participants.includes(selfId))
      : conversations.find(
          (c) => c.type === "DM" && c.participants.length === 2 && c.participants.includes(otherId)
        );
  return match?.id;
}

export type RecentPerson = {
  /** The other person. */
  userId: string;
  /** The chat you already have with them. */
  chatId: string;
  name: string;
  username: string;
  displayPicture: string;
  verified: boolean;
};

/** The people you talked to most recently, newest first, from the one-to-one chats on this device. */
export function recentPeople(
  conversations: ConvoType[],
  selfId: string,
  limit = 8
): RecentPerson[] {
  return [...conversations]
    .filter((c) => c.type === "DM" && !c.deleted && !c.isBot && c.participants.length === 2)
    .sort((a, b) => (Date.parse(b.lastUpdated || "") || 0) - (Date.parse(a.lastUpdated || "") || 0))
    .map((c) => {
      const userId = c.participants.find((id) => id !== selfId) ?? "";
      const profile = c.profiles?.[userId];
      return {
        userId,
        chatId: c.id,
        name: profile?.name || c.name,
        username: profile?.username ?? "",
        displayPicture: profile?.displayPicture || c.displayPicture,
        verified: profile?.verified ?? c.verified,
      };
    })
    .filter((p) => p.userId !== "")
    .slice(0, limit);
}

/**
 * Where the group is finished off (first message, picture upload). The name and description travel
 * in the address, so they have to be encoded: a name with `&` or `#` would otherwise cut itself off.
 */
export function groupComposeUrl(name: string, description: string): string {
  const params = new URLSearchParams({
    type: "group",
    groupName: name.trim(),
    groupDescription: description.trim(),
  });
  return `/chats/new?${params.toString()}`;
}

/** Why the group can't be made yet, or null when it can. `members` counts you. */
export function groupProblem(members: number, name: string): string | null {
  if (members < MIN_GROUP_MEMBERS) return "Add at least one person to the group.";
  if (name.trim() === "") return "Give the group a name.";
  return null;
}
