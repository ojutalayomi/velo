import { planCommentAudienceFixes } from "@/lib/commentAudience";

const c = (PostID: string, ParentId: string, Visibility = "everyone", WhoCanComment = "everyone") => ({ PostID, ParentId, Visibility, WhoCanComment });

it("narrows a public comment under a friends-only post", () => {
  const fixes = planCommentAudienceFixes([c("c1", "p1")], [{ PostID: "p1", Visibility: "friends", WhoCanComment: "friends" }]);
  expect(fixes).toEqual([{ PostID: "c1", Visibility: "friends", WhoCanComment: "friends" }]);
});

it("follows a reply chain up to the post at the top", () => {
  const fixes = planCommentAudienceFixes([c("c1", "p1"), c("c2", "c1"), c("c3", "c2")], [{ PostID: "p1", Visibility: "me" }]);
  expect(fixes.map((f) => [f.PostID, f.Visibility, f.WhoCanComment])).toEqual([
    ["c1", "me", "none"], ["c2", "me", "none"], ["c3", "me", "none"],
  ]);
});

it("leaves comments that already match, and public threads, alone", () => {
  expect(planCommentAudienceFixes([c("c1", "p1", "friends", "friends")], [{ PostID: "p1", Visibility: "friends" }])).toEqual([]);
  expect(planCommentAudienceFixes([c("c1", "p1")], [{ PostID: "p1", Visibility: "everyone" }])).toEqual([]);
});

it("keeps an old 'none' post public with replies off", () => {
  expect(planCommentAudienceFixes([c("c1", "p1")], [{ PostID: "p1", Visibility: "none", WhoCanComment: "none" }])).toEqual([
    { PostID: "c1", Visibility: "everyone", WhoCanComment: "none" },
  ]);
});

it("skips comments whose thread cannot be found, and survives a cycle", () => {
  expect(planCommentAudienceFixes([c("c1", "gone")], [])).toEqual([]);
  expect(planCommentAudienceFixes([c("a", "b"), c("b", "a")], [{ PostID: "p1", Visibility: "me" }])).toEqual([]);
});
