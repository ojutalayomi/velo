import { captionLink } from "../postLinkPreview";

const base = { Caption: "", Image: [], Type: "post" } as Parameters<typeof captionLink>[0];

describe("captionLink", () => {
  it("treats a caption that is only a link as link-only", () => {
    expect(captionLink({ ...base, Caption: "  https://example.com/a?b=1  " })).toEqual({
      url: "https://example.com/a?b=1",
      linkOnly: true,
    });
  });

  it("finds the first link in a caption that has words too, and keeps the words", () => {
    expect(captionLink({ ...base, Caption: "look https://example.com/a now" })).toEqual({
      url: "https://example.com/a",
      linkOnly: false,
    });
    expect(captionLink({ ...base, Caption: "first https://a.com then https://b.com" })?.url).toBe("https://a.com");
    expect(captionLink({ ...base, Caption: "https://a.com and https://b.com" })).toEqual({
      url: "https://a.com",
      linkOnly: false,
    });
  });

  it("leaves out punctuation that follows the link in a sentence", () => {
    expect(captionLink({ ...base, Caption: "Read this: https://example.com/post." })?.url).toBe("https://example.com/post");
    expect(captionLink({ ...base, Caption: "(see https://example.com/a)," })?.url).toBe("https://example.com/a");
    expect(captionLink({ ...base, Caption: "https://example.com/a?x=1&y=2!" })).toMatchObject({ linkOnly: true });
  });

  it("finds a link on a later line", () => {
    expect(captionLink({ ...base, Caption: "My notes\n\nhttps://example.com/notes" })).toEqual({
      url: "https://example.com/notes",
      linkOnly: false,
    });
  });

  it("ignores captions with no link", () => {
    expect(captionLink({ ...base, Caption: "hello" })).toBeNull();
    expect(captionLink({ ...base, Caption: "" })).toBeNull();
    expect(captionLink({ ...base, Caption: "visit https:// soon" })).toBeNull();
    // Mentions and hashtags are not links to preview.
    expect(captionLink({ ...base, Caption: "hi @someone #tag" })).toBeNull();
  });

  it("ignores posts that have media, a gif, a poll, or are reposts or quotes", () => {
    for (const Caption of ["https://example.com", "look https://example.com"]) {
      expect(captionLink({ ...base, Caption, Image: ["x.jpg"] })).toBeNull();
      expect(captionLink({ ...base, Caption, Gif: { id: "1" } } as never)).toBeNull();
      expect(captionLink({ ...base, Caption, Poll: { question: "q" } } as never)).toBeNull();
      expect(captionLink({ ...base, Caption, Type: "repost" })).toBeNull();
      expect(captionLink({ ...base, Caption, Type: "quote" })).toBeNull();
    }
  });
});
