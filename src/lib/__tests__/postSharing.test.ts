import { withStatusSharing } from "@/lib/postSharing";

const find = jest.fn();
const db = { userSettings: () => ({ find }) } as never;
const answer = (userIds: string[]) => find.mockReturnValue({ toArray: async () => userIds.map((userId) => ({ userId })) });

beforeEach(() => jest.clearAllMocks());

describe("withStatusSharing", () => {
  it("marks only the posts whose author turned sharing off", async () => {
    answer(["ada"]);
    const posts = [
      { PostID: "1", UserId: "ada" },
      { PostID: "2", UserId: "bob" },
      { PostID: "3", UserId: "ada" },
    ];
    const marked = await withStatusSharing(db, posts);
    expect(marked.map((p) => p.AllowStatusShare)).toEqual([false, undefined, false]);
    // Everyone else's posts are the very same objects.
    expect(marked[1]).toBe(posts[1]);
  });

  it("asks once for the whole page, for each author once", async () => {
    answer([]);
    await withStatusSharing(db, [{ UserId: "ada" }, { UserId: "ada" }, { UserId: "bob" }]);
    expect(find).toHaveBeenCalledTimes(1);
    expect(find).toHaveBeenCalledWith({ userId: { $in: ["ada", "bob"] }, allowStatusSharing: false }, expect.anything());
  });

  it("changes nothing when nobody turned it off", async () => {
    answer([]);
    const posts = [{ UserId: "ada" }];
    expect(await withStatusSharing(db, posts)).toBe(posts);
  });

  it("makes no query for an empty page or posts without an author", async () => {
    const posts: { UserId?: string }[] = [{}, { UserId: "" }];
    expect(await withStatusSharing(db, posts)).toBe(posts);
    expect(await withStatusSharing(db, [])).toEqual([]);
    expect(find).not.toHaveBeenCalled();
  });
});
