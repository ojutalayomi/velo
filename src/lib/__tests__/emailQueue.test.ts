/** @jest-environment node */
import { enqueueEmail, sendEmail } from "@/lib/email";

const mail = { to: "a@b.co", subject: "Hi", html: "<p>x</p>" };
const ok = (body: unknown, status = 202) => Promise.resolve(new Response(JSON.stringify(body), { status }));

describe("email queue", () => {
  const env = { ...process.env };
  afterEach(() => {
    process.env = { ...env };
    jest.restoreAllMocks();
  });

  it("does nothing when the service is not configured", async () => {
    delete process.env.EMAIL_SERVICE_URL;
    delete process.env.EMAIL_INTERNAL_SECRET;
    const f = jest.fn();
    expect(await enqueueEmail(mail, f as unknown as typeof fetch)).toBeNull();
    expect(f).not.toHaveBeenCalled();
  });

  it("posts to /enqueue with the secret", async () => {
    process.env.EMAIL_SERVICE_URL = "http://svc.test/";
    process.env.EMAIL_INTERNAL_SECRET = "s";
    const f = jest.fn(() => ok({ id: "j1" }));
    expect(await enqueueEmail(mail, f as unknown as typeof fetch, "key-1")).toEqual({ id: "j1" });
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("http://svc.test/enqueue");
    expect((init.headers as Record<string, string>)["x-email-secret"]).toBe("s");
    expect(JSON.parse(String(init.body))).toMatchObject({ to: "a@b.co", idempotencyKey: "key-1" });
  });

  it("throws when the service refuses", async () => {
    process.env.EMAIL_SERVICE_URL = "http://svc.test";
    process.env.EMAIL_INTERNAL_SECRET = "s";
    await expect(enqueueEmail(mail, (() => ok({ error: "nope" }, 401)) as unknown as typeof fetch)).rejects.toThrow("nope");
  });

  it("sendEmail falls back to Resend when the queue is down", async () => {
    process.env.EMAIL_SERVICE_URL = "http://svc.test";
    process.env.EMAIL_INTERNAL_SECRET = "s";
    process.env.RESEND_API_KEY = "k";
    jest.spyOn(console, "warn").mockImplementation(() => {});
    const f = jest
      .spyOn(globalThis, "fetch")
      .mockRejectedValueOnce(new Error("ECONNREFUSED"))
      .mockImplementationOnce(() => ok({ id: "resend-1" }, 200));
    expect(await sendEmail(mail)).toEqual({ id: "resend-1" });
    expect(String(f.mock.calls[1][0])).toContain("api.resend.com");
    // the same key goes to the queue and to Resend, so a late-accepted enqueue can't mail twice
    const queuedKey = JSON.parse(String((f.mock.calls[0][1] as RequestInit).body)).idempotencyKey;
    expect(queuedKey).toBeTruthy();
    expect(((f.mock.calls[1][1] as RequestInit).headers as Record<string, string>)["Idempotency-Key"]).toBe(queuedKey);
  });
});
