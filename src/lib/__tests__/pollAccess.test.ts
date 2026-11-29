/** @jest-environment node */
import { loadPostPoll } from "@/lib/pollAccess";

const poll = { question: "Q", options: ["a", "b"], multiple: false };

function db(post: object | null, mutual = false) {
  return {
    posts: () => ({ findOne: async () => post }),
    postsShares: () => ({ findOne: async () => null }),
    postsComments: () => ({ findOne: async () => null }),
    followers: () => ({
      find: () => ({ toArray: async () => (mutual ? [{ followedId: "author", followerId: "author" }] : []) }),
    }),
  } as never;
}
const post = (extra: object) => ({ PostID: "p", UserId: "author", Type: "post", Poll: poll, ...extra });

it("shows a public post's poll to anyone", async () => {
  expect(await loadPostPoll(db(post({ Visibility: "everyone" })), "p", "stranger")).toEqual(poll);
});

it("hides the poll on a private post from everyone but its author", async () => {
  expect(await loadPostPoll(db(post({ Visibility: "me" })), "p", "stranger")).toBeNull();
  expect(await loadPostPoll(db(post({ Visibility: "me" })), "p", "author")).toEqual(poll);
});

it("hides the poll on a friends-only post from someone who is not a friend", async () => {
  expect(await loadPostPoll(db(post({ Visibility: "friends" })), "p", "stranger")).toBeNull();
});

it("hides the poll of a scheduled or admin-hidden post, and of a post with no poll", async () => {
  expect(await loadPostPoll(db(post({ scheduledFor: "2099-01-01" })), "p", "stranger")).toBeNull();
  expect(await loadPostPoll(db(post({ hidden: true })), "p", "stranger")).toBeNull();
  expect(await loadPostPoll(db(post({ Poll: undefined })), "p", "stranger")).toBeNull();
  expect(await loadPostPoll(db(null), "p", "stranger")).toBeNull();
});
