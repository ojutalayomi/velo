import { MAX_ANCESTORS, nextAncestorId } from "@/lib/threadChain";

const comment = (PostID: string, ParentId: string) => ({ PostID, ParentId, Type: "comment" });
const root = { PostID: "root", ParentId: "", Type: "post" };

describe("nextAncestorId", () => {
  it("starts from the opened comment's parent", () => {
    expect(nextAncestorId(comment("c2", "c1"), [])).toBe("c1");
  });

  it("keeps climbing from the highest post loaded, not stopping at the first parent", () => {
    const c3 = comment("c3", "c2");
    const c2 = comment("c2", "c1");
    const c1 = comment("c1", "root");
    expect(nextAncestorId(c3, [])).toBe("c2");
    expect(nextAncestorId(c3, [c2])).toBe("c1");
    expect(nextAncestorId(c3, [c1, c2])).toBe("root");
  });

  it("stops at the post that started the thread", () => {
    expect(nextAncestorId(comment("c1", "root"), [root])).toBeNull();
  });

  it("has nothing above an ordinary post, or before anything is open", () => {
    expect(nextAncestorId(root, [])).toBeNull();
    expect(nextAncestorId(undefined, [])).toBeNull();
    expect(nextAncestorId(null, [])).toBeNull();
  });

  it("does not loop when a parent points back down the chain", () => {
    const a = comment("a", "b");
    const b = comment("b", "a");
    expect(nextAncestorId(a, [b])).toBeNull();
  });

  it("stops after a sane number of levels", () => {
    // Ancestors are held top of the thread first: p(n-1) is the highest, p0 sits just above the post.
    const chain = (n: number) =>
      Array.from({ length: n }, (_, i) => comment(`p${n - 1 - i}`, `p${n - i}`));
    expect(nextAncestorId(comment("start", "p0"), chain(MAX_ANCESTORS - 1))).toBe(`p${MAX_ANCESTORS - 1}`);
    expect(nextAncestorId(comment("start", "p0"), chain(MAX_ANCESTORS))).toBeNull();
  });
});
