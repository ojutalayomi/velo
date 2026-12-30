/** @jest-environment node */
import { createHmac } from "node:crypto";

import { sharedSecretMatches } from "@/lib/cronAuth";
import { isPaystackSignature } from "@/lib/paystack";
import { isBlockedWhenReadOnly } from "@/lib/readOnly";
import { addMonths, canRenew, formatPrice, nextExpiry, parseApplication, parsePackage, reminderDue } from "@/lib/verificationRules";

const d = (iso: string) => new Date(iso);

describe("periods", () => {
  it("adds calendar months, stopping at the end of a short month", () => {
    expect(addMonths(d("2027-01-31T10:00:00Z"), 1).toISOString()).toBe("2027-02-28T10:00:00.000Z");
    expect(addMonths(d("2026-12-30T10:00:00Z"), 12).toISOString()).toBe("2027-12-30T10:00:00.000Z");
    expect(addMonths(d("2026-11-30T10:00:00Z"), 3).toISOString()).toBe("2027-02-28T10:00:00.000Z");
  });
  it("adds to time that is left, and starts over when there is none", () => {
    const now = d("2027-01-10T00:00:00Z");
    expect(nextExpiry(d("2027-01-20T00:00:00Z"), 1, now)?.toISOString()).toBe("2027-02-20T00:00:00.000Z");
    expect(nextExpiry(d("2027-01-01T00:00:00Z"), 1, now)?.toISOString()).toBe("2027-02-10T00:00:00.000Z");
    expect(nextExpiry(null, null, now)).toBeNull();
  });
  it("opens renewal near the end only, so periods can't be piled up", () => {
    const now = d("2027-01-01T00:00:00Z");
    expect(canRenew(d("2027-01-31T00:00:00Z"), 1, now)).toBe(false);
    expect(canRenew(d("2027-01-15T00:00:00Z"), 1, now)).toBe(true);
    expect(canRenew(d("2027-01-31T00:00:00Z"), 12, now)).toBe(true);
    expect(canRenew(null, 12, now)).toBe(false);
  });
  it("reminds at 7 days and 1 day", () => {
    const end = d("2027-01-10T00:00:00Z");
    expect(reminderDue(end, d("2027-01-02T00:00:00Z"))).toBeNull();
    expect(reminderDue(end, d("2027-01-04T00:00:00Z"))).toBe(7);
    expect(reminderDue(end, d("2027-01-09T12:00:00Z"))).toBe(1);
    expect(reminderDue(end, end)).toBeNull();
  });
});

describe("forms", () => {
  const pkg = { name: "Monthly", description: "", kind: "individual", price: 250000, months: 1, active: true };
  it("accepts sensible packages", () => {
    expect(parsePackage(pkg).ok).toBe(true);
    expect(parsePackage({ ...pkg, price: 0, months: null }).ok).toBe(true);
  });
  it("refuses the rest", () => {
    for (const change of [{ name: " " }, { kind: "bot" }, { price: -1 }, { price: 1.5 }, { price: NaN }, { price: 5000 }, { price: "100" }, { months: 2 }, { months: null }]) {
      expect(parsePackage({ ...pkg, ...change }).ok).toBe(false);
    }
  });
  const form = { fullName: "Ada L", reason: "I write about machines a lot.", links: ["https://ada.example"] };
  it("needs a name, a reason and a real link", () => {
    expect(parseApplication(form, "individual").ok).toBe(true);
    expect(parseApplication(form, "organization").ok).toBe(false);
    expect(parseApplication({ ...form, organization: "Engines Ltd" }, "organization").ok).toBe(true);
    for (const links of [[], ["javascript:alert(1)"], ["nope"], Array(6).fill("https://a.example"), "https://a.example"]) {
      expect(parseApplication({ ...form, links }, "individual").ok).toBe(false);
    }
  });
  it("shows prices in naira", () => {
    expect(formatPrice(0)).toBe("Free");
    expect(formatPrice(250000)).toBe("₦2,500");
  });
});

describe("who may call", () => {
  it("checks the webhook signature against the raw body", () => {
    process.env.PAYSTACK_SECRET_KEY = "sk_test_x";
    const body = '{"event":"charge.success"}';
    const good = createHmac("sha512", "sk_test_x").update(body).digest("hex");
    expect(isPaystackSignature(body, good)).toBe(true);
    expect(isPaystackSignature(`${body} `, good)).toBe(false);
    expect(isPaystackSignature(body, null)).toBe(false);
    delete process.env.PAYSTACK_SECRET_KEY;
    expect(isPaystackSignature(body, createHmac("sha512", "").update(body).digest("hex"))).toBe(false);
  });
  it("lets the socket server in with the shared secret only", () => {
    expect(sharedSecretMatches("s1", "s1")).toBe(true);
    expect(sharedSecretMatches("s2", "s1")).toBe(false);
    expect(sharedSecretMatches("", "")).toBe(false);
  });
  it("keeps paying and stopping charges possible in read-only mode, but not applying", () => {
    expect(isBlockedWhenReadOnly("POST", "/api/webhooks/paystack")).toBe(false);
    expect(isBlockedWhenReadOnly("POST", "/api/verification/confirm")).toBe(false);
    expect(isBlockedWhenReadOnly("DELETE", "/api/verification/auto-renew")).toBe(false);
    expect(isBlockedWhenReadOnly("POST", "/api/verification")).toBe(true);
    expect(isBlockedWhenReadOnly("POST", "/api/verification/checkout")).toBe(true);
  });
});
