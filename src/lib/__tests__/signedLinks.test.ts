import { fetchFreshLinks, staleMessageIds } from "@/lib/chatFileLinks";
import { linkExpiresAt, needsFreshLink, REFRESH_MARGIN_MS } from "@/lib/signedLinks";
import type { MessageAttributes } from "@/lib/types/type";

const base = "https://files-for-chat.s3.us-east-1.amazonaws.com/a/b.png";
const signed = (date: string, expires: number) => `${base}?X-Amz-Date=${date}&X-Amz-Expires=${expires}&X-Amz-Signature=x`;
const NOW = Date.UTC(2026, 0, 2, 0, 0, 0);

describe("needsFreshLink", () => {
  it("reads when a signed link ends", () => {
    expect(linkExpiresAt(signed("20260101T000000Z", 129600))).toBe(Date.UTC(2026, 0, 2, 12));
    expect(linkExpiresAt(base)).toBeNull();
  });
  it("keeps a link with plenty of time left", () => {
    expect(needsFreshLink(signed("20260101T120000Z", 129600), NOW)).toBe(false);
  });
  it("replaces a link that expired or is about to", () => {
    expect(needsFreshLink(signed("20251230T000000Z", 3600), NOW)).toBe(true);
    expect(needsFreshLink(signed("20260101T000000Z", 24 * 3600 + 60), NOW)).toBe(true); // < margin left
    expect(REFRESH_MARGIN_MS).toBe(3600_000);
  });
  it("replaces an unsigned chat file link (saved before files were private)", () => {
    expect(needsFreshLink("https://files-for-chat.s3.amazonaws.com/a.png", NOW)).toBe(true);
  });
  it("leaves every other link alone", () => {
    expect(needsFreshLink("https://post-s.s3.amazonaws.com/a.png", NOW)).toBe(false);
    expect(needsFreshLink("https://static.klipy.com/x.gif", NOW)).toBe(false);
    expect(needsFreshLink("", NOW)).toBe(false);
    expect(needsFreshLink(undefined, NOW)).toBe(false);
  });
});

const msg = (id: string, url: string, extra: Partial<MessageAttributes> = {}) =>
  ({ _id: id, attachments: [{ key: "k", name: "n", type: "image/png", url }], ...extra }) as unknown as MessageAttributes;

describe("staleMessageIds", () => {
  it("lists stale messages newest first, skipping view once and ones to skip", () => {
    const fresh = signed("20260101T120000Z", 129600);
    const old = signed("20251230T000000Z", 3600);
    const ids = staleMessageIds(
      [msg("a", old), msg("b", fresh), msg("c", old), msg("d", old, { viewOnce: true } as never), msg("e", old)],
      NOW,
      (id) => id === "e"
    );
    expect(ids).toEqual(["c", "a"]);
  });
});

describe("fetchFreshLinks", () => {
  it("posts ids in batches of 50 and merges the answers", async () => {
    const fetcher = jest
      .fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ links: { m0: [{ key: "k", url: "u0" }] } }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ links: { m50: [{ key: "k", url: "u50" }] } }) });
    const ids = Array.from({ length: 51 }, (_, i) => `m${i}`);
    const out = await fetchFreshLinks(ids, fetcher as never);
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(JSON.parse(fetcher.mock.calls[0][1].body).messageIds).toHaveLength(50);
    expect(Object.keys(out)).toEqual(["m0", "m50"]);
  });
  it("ignores a failed batch", async () => {
    const fetcher = jest.fn().mockResolvedValue({ ok: false });
    expect(await fetchFreshLinks(["m1"], fetcher as never)).toEqual({});
  });
});
