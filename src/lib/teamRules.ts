/*
 * Teams: people who help run a verified organization's account. Each signs in as themselves and
 * switches to the organization; the organization's password is never shared. Client-safe and pure.
 * The roles and the chat rule are mirrored in `velo-socket/src/lib/teamRules.ts` (keep in step).
 */
export const TEAM_ROLES = ["admin", "editor"] as const;
export type TeamRole = (typeof TEAM_ROLES)[number];
/** Members and open invitations together; the organization's own sign-in (the owner) is not counted. */
export const MAX_TEAM = 10;

/** What a member may do right now. */
export type TeamAccess = { role: TeamRole; chats: boolean };
/** Who is asking: the organization's own sign-in, or a member acting as it. */
export type TeamActor = "owner" | TeamRole;

export const isTeamRole = (value: unknown): value is TeamRole => TEAM_ROLES.includes(value as TeamRole);
/** Admins always have the chats; editors unless the switch is off (it starts on). */
export const mayUseChats = (role: TeamRole, editorsReadChats: unknown): boolean => role === "admin" || editorsReadChats !== false;
export const mayManageTeam = (actor: TeamActor): boolean => actor !== "editor";
/** Admins look after editors. Only the owner makes, changes or removes an admin. */
export const mayManageMember = (actor: TeamActor, member: TeamRole): boolean =>
  actor === "owner" || (actor === "admin" && member === "editor");

export const ROLE_LABELS: Record<TeamRole, string> = { admin: "Admin", editor: "Editor" };

export type TeamAction =
  | "post" | "schedule" | "comment" | "share" | "edit" | "delete" | "status" | "message" | "profile"
  | "invited" | "joined" | "left" | "removed" | `role_${TeamRole}` | "chats_on" | "chats_off";

/** "sent 3 messages". The name of the person goes in front of it. */
export function describeTeamAction(action: string, count = 1, target?: string): string {
  const who = target ? `@${target}` : "someone";
  switch (action as TeamAction) {
    case "post": return "published a post";
    case "schedule": return "scheduled a post";
    case "comment": return "wrote a comment";
    case "share": return "shared a post";
    case "edit": return "edited a post";
    case "delete": return "deleted a post";
    case "status": return "added a status";
    case "message": return count === 1 ? "sent a message" : `sent ${count} messages`;
    case "profile": return "changed the profile";
    case "invited": return `invited ${who}`;
    case "joined": return "joined the team";
    case "left": return "left the team";
    case "removed": return `removed ${who}`;
    case "role_admin": return `made ${who} an admin`;
    case "role_editor": return `made ${who} an editor`;
    case "chats_on": return "let editors use chats";
    case "chats_off": return "stopped editors from using chats";
    default: return "did something";
  }
}
