import { sidebarContextFor } from "@/lib/sidebarContext";

describe("sidebarContextFor", () => {
  it("knows the main pages", () => {
    expect(sidebarContextFor("/home")).toEqual({ kind: "home" });
    expect(sidebarContextFor("/")).toEqual({ kind: "home" });
    expect(sidebarContextFor("/explore/reel")).toEqual({ kind: "discover" });
    expect(sidebarContextFor("/search")).toEqual({ kind: "discover" });
    expect(sidebarContextFor("/bookmarks")).toEqual({ kind: "other" });
  });

  it("reads the hashtag, decoded", () => {
    expect(sidebarContextFor("/hashtag/velo")).toEqual({ kind: "hashtag", tag: "velo" });
    expect(sidebarContextFor("/hashtag/caf%C3%A9")).toEqual({ kind: "hashtag", tag: "café" });
  });

  it("treats a single unknown segment as a profile, and a post under it as a post", () => {
    expect(sidebarContextFor("/ayo")).toEqual({ kind: "profile", username: "ayo" });
    expect(sidebarContextFor("/ayo/connections")).toEqual({ kind: "profile", username: "ayo" });
    expect(sidebarContextFor("/ayo/posts/123")).toEqual({ kind: "post", username: "ayo" });
  });

  it("copes with null and bad escapes", () => {
    expect(sidebarContextFor(null)).toEqual({ kind: "home" });
    expect(sidebarContextFor("/%E0%A4%A")).toEqual({ kind: "profile", username: "%E0%A4%A" });
  });
});
