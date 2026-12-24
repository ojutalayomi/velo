import { NextResponse } from "next/server";

import { placeLabel, type PlaceAddress } from "@/lib/placeLabel";
import { createRateLimiter } from "@/lib/rateLimit";
import { getAuthenticatedUserId } from "@/lib/statusServer";

// Nominatim's policy: about one request a second for the whole app, no search-as-you-type, and
// results should be cached. So this answers a submitted search, and repeats come from memory.
const limiter = createRateLimiter(10, 60_000);

const CACHE_MS = 10 * 60_000;
const CACHE_MAX = 500;
type Place = { name: string; lat: number; lng: number };
const cache = new Map<string, { at: number; places: Place[] }>();

/** Finds places by name: GET /api/geocode/search?q=Yaba -> up to 5 `{ name, lat, lng }`. */
export async function GET(request: Request) {
  try {
    const userId = await getAuthenticatedUserId();
    if (!userId) return NextResponse.json({ message: "Unauthorized" }, { status: 401 });

    const q = (new URL(request.url).searchParams.get("q") ?? "").trim().replace(/\s+/g, " ");
    if (q.length < 2 || q.length > 100) {
      return NextResponse.json({ message: "Type at least 2 letters to search" }, { status: 400 });
    }

    const key = q.toLowerCase();
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < CACHE_MS) return NextResponse.json({ data: hit.places });

    const limit = limiter(userId);
    if (!limit.allowed) {
      return NextResponse.json(
        { message: "Too many searches. Try again in a moment." },
        { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } }
      );
    }

    const url = new URL("https://nominatim.openstreetmap.org/search");
    url.searchParams.set("format", "jsonv2");
    url.searchParams.set("q", q);
    url.searchParams.set("limit", "8");
    url.searchParams.set("addressdetails", "1");

    const res = await fetch(url, {
      headers: { "User-Agent": "OyaGist/1.0", "Accept-Language": "en" },
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) return NextResponse.json({ message: "Search failed" }, { status: 502 });

    const rows = (await res.json()) as { lat?: string; lon?: string; address?: PlaceAddress; display_name?: string }[];
    const seen = new Set<string>();
    const places: Place[] = [];
    for (const row of Array.isArray(rows) ? rows : []) {
      const lat = Number(row.lat);
      const lng = Number(row.lon);
      const name = placeLabel(row.address, row.display_name);
      if (!name || !Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) continue;
      if (seen.has(name)) continue; // "Yaba, Lagos, Nigeria" twice is one choice
      seen.add(name);
      // ~100 m, the same precision as "use my location": a place label does not need more.
      places.push({ name, lat: Number(lat.toFixed(3)), lng: Number(lng.toFixed(3)) });
      if (places.length === 5) break;
    }

    if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value as string);
    cache.set(key, { at: Date.now(), places });
    return NextResponse.json({ data: places });
  } catch (error) {
    console.error("[api/geocode/search] failed:", error);
    return NextResponse.json({ message: "Search failed" }, { status: 502 });
  }
}
