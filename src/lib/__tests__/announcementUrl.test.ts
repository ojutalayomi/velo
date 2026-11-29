import { isSafeUrl } from "@/lib/announcementUrl";

it("accepts app paths and https links", () => {
  expect(isSafeUrl("/home")).toBe(true);
  expect(isSafeUrl("https://example.com/a?b=1")).toBe(true);
});

it.each(["//evil.com", "/\\evil.com", "/\tevil.com", "http://x.com", "javascript:alert(1)", "/a b", "/a\nb"])(
  "rejects %j",
  (u) => expect(isSafeUrl(u)).toBe(false)
);
