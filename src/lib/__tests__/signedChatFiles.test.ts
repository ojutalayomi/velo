/** @jest-environment node */
import { signAttachments, signingKeyId, signingWindowStart, SIGN_WINDOW_MS, LINK_LIFETIME_SECONDS } from "@/lib/signedChatFiles";

const T0 = Date.UTC(2026, 0, 1, 3, 30);
const att = (key: string) => ({ key, url: `https://files-for-chat.s3.amazonaws.com/${key}`, name: key });

beforeEach(() => {
  process.env.AWS_REGION = "us-east-1";
  process.env.AWS_ACCESS_KEY_ID = "AKIADUMMYDUMMYDUMMY";
  process.env.AWS_SECRET_ACCESS_KEY = "dummy";
});

it("gives the identical link anywhere inside a window, and a new one in the next", async () => {
  const [a] = await signAttachments([att("a.png")], T0);
  const [b] = await signAttachments([att("a.png")], T0 + 5 * 3600_000);
  const [c] = await signAttachments([att("a.png")], T0 + SIGN_WINDOW_MS);
  expect(a.url).toBe(b.url);
  expect(c.url).not.toBe(a.url);
});

it("signs from the window start and lives for three windows", async () => {
  const [a] = await signAttachments([att("a.png")], T0);
  const url = new URL(a.url);
  expect(url.searchParams.get("X-Amz-Date")).toBe("20260101T000000Z");
  expect(url.searchParams.get("X-Amz-Expires")).toBe(String(LINK_LIFETIME_SECONDS));
  expect(url.searchParams.get("X-Amz-Signature")).toBeTruthy();
  expect(signingWindowStart(T0).toISOString()).toBe("2026-01-01T00:00:00.000Z");
});

it("keeps failed uploads empty, reads legacy rows by url, and does not mutate the input", async () => {
  const input = [att("k1"), { key: "k2", url: "", name: "x" }, { url: "https://files-for-chat.s3.amazonaws.com/old%20name.png" }];
  const out = await signAttachments(input, T0);
  expect(out[0].url).toContain("X-Amz-Signature=");
  expect(out[1].url).toBe("");
  expect(out[2].url).toMatch(/old%20name\.png\?/);
  expect(input[0].url).toBe("https://files-for-chat.s3.amazonaws.com/k1");
});

it("signs with our own key even when the host injects its own AWS_ACCESS_KEY_ID", () => {
  process.env.AWS_ACCESS_KEY_ = "AKIAOURKEYOURKEYOURK";
  process.env.AWS_ACCESS_KEY_ID = "ASIAINJECTEDBYTHEHOST";
  expect(signingKeyId()).toBe("AKIAOURKEYOURKEYOURK");
  delete process.env.AWS_ACCESS_KEY_;
  expect(signingKeyId()).toBe("ASIAINJECTEDBYTHEHOST");
});
