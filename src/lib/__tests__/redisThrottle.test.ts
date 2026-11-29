/** @jest-environment node */
import { consumeRedisThrottles } from "../redisThrottle";

const rule = { name: "r", subject: "user:1", limit: 3, windowSeconds: 60 };

function fake(ttl = 20_000) {
  const counts = new Map<string, number>();
  const calls: unknown[][] = [];
  return {
    counts,
    calls,
    eval: async (...args: unknown[]) => {
      calls.push(args);
      const key = args[2] as string;
      const n = (counts.get(key) ?? 0) + 1;
      counts.set(key, n);
      return [n, ttl];
    },
  };
}

beforeEach(() => {
  process.env.JWT_SECRET = "test-secret";
});

it("allows up to the limit, then refuses with the time left in the window", async () => {
  const redis = fake(20_000);
  const now = new Date(1_000_000);
  for (let i = 0; i < 3; i++) expect(await consumeRedisThrottles(redis, [rule], now)).toEqual({ allowed: true });
  expect(await consumeRedisThrottles(redis, [rule], now)).toEqual({ allowed: false, retryAfterSeconds: 20 });
});

it("starts a new count in the next window", async () => {
  const redis = fake();
  for (let i = 0; i < 4; i++) await consumeRedisThrottles(redis, [rule], new Date(0));
  expect(await consumeRedisThrottles(redis, [rule], new Date(61_000))).toEqual({ allowed: true });
});

it("counts accounts separately and never stores the subject in the clear", async () => {
  const redis = fake();
  await consumeRedisThrottles(redis, [rule, { ...rule, subject: "user:2" }]);
  expect(redis.counts.size).toBe(2);
  for (const k of redis.counts.keys()) expect(k).not.toContain("user:");
});

it("sets the expiry together with the first count, a little past the window", async () => {
  const redis = fake();
  await consumeRedisThrottles(redis, [rule]);
  expect(redis.calls[0][0]).toContain("PEXPIRE");
  expect(redis.calls[0][3]).toBe(61_000);
});

it("stops at the first full rule", async () => {
  const redis = fake();
  const full = { ...rule, name: "full", limit: 0 };
  const result = await consumeRedisThrottles(redis, [full, rule]);
  expect(result.allowed).toBe(false);
  expect(redis.calls).toHaveLength(1);
});

it("propagates a Redis failure, for the caller to decide (the proxy lets traffic through)", async () => {
  await expect(consumeRedisThrottles({ eval: async () => { throw new Error("down"); } }, [rule])).rejects.toThrow("down");
});
