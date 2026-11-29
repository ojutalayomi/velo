import { createHmac } from "node:crypto";

import type { ThrottleResult, ThrottleRule } from "@/lib/authThrottle";

/** The part of an ioredis client the limiter uses (so tests can pass a small fake). */
export type ScriptRedis = { eval: (script: string, numKeys: number, ...args: (string | number)[]) => Promise<unknown> };

/**
 * Counts the attempt and sets the window's expiry on the first one, in one step, so a crash between
 * the two can never leave a counter that does not expire. Returns the count and the milliseconds left.
 */
const COUNT = `
local count = redis.call('INCR', KEYS[1])
if count == 1 then redis.call('PEXPIRE', KEYS[1], ARGV[1]) end
return { count, redis.call('PTTL', KEYS[1]) }
`;

function key(rule: ThrottleRule, window: number): string {
  const secret = process.env.JWT_SECRET;
  if (!secret) throw new Error("Throttling requires a server secret");
  // Hashed, so no address or account id sits in Redis in the clear.
  const digest = createHmac("sha256", secret).update(`${rule.name}:${rule.subject}`).digest("hex");
  return `rl:${rule.name}:${window}:${digest}`;
}

/** Fixed-window counters, one per rule; the first full rule decides the wait. */
export async function consumeRedisThrottles(
  redis: ScriptRedis,
  rules: ThrottleRule[],
  now: Date = new Date()
): Promise<ThrottleResult> {
  for (const rule of rules) {
    const windowMs = rule.windowSeconds * 1000;
    const window = Math.floor(now.getTime() / windowMs);
    const [count, ttl] = (await redis.eval(COUNT, 1, key(rule, window), windowMs + 1000)) as [number, number];
    if (count > rule.limit) {
      const left = ttl > 0 ? ttl : (window + 1) * windowMs - now.getTime();
      return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil(left / 1000)) };
    }
  }
  return { allowed: true };
}
