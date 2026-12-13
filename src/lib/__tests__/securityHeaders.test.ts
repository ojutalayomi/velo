/** @jest-environment node */
import { bucketHosts, contentSecurityPolicy, ENFORCED_CSP, securityHeaders, socketOrigins } from "../security-headers.mjs";

const header = (list: { key: string; value: string }[], key: string) => list.find((h) => h.key === key)?.value;

describe("security headers", () => {
  const list = securityHeaders({ socketUrl: "wss://socket.velo.test" });

  it("always forbids framing, plugins and <base> tricks, and sniffing", () => {
    expect(header(list, "X-Frame-Options")).toBe("DENY");
    expect(header(list, "X-Content-Type-Options")).toBe("nosniff");
    expect(header(list, "Content-Security-Policy")).toBe(ENFORCED_CSP);
    expect(ENFORCED_CSP).toContain("frame-ancestors 'none'");
    expect(ENFORCED_CSP).toContain("object-src 'none'");
    expect(ENFORCED_CSP).toContain("base-uri 'self'");
  });

  it("keeps camera, microphone and location for our own pages only", () => {
    const policy = header(list, "Permissions-Policy")!;
    for (const feature of ["camera", "microphone", "geolocation"]) expect(policy).toContain(`${feature}=(self)`);
  });

  it("sends HSTS in production but not in development", () => {
    expect(header(list, "Strict-Transport-Security")).toContain("max-age=");
    expect(header(securityHeaders({ dev: true }), "Strict-Transport-Security")).toBeUndefined();
  });

  it("reports the full policy without enforcing it yet", () => {
    const report = header(list, "Content-Security-Policy-Report-Only")!;
    expect(report).toContain("report-uri /api/csp-report");
    expect(report).toContain("connect-src 'self' https://socket.velo.test wss://socket.velo.test");
    expect(report).toContain("https://post-s.s3.amazonaws.com");
    expect(report).not.toMatch(/\*\s|https:\s|\bhttps:;/); // no bare scheme or catch-all source
  });

  it("allows eval only in development", () => {
    expect(contentSecurityPolicy({ dev: false })).not.toContain("unsafe-eval");
    expect(contentSecurityPolicy({ dev: true })).toContain("unsafe-eval");
  });
});

describe("socketOrigins", () => {
  it("accepts the url written as wss or https, and ignores nonsense", () => {
    expect(socketOrigins("wss://s.example")).toEqual(["https://s.example", "wss://s.example"]);
    expect(socketOrigins("https://s.example")).toEqual(["https://s.example", "wss://s.example"]);
    expect(socketOrigins("")).toEqual([]);
  });
  it("adds plain http/ws only for localhost", () => {
    expect(socketOrigins("http://localhost:8080")).toContain("ws://localhost:8080");
  });
});

it("lists only our own buckets", () => {
  expect(bucketHosts).toEqual(expect.arrayContaining(["post-s.s3.amazonaws.com", "files-for-chat.s3.us-east-1.amazonaws.com"]));
  // Browsers reject a wildcard anywhere but the first label, and then ignore the whole source.
  expect(bucketHosts.every((h: string) => !h.includes("*"))).toBe(true);
  expect(bucketHosts.every((h: string) => !h.startsWith("*"))).toBe(true);
});

it("lets the page call the link preview service, and only it", () => {
  const csp = contentSecurityPolicy({ socketUrl: "https://socket.oyagist.app", linkPreviewUrl: "https://linkpreview.oyagist.app/preview" });
  const connect = csp.split("; ").find((d: string) => d.startsWith("connect-src")) ?? "";
  expect(connect).toContain("https://linkpreview.oyagist.app");
  expect(connect).toContain("wss://socket.oyagist.app");
  expect(connect).not.toContain("/preview");
  expect(contentSecurityPolicy({ linkPreviewUrl: "not a url" })).not.toContain("not a url");
});
