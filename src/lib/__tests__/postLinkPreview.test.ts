import { linkOnlyPostUrl } from "../postLinkPreview";

const base = { Caption: "", Image: [], Type: "post" } as Parameters<typeof linkOnlyPostUrl>[0];

describe("linkOnlyPostUrl", () => {
  it("returns the url of a post that is only a link", () => {
    expect(linkOnlyPostUrl({ ...base, Caption: "  https://example.com/a?b=1  " })).toBe("https://example.com/a?b=1");
  });
  it("ignores posts with other text, several words or no link", () => {
    expect(linkOnlyPostUrl({ ...base, Caption: "look https://example.com" })).toBeNull();
    expect(linkOnlyPostUrl({ ...base, Caption: "https://a.com https://b.com" })).toBeNull();
    expect(linkOnlyPostUrl({ ...base, Caption: "hello" })).toBeNull();
  });
  it("ignores posts that have media, a gif, a poll, or are reposts", () => {
    const Caption = "https://example.com";
    expect(linkOnlyPostUrl({ ...base, Caption, Image: ["x.jpg"] })).toBeNull();
    expect(linkOnlyPostUrl({ ...base, Caption, Gif: { id: "1" } } as never)).toBeNull();
    expect(linkOnlyPostUrl({ ...base, Caption, Poll: { question: "q" } } as never)).toBeNull();
    expect(linkOnlyPostUrl({ ...base, Caption, Type: "repost" })).toBeNull();
  });
});
