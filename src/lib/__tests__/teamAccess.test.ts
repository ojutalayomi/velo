import { readdirSync } from "fs";
import { join, relative, sep } from "path";

import { teamMayCall, worksWithoutMembership } from "../teamAccess";
import { describeTeamAction, mayManageMember, mayUseChats } from "../teamRules";

const admin = { role: "admin", chats: true } as const;
const editor = { role: "editor", chats: true } as const;
const noChats = { role: "editor", chats: false } as const;

/** Every API route of the app, as a path a browser would call. */
function routes(): string[] {
  const found: string[] = [];
  const walk = (dir: string, base: string, isRoute: (file: string) => boolean) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) entry.name !== "__tests__" && walk(path, base, isRoute);
      else if (isRoute(entry.name)) {
        const route = relative(base, path).split(sep).join("/").replace(/\.ts$/, "").replace(/\/(route|index)$/, "");
        found.push(`/api/${route.replace(/\[+(\.\.\.)?\w+\]+/g, "x1")}`);
      }
    }
  };
  const app = join(process.cwd(), "src/app/api");
  const pages = join(process.cwd(), "src/pages/api");
  walk(app, app, (file) => file === "route.ts");
  walk(pages, pages, (file) => file.endsWith(".ts"));
  return found.sort();
}

describe("what a team member may call", () => {
  it("keeps exactly these routes for the owner (a new route lands here until it is added to the rules)", () => {
    const closed = routes().filter((path) => !teamMayCall(admin, "GET", path) && !teamMayCall(admin, "POST", path) && !worksWithoutMembership(path));
    expect(closed).toEqual([
      "/api/2fa/disable", "/api/2fa/enable", "/api/2fa/recovery-codes", "/api/2fa/setup", "/api/2fa/status",
      "/api/account/delete", "/api/account/delete/cancel", "/api/account/delete/code",
      "/api/account/email", "/api/account/email/cancel", "/api/account/email/confirm",
      "/api/admin/announcements", "/api/admin/audit", "/api/admin/posts", "/api/admin/reports", "/api/admin/site",
      "/api/admin/stepup/options", "/api/admin/stepup/otp", "/api/admin/stepup/verify", "/api/admin/trends", "/api/admin/users",
      "/api/admin/verification",
      "/api/chat-lock/options", "/api/chat-lock/verify",
      "/api/passkey/delete", "/api/passkey/list", "/api/passkey/register/options", "/api/passkey/register/verify",
      "/api/push/settings", "/api/push/test",
      "/api/user/devices",
      "/api/verification", "/api/verification/auto-renew", "/api/verification/checkout", "/api/verification/confirm",
    ]);
  });

  it("closes every chat and call route, and only those, when the role has no chats", () => {
    const needChats = routes().filter((path) => teamMayCall(editor, "POST", path) && !teamMayCall(noChats, "POST", path));
    expect(needChats).toEqual([
      "/api/call/ice", "/api/calls", "/api/chat-files/refresh", "/api/chats", "/api/chats/messages", "/api/chats/search",
      "/api/chats/x1/admins", "/api/chats/x1/invite", "/api/chats/x1/participants", "/api/chats/x1/settings",
      "/api/invites/x1", "/api/post-share/chat", "/api/statuses/forward", "/api/statuses/x1/reply", "/api/statuses/x1/reply-chat",
    ]);
    for (const path of needChats) expect(teamMayCall(noChats, "GET", path)).toBe(false);
  });

  it("lets everyone post and read, and only admins change who is blocked or listed", () => {
    for (const access of [admin, editor, noChats]) {
      expect(teamMayCall(access, "POST", "/api/statuses")).toBe(true);
      expect(teamMayCall(access, "GET", "/api/post/abc")).toBe(true);
      expect(teamMayCall(access, "GET", "/api/user/settings")).toBe(true);
      expect(teamMayCall(access, "PUT", "/api/user/settings")).toBe(false);
    }
    for (const path of ["/api/blocks", "/api/mutes", "/api/affiliation", "/api/follow-requests"]) {
      expect(teamMayCall(editor, "GET", path)).toBe(true);
      expect(teamMayCall(editor, "POST", path)).toBe(false);
      expect(teamMayCall(admin, "POST", path)).toBe(true);
    }
  });

  it("is not fooled by how the address is written", () => {
    for (const path of ["/api/%63hats", "/api/chats/", "/api/statuses/x/%72eply", "/api/statuses/x/reply/"]) {
      expect(teamMayCall(noChats, "GET", path)).toBe(false);
    }
    for (const path of ["/api/%61dmin/users", "/api/postsx", "/api/user/devices/", "/api//posts", "/api/%"]) {
      expect(teamMayCall(admin, "GET", path)).toBe(false);
    }
  });
});

describe("team rules", () => {
  it("gives editors chats unless it is switched off", () => {
    expect([undefined, true, false].map((on) => mayUseChats("editor", on))).toEqual([true, true, false]);
    expect(mayUseChats("admin", false)).toBe(true);
  });
  it("lets only the owner manage admins", () => {
    expect(mayManageMember("owner", "admin")).toBe(true);
    expect(mayManageMember("admin", "admin")).toBe(false);
    expect(mayManageMember("admin", "editor")).toBe(true);
    expect(mayManageMember("editor", "editor")).toBe(false);
  });
  it("describes what happened", () => {
    expect(describeTeamAction("message", 3)).toBe("sent 3 messages");
    expect(describeTeamAction("removed", 1, "ada")).toBe("removed @ada");
  });
});
