import {
  COMMENT_MEDIA_ACCEPT,
  commentMediaItems,
  commentMediaKind,
  MAX_COMMENT_MEDIA,
  MAX_COMMENT_MEDIA_BYTES,
  pickCommentMedia,
} from "../commentMedia";

const file = (name: string, type: string, size = 1000) => ({ name, type, size }) as File;

describe("pickCommentMedia", () => {
  it("accepts photos and videos", () => {
    const { accepted, problems } = pickCommentMedia(
      [],
      [file("a.png", "image/png"), file("b.mp4", "video/mp4")]
    );
    expect(accepted).toHaveLength(2);
    expect(problems).toEqual([]);
  });

  it("refuses types a comment can't carry, naming the file", () => {
    const { accepted, problems } = pickCommentMedia(
      [],
      [
        file("song.mp3", "audio/mpeg"),
        file("logo.svg", "image/svg+xml"),
        file("cv.pdf", "application/pdf"),
        file("ok.jpg", "image/jpeg"),
      ]
    );
    expect(accepted.map((f) => f.name)).toEqual(["ok.jpg"]);
    expect(problems).toHaveLength(3);
    expect(problems[0]).toContain("song.mp3");
  });

  it("refuses a file over the size limit", () => {
    const { accepted, problems } = pickCommentMedia(
      [],
      [file("huge.mp4", "video/mp4", MAX_COMMENT_MEDIA_BYTES + 1)]
    );
    expect(accepted).toEqual([]);
    expect(problems[0]).toMatch(/huge\.mp4 is too large/);
  });

  it("stops at the limit counting what is already attached, with one message", () => {
    const existing = Array.from({ length: MAX_COMMENT_MEDIA - 1 }, (_, i) =>
      file(`e${i}.png`, "image/png")
    );
    const { accepted, problems } = pickCommentMedia(existing, [
      file("x.png", "image/png"),
      file("y.png", "image/png"),
      file("z.png", "image/png"),
    ]);
    expect(accepted.map((f) => f.name)).toEqual(["x.png"]);
    expect(problems).toEqual([`A comment can have up to ${MAX_COMMENT_MEDIA} photos or videos.`]);
  });

  it("offers only supported types to the file picker", () => {
    expect(COMMENT_MEDIA_ACCEPT).toContain("image/png");
    expect(COMMENT_MEDIA_ACCEPT).toContain("video/mp4");
    expect(COMMENT_MEDIA_ACCEPT).not.toContain("audio");
    expect(COMMENT_MEDIA_ACCEPT).not.toContain("svg");
  });
});

describe("commentMediaKind", () => {
  const base = "https://post-s.s3.amazonaws.com/2026/12/11/abc/";

  it("tells photos from videos by the extension, whatever its case", () => {
    for (const name of [
      "a.jpg",
      "a.JPEG",
      "a.png",
      "a.gif",
      "a.webp",
      "a.avif",
      "a.heic",
      "a.heif",
    ]) {
      expect(commentMediaKind(base + name)).toBe("image");
    }
    for (const name of ["a.mp4", "a.m4v", "a.webm", "a.MOV"]) {
      expect(commentMediaKind(base + name)).toBe("video");
    }
  });

  it("ignores a query string or fragment, and reads names that were percent-encoded", () => {
    expect(commentMediaKind(`${base}my%20photo-ab12.png?v=2#top`)).toBe("image");
    expect(commentMediaKind(`${base}clip.mp4?X-Amz-Signature=abc`)).toBe("video");
  });

  it("does not show what a comment can't carry or what isn't an https link", () => {
    expect(commentMediaKind(`${base}song.mp3`)).toBeNull();
    expect(commentMediaKind(`${base}logo.svg`)).toBeNull();
    expect(commentMediaKind(`${base}readme`)).toBeNull();
    expect(commentMediaKind("http://post-s.s3.amazonaws.com/a.png")).toBeNull();
    expect(commentMediaKind("javascript:alert(1)//a.png")).toBeNull();
    expect(commentMediaKind("/uploads/a.png")).toBeNull();
    expect(commentMediaKind("")).toBeNull();
  });
});

describe("commentMediaItems", () => {
  const url = (name: string) => `https://post-s.s3.amazonaws.com/2026/12/11/abc/${name}`;

  it("keeps the order, with each link's kind", () => {
    expect(commentMediaItems([url("a.png"), url("b.mp4")])).toEqual([
      { url: url("a.png"), kind: "image" },
      { url: url("b.mp4"), kind: "video" },
    ]);
  });

  it("skips links that can't be shown, without disturbing the rest", () => {
    expect(
      commentMediaItems([url("song.mp3"), "not a url", url("a.png"), 42 as unknown as string])
    ).toEqual([{ url: url("a.png"), kind: "image" }]);
  });

  it("stops at the most a comment can carry", () => {
    const many = Array.from({ length: MAX_COMMENT_MEDIA + 3 }, (_, n) => url(`p${n}.png`));
    expect(commentMediaItems(many)).toHaveLength(MAX_COMMENT_MEDIA);
  });

  it("is empty for a comment with no media", () => {
    expect(commentMediaItems([])).toEqual([]);
    expect(commentMediaItems(undefined)).toEqual([]);
    expect(commentMediaItems(null)).toEqual([]);
  });
});
