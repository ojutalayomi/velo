import { commentKey, initialThread, orderFor, threadReducer, type ThreadState } from "@/lib/commentThread";
import type { ClientPostSchema } from "@/lib/types/type";

const comment = (id: string, parent: string, over: Partial<ClientPostSchema> = {}) =>
  ({ _id: id, PostID: id, ParentId: parent, Caption: id, NoOfComment: 0, ...over }) as ClientPostSchema;

const ids = (state: ThreadState, parent: string) => state.branches[parent]?.items.map(commentKey);

describe("comment thread", () => {
  it("reads comments newest first and replies oldest first", () => {
    expect(orderFor("post", "post")).toBe("desc");
    expect(orderFor("c1", "post")).toBe("asc");
  });

  it("adds a page, remembers how far the server got, and skips what it already has", () => {
    let s = initialThread("post");
    s = threadReducer(s, { type: "loading", parentId: "post" });
    expect(s.branches.post).toMatchObject({ loading: true, started: true });
    s = threadReducer(s, { type: "page", parentId: "post", comments: [comment("a", "post"), comment("b", "post")], hasMore: true });
    s = threadReducer(s, { type: "page", parentId: "post", comments: [comment("b", "post"), comment("c", "post")], hasMore: false });
    expect(ids(s, "post")).toEqual(["a", "b", "c"]);
    expect(s.branches.post).toMatchObject({ skip: 4, hasMore: false, loading: false });
  });

  it("stops paging when a page comes back empty, whatever the server says", () => {
    let s = threadReducer(initialThread("post"), { type: "page", parentId: "post", comments: [], hasMore: true });
    expect(s.branches.post.hasMore).toBe(false);
    s = threadReducer(s, { type: "failed", parentId: "post", error: "Nope" });
    expect(s.branches.post).toMatchObject({ error: "Nope", hasMore: false, loading: false });
  });

  it("puts a new comment on the post at the top, once, and counts it", () => {
    let s = threadReducer(initialThread("post"), { type: "page", parentId: "post", comments: [comment("a", "post")], hasMore: false });
    s = threadReducer(s, { type: "live", comment: comment("n", "post") });
    s = threadReducer(s, { type: "live", comment: comment("n", "post") }); // the echo of your own
    expect(ids(s, "post")).toEqual(["n", "a"]);
    expect(s.added).toBe(1);
  });

  describe("replies", () => {
    const withComment = () =>
      threadReducer(initialThread("post"), {
        type: "page",
        parentId: "post",
        comments: [comment("c1", "post", { NoOfComment: 2 })],
        hasMore: false,
      });

    it("opens and closes a comment's replies", () => {
      let s = withComment();
      s = threadReducer(s, { type: "toggle", commentId: "c1" });
      expect(s.open).toEqual(["c1"]);
      s = threadReducer(s, { type: "open", commentId: "c1" }); // already open
      expect(s.open).toEqual(["c1"]);
      s = threadReducer(s, { type: "toggle", commentId: "c1" });
      expect(s.open).toEqual([]);
    });

    it("keeps replies in the order they were written", () => {
      let s = withComment();
      s = threadReducer(s, { type: "page", parentId: "c1", comments: [comment("r1", "c1"), comment("r2", "c1")], hasMore: false });
      expect(ids(s, "c1")).toEqual(["r1", "r2"]);
    });

    it("appends a live reply when all the replies are showing, and raises the comment's count", () => {
      let s = withComment();
      s = threadReducer(s, { type: "page", parentId: "c1", comments: [comment("r1", "c1")], hasMore: false });
      s = threadReducer(s, { type: "live", comment: comment("r2", "c1") });
      s = threadReducer(s, { type: "live", comment: comment("r2", "c1") });
      expect(ids(s, "c1")).toEqual(["r1", "r2"]);
      expect(s.branches.post.items[0].NoOfComment).toBe(3);
      expect(s.added).toBe(0); // only comments on the post itself count towards its total
    });

    it("only raises the count when the replies aren't loaded, or more are still to come", () => {
      let s = threadReducer(withComment(), { type: "live", comment: comment("r9", "c1") });
      expect(s.branches.c1).toBeUndefined();
      expect(s.branches.post.items[0].NoOfComment).toBe(3);

      s = threadReducer(s, { type: "page", parentId: "c1", comments: [comment("r1", "c1")], hasMore: true });
      s = threadReducer(s, { type: "live", comment: comment("r10", "c1") });
      expect(ids(s, "c1")).toEqual(["r1"]);
      expect(s.branches.post.items[0].NoOfComment).toBe(4);
    });

    it("finds the replied-to comment even when it is itself a reply", () => {
      let s = withComment();
      s = threadReducer(s, { type: "page", parentId: "c1", comments: [comment("r1", "c1")], hasMore: false });
      s = threadReducer(s, { type: "live", comment: comment("rr", "r1") });
      expect(s.branches.c1.items[0].NoOfComment).toBe(1);
    });
  });

  it("starts over for another post", () => {
    let s = threadReducer(initialThread("post"), { type: "page", parentId: "post", comments: [comment("a", "post")], hasMore: false });
    s = threadReducer(s, { type: "reset", rootId: "other" });
    expect(s).toEqual(initialThread("other"));
  });
});
