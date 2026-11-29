import Redis from "ioredis";

/**
 * One Redis connection per server instance, from `REDIS_URL` (use `rediss://` for TLS). Without the
 * variable there is no client, and the things that use it (the API limiter) simply do not count.
 */
let client: Redis | null | undefined;

export function getRedis(): Redis | null {
  if (client !== undefined) return client;
  const url = process.env.REDIS_URL;
  const host = process.env.REDIS_HOST;
  if (!url) return (client = null);
  client = new Redis(url, {
    tls: {
      servername: host,
    },
    maxRetriesPerRequest: 1,
    connectTimeout: 2000,
    commandTimeout: 1000,
  });
  // Without a listener an unreachable server would throw as an unhandled error event.
  client.on("error", (error) => console.error("Redis error:", error.message));
  return client;
}
