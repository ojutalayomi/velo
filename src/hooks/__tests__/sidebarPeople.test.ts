import { voicesFromPosts } from "@/hooks/useHashtagVoices";
import { pickPeople } from "@/hooks/useSidebarPeople";

describe("pickPeople", () => {
  it("returns the requested number, each person once, without changing the input", () => {
    const rows = [1, 2, 3, 4, 5, 6, 7];
    const picked = pickPeople(rows, 5, () => 0.3);
    expect(picked).toHaveLength(5);
    expect(new Set(picked).size).toBe(5);
    expect(rows).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });

  it("gives a different order for a different roll", () => {
    const rows = [1, 2, 3, 4, 5, 6, 7, 8];
    expect(pickPeople(rows, 5, () => 0)).not.toEqual(pickPeople(rows, 5, () => 0.99));
  });
});

describe("voicesFromPosts", () => {
  const post = (UserId: string, extra: Record<string, unknown> = {}) => ({ UserId, Username: `u${UserId}`, ...extra });

  it("ranks authors by posts, skips yourself and people you follow, and says how many", () => {
    const voices = voicesFromPosts(
      [post("a"), post("b"), post("b"), post("me"), post("c", { IsFollowing: true }), { UserId: "x" }],
      "velo",
      "me"
    );
    expect(voices.map((v) => v._id)).toEqual(["b", "a"]);
    expect(voices[0].note).toBe("2 posts in #velo");
    expect(voices[1].note).toBe("1 post in #velo");
  });

  it("caps the list", () => {
    const posts = Array.from({ length: 12 }, (_, i) => post(String(i)));
    expect(voicesFromPosts(posts, "t", "me")).toHaveLength(5);
  });
});
