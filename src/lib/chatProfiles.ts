import type { SenderProfile } from "@/lib/senderProfile";
import type { ConvoType } from "@/lib/types/type";

/** A person as chats show them, sent when they change their profile (`profileUpdated`). */
export type ChatProfile = SenderProfile & { userId: string };

/**
 * A chat with one member's current profile in it. In a DM the other person's name, picture and badge are
 * also the chat's own; in the chat with yourself they are yours. The same object comes back when nothing changed.
 */
export function withProfile(convo: ConvoType, { userId, ...profile }: ChatProfile, me: string): ConvoType {
  if (!convo.participants?.includes(userId)) return convo;
  const old = convo.profiles?.[userId];
  const isChatItself = convo.type === "Personal" || (convo.type === "DM" && userId !== me);
  const shown = isChatItself
    ? {
        name: profile.name || convo.name,
        displayPicture: profile.displayPicture,
        ...(convo.type === "DM" ? { verified: profile.verified } : {}),
      }
    : {};
  const next: ConvoType = { ...convo, ...shown, profiles: { ...convo.profiles, [userId]: profile } };
  const same =
    old?.name === profile.name &&
    old.username === profile.username &&
    old.displayPicture === profile.displayPicture &&
    old.verified === profile.verified &&
    next.name === convo.name &&
    next.displayPicture === convo.displayPicture &&
    next.verified === convo.verified;
  return same ? convo : next;
}

/** The chat fields of an account row from the API, or null when it isn't one. */
export function toChatProfile(user: unknown): ChatProfile | null {
  const row = user as Partial<Record<"_id" | keyof SenderProfile, unknown>> | null | undefined;
  if (!row?._id) return null;
  const text = (value: unknown) => (typeof value === "string" ? value : "");
  return {
    userId: String(row._id),
    name: text(row.name),
    username: text(row.username),
    displayPicture: text(row.displayPicture),
    verified: row.verified === true,
  };
}
