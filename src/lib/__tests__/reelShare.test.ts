import {
  MAX_REEL_STATUS_ITEMS,
  bucketOf,
  reelMediaFor,
  reelPath,
  reelShareBlockReason,
  reelStatusCaption,
  reelUrl,
  storageKeyOf,
} from "@/lib/reelShare";

const photo = "https://post-s.s3.us-east-1.amazonaws.com/2026/11/25/beach.jpg-1";

describe("reel links", () => {
  it("point at the reels page, starting at the post", () => {
    expect(reelPath("abc")).toBe("/explore/reel?start=abc");
    expect(reelPath("a b&c")).toBe("/explore/reel?start=a%20b%26c");
    expect(reelUrl("https://velo.app", "abc")).toBe("https://velo.app/explore/reel?start=abc");
    expect(reelUrl("https://velo.app//", "abc")).toBe("https://velo.app/explore/reel?start=abc");
  });
});

describe("reelShareBlockReason", () => {
  const ok = { Type: "post", Visibility: "everyone", Image: [photo] };

  it("lets a public post with a photo or video through", () => {
    expect(reelShareBlockReason(ok)).toBeNull();
  });

  it("treats the old 'none' visibility (public, replies off) as public", () => {
    expect(reelShareBlockReason({ ...ok, Visibility: "none" })).toBeNull();
    expect(reelShareBlockReason({ ...ok, Visibility: undefined })).toBeNull();
  });

  it.each([
    [{ Visibility: "friends" }, /public/],
    [{ Visibility: "me" }, /public/],
    [{ Type: "comment" }, /Only posts/],
    [{ Type: "repost" }, /Only posts/],
    [{ Image: [] }, /no photo or video/],
    [{ Image: [""] }, /no photo or video/],
    [{ Image: undefined }, /no photo or video/],
    [{ hidden: true }, /isn't available/],
    [{ scheduledFor: "2030-01-01T00:00:00.000Z" }, /isn't available/],
  ])("turns %j away", (change, reason) => {
    expect(reelShareBlockReason({ ...ok, ...change })).toMatch(reason);
  });
});

describe("reelMediaFor", () => {
  it("tells photos from videos, in order", () => {
    expect(reelMediaFor([photo, "https://post-s.s3.amazonaws.com/a/clip.mp4-2"])).toEqual([
      { url: photo, mediaType: "image" },
      { url: "https://post-s.s3.amazonaws.com/a/clip.mp4-2", mediaType: "video" },
    ]);
  });

  it("leaves out voice notes and audio files, and empty entries", () => {
    const media = reelMediaFor(["https://post-s.s3.amazonaws.com/a/note.mp3-3", "", photo, "https://x/y.m4a"]);
    expect(media.map((m) => m.url)).toEqual([photo]);
  });

  it("stops at the most a status can hold", () => {
    const many = Array.from({ length: MAX_REEL_STATUS_ITEMS + 4 }, (_, i) => `${photo}${i}`);
    expect(reelMediaFor(many)).toHaveLength(MAX_REEL_STATUS_ITEMS);
  });

  it("copes with nothing", () => {
    expect(reelMediaFor(undefined)).toEqual([]);
  });
});

describe("where a file lives", () => {
  it("reads the bucket from the host, for both address styles", () => {
    expect(bucketOf(photo)).toBe("post-s");
    expect(bucketOf("https://files-for-chat.s3.amazonaws.com/x")).toBe("files-for-chat");
  });

  it("has no bucket for other sites or junk", () => {
    expect(bucketOf("https://images.unsplash.com/photo-1")).toBeNull();
    expect(bucketOf("not a url")).toBeNull();
  });

  it("reads the decoded key from the path", () => {
    expect(storageKeyOf(photo)).toBe("2026/11/25/beach.jpg-1");
    expect(storageKeyOf("https://post-s.s3.amazonaws.com/a/wave%20one.mp4")).toBe("a/wave one.mp4");
    expect(storageKeyOf("https://post-s.s3.amazonaws.com/")).toBeNull();
    expect(storageKeyOf("junk")).toBeNull();
  });
});

describe("reelStatusCaption", () => {
  it("credits the author", () => {
    expect(reelStatusCaption("ada")).toBe("Reel by @ada");
    expect(reelStatusCaption("")).toBe("Reel");
  });
});
