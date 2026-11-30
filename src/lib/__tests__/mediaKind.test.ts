/** @jest-environment node */
import { ObjectId } from "mongodb";

import { INCLUDE_UNTAGGED_MEDIA, mediaKindClause } from "@/lib/exploreFeed";
import { planMediaKindUpdates, toBulkOps, UNTAGGED, UNTAGGED_MEDIA, UNTAGGED_TEXT_ONLY } from "@/lib/mediaKindBackfill";
import { IMAGE_URL_PATTERN, isImageUrl, mediaKindOf } from "@/lib/mediaType";

describe("mediaKindOf (must agree with the socket server's copy)", () => {
  it.each([
    ["https://post-s.s3.amazonaws.com/2026/1/2/u/a-1.jpg", "image"],
    ["https://post-s.s3.amazonaws.com/a.PNG", "image"],
    ["https://post-s.s3.amazonaws.com/a.webp?X-Amz=1", "image"],
    ["https://images.unsplash.com/photo-123", "image"],
    ["https://post-s.s3.amazonaws.com/a.mp4", "video"],
    ["https://x/clip.webm", "video"],
    ["https://x/voice.mp3", "video"],
    ["https://x/noextension", "video"],
  ])("%s is %s", (url, kind) => {
    expect(mediaKindOf([url])).toBe(kind);
    expect(isImageUrl(url)).toBe(kind === "image");
  });

  it("is decided by the first link only, and absent without media", () => {
    expect(mediaKindOf(["https://x/a.mp4", "https://x/b.jpg"])).toBe("video");
    expect(mediaKindOf([])).toBeUndefined();
    expect(mediaKindOf(undefined)).toBeUndefined();
    expect(mediaKindOf([""])).toBeUndefined();
    expect(mediaKindOf([42])).toBeUndefined();
  });

  it("uses the same image pattern the socket server copied", () => {
    expect(IMAGE_URL_PATTERN).toContain("png|jpe?g|gif|webp|bmp|svg|tiff?|avif");
    expect(IMAGE_URL_PATTERN).toContain("images\\.unsplash\\.com|i\\.imgur\\.com|cdn\\.pixabay\\.com|lh[0-9]+\\.googleusercontent\\.com|pbs\\.twimg\\.com");
  });
});

describe("mediaKindClause", () => {
  it("adds nothing to the all tab", () => {
    expect(mediaKindClause("all")).toEqual({});
  });

  it("reads only the stored kind now that every post is tagged", () => {
    expect(INCLUDE_UNTAGGED_MEDIA).toBe(false);
    expect(mediaKindClause("photos")).toEqual({ MediaKind: "image" });
    expect(mediaKindClause("videos")).toEqual({ MediaKind: "video" });
  });

  it("never falls back to testing the first link, so the kind index serves the whole query", () => {
    for (const filter of ["photos", "videos"] as const) {
      const text = JSON.stringify(mediaKindClause(filter));
      expect(text).not.toContain("$regex");
      expect(text).not.toContain("$or");
      expect(text).not.toContain("Image.0");
    }
  });
});

describe("backfill", () => {
  const id = (n: number) => new ObjectId(n.toString(16).padStart(24, "0"));

  it("tags each document from its first link and skips what it cannot read", () => {
    const { updates, skipped } = planMediaKindUpdates([
      { _id: id(1), Image: ["https://x/a.jpg"] },
      { _id: id(2), Image: ["https://x/a.mp4", "https://x/b.jpg"] },
      { _id: id(3), Image: [null] },
      { _id: id(4), Image: "not a list" },
    ]);
    expect(updates).toEqual([
      { _id: id(1), MediaKind: "image" },
      { _id: id(2), MediaKind: "video" },
    ]);
    expect(skipped).toBe(2);
  });

  it("never overwrites a kind set in the meantime", () => {
    const [op] = toBulkOps([{ _id: id(1), MediaKind: "image" }]);
    expect(op.updateOne.filter).toEqual({ _id: id(1), MediaKind: { $exists: false } });
    expect(op.updateOne.update).toEqual({ $set: { MediaKind: "image" } });
  });

  it("splits untagged posts into those with media and those without, covering all of them", () => {
    expect(UNTAGGED).toEqual({ MediaKind: { $exists: false } });
    expect(UNTAGGED_MEDIA).toEqual({ MediaKind: { $exists: false }, "Image.0": { $exists: true } });
    expect(UNTAGGED_TEXT_ONLY).toEqual({ MediaKind: { $exists: false }, "Image.0": { $exists: false } });
  });
});
