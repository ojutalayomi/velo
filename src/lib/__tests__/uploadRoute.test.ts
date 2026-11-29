/** @jest-environment node */
import { POST } from "@/app/api/upload/route";

const session = jest.fn();
jest.mock("@/lib/auth", () => ({ getSessionUserId: () => session() }));

const call = (payload: unknown, headers: Record<string, string> = {}) =>
  POST(
    new Request("http://localhost/api/upload", {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: typeof payload === "string" ? payload : JSON.stringify(payload),
    })
  );

const policyOf = async (res: Response) => {
  const { url, fields } = await res.json();
  const policy = JSON.parse(Buffer.from(fields.Policy, "base64").toString());
  return { url, fields, conditions: policy.conditions as unknown[] };
};

beforeEach(() => {
  session.mockReset();
  process.env.AWS_REGION = "us-east-1";
  process.env.AWS_ACCESS_KEY_ = "AKIADUMMYDUMMYDUMMY";
  process.env.AWS_SECRET_ACCESS_KEY = "dummy";
});

it("signs only what the rules approved, whatever the client asked for", async () => {
  session.mockResolvedValue("user1");
  const res = await call({ filename: "../../a.html", contentType: "image/png", bucketName: "post-s" });
  expect(res.status).toBe(200);
  const { url, fields, conditions } = await policyOf(res);
  expect(url).toContain("/post-s");
  expect(fields.key).toMatch(/^\d{4}\/\d+\/\d+\/a-[0-9a-f]{16}\.png$/);
  expect(fields.key).not.toContain("..");
  expect(conditions).toEqual(expect.arrayContaining([{ bucket: "post-s" }, { "Content-Type": "image/png" }, ["content-length-range", 1, 10 * 1024 * 1024]]));
  expect(JSON.stringify(conditions)).not.toContain("starts-with");
});

it("does not make the object public by itself: reading is the bucket policy's job", async () => {
  session.mockResolvedValue("user1");
  const res = await call({ filename: "a.png", contentType: "image/png", bucketName: "post-s" });
  const { fields, conditions } = await policyOf(res);
  expect(fields).not.toHaveProperty("acl");
  expect(JSON.stringify(conditions)).not.toContain("public-read");
});

it("keys a signed-in upload by the uploader's id", async () => {
  session.mockResolvedValue("64b7f0c2a1b2c3d4e5f60718");
  const res = await call({ filename: "a.png", contentType: "image/png", bucketName: "post-s" });
  const { fields } = await policyOf(res);
  expect(fields.key).toMatch(/^\d{4}\/\d+\/\d+\/64b7f0c2a1b2c3d4e5f60718\/a-[0-9a-f]{16}\.png$/);
});

it("refuses a bucket the client invented", async () => {
  session.mockResolvedValue("user1");
  const res = await call({ filename: "a.png", contentType: "image/png", bucketName: "other-bucket" });
  expect(res.status).toBe(400);
});

it("refuses html even for a signed-in user", async () => {
  session.mockResolvedValue("user1");
  expect((await call({ filename: "a.html", contentType: "text/html", bucketName: "post-s" })).status).toBe(415);
});

it("lets an anonymous visitor upload only a small signup avatar", async () => {
  session.mockResolvedValue(null);
  const ok = await call({ filename: "me.png", contentType: "image/png", bucketName: "profile-display-images" }, { "x-forwarded-for": "10.0.0.1" });
  expect(ok.status).toBe(200);
  expect((await policyOf(ok)).conditions).toEqual(expect.arrayContaining([["content-length-range", 1, 2 * 1024 * 1024]]));

  const post = await call({ filename: "me.png", contentType: "image/png", bucketName: "post-s" }, { "x-forwarded-for": "10.0.0.1" });
  expect(post.status).toBe(401);
});

it("rate-limits anonymous callers per IP", async () => {
  session.mockResolvedValue(null);
  const payload = { filename: "me.png", contentType: "image/png", bucketName: "profile-display-images" };
  const statuses: number[] = [];
  for (let i = 0; i < 7; i++) statuses.push((await call(payload, { "x-forwarded-for": "10.9.9.9" })).status);
  expect(statuses).toEqual([200, 200, 200, 200, 200, 429, 429]);
  expect((await call(payload, { "x-forwarded-for": "10.8.8.8" })).status).toBe(200);
});

it("rejects non-JSON and malformed bodies", async () => {
  session.mockResolvedValue("user1");
  const wrongType = await POST(new Request("http://x/api/upload", { method: "POST", headers: { "content-type": "text/plain" }, body: "{}" }));
  expect(wrongType.status).toBe(415);
  expect((await call("{not json")).status).toBe(400);
});
