import { forViewer } from "@/lib/participantView";

const row = (userId: string) => ({
  userId, displayPicture: "p", chatId: "c", chatType: "Group",
  unreadCount: 3, favorite: true, pinned: true, deleted: false, archived: true,
  chatSettings: { isMuted: true, wallpaper: "preset:x", theme: "dark" },
});

it("keeps the viewer's own row whole", () => {
  const [mine] = forViewer([row("me")], "me");
  expect(mine).toEqual(row("me"));
});

it("strips every private field from other members and keeps who they are", () => {
  const [theirs] = forViewer([row("them")], "me") as Record<string, unknown>[];
  for (const field of ["chatSettings", "unreadCount", "favorite", "pinned", "deleted", "archived"]) {
    expect(theirs).not.toHaveProperty(field);
  }
  expect(theirs).toMatchObject({ userId: "them", displayPicture: "p", chatId: "c", chatType: "Group" });
});

it("does not change the rows it was given", () => {
  const rows = [row("them")];
  forViewer(rows, "me");
  expect(rows[0].chatSettings.isMuted).toBe(true);
});
