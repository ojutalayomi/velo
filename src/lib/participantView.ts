/**
 * A participant row holds that member's own view of the chat: what they muted, pinned, archived,
 * how many messages they have not read, their wallpaper and theme. Everyone else in the chat has
 * no business with any of it, so a row sent to someone other than its owner carries only what
 * identifies the member.
 */
const PRIVATE_FIELDS = ["chatSettings", "unreadCount", "favorite", "pinned", "deleted", "archived"] as const;

export function forViewer<T extends { userId: string }>(rows: T[], viewerId: string): T[] {
  return rows.map((row) => {
    if (row.userId === viewerId) return row;
    const rest = { ...row } as Record<string, unknown>;
    for (const field of PRIVATE_FIELDS) delete rest[field];
    return rest as unknown as T;
  });
}
