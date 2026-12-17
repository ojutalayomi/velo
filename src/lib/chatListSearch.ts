import type { ConvoType } from "@/lib/types/type";

export type SearchFilter = "all" | "chats" | "groups" | "messages";

export const SEARCH_FILTERS: { value: SearchFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "chats", label: "Chats" },
  { value: "groups", label: "Groups" },
  { value: "messages", label: "Messages" },
];

/** Whether the filter includes chats from the list (everything but "Messages") and messages. */
export const showsChats = (filter: SearchFilter) => filter !== "messages";
export const showsMessages = (filter: SearchFilter) => filter === "all" || filter === "messages";

const norm = (text: string | undefined) => (text ?? "").toLowerCase();

/**
 * The chats whose name, or the name or username of someone in them, contains the query. The last
 * message is not searched here: that is the message search's job, and a locked chat's preview
 * must not be matched (or leaked) by a list search. Chats the person deleted are left out.
 * Names that start with the query come first, then the most recently active.
 */
export function matchChats(conversations: ConvoType[], query: string, filter: SearchFilter): ConvoType[] {
  const q = norm(query.trim());
  if (!q || !showsChats(filter)) return [];
  const matches = conversations.filter((chat) => {
    if (!chat || chat.deleted) return false;
    if (filter === "chats" && chat.type === "Group") return false;
    if (filter === "groups" && chat.type !== "Group") return false;
    if (norm(chat.name).includes(q)) return true;
    return Object.values(chat.profiles ?? {}).some(
      (profile) => norm(profile.name).includes(q) || norm(profile.username).includes(q)
    );
  });
  const startsWith = (chat: ConvoType) => (norm(chat.name).startsWith(q) ? 0 : 1);
  const when = (chat: ConvoType) => new Date(chat.lastUpdated || chat.timestamp || 0).getTime() || 0;
  return matches.sort((a, b) => startsWith(a) - startsWith(b) || when(b) - when(a));
}
