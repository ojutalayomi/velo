/** @jest-environment node */
import { GET } from "@/app/api/geocode/search/route";

let userId: string | null;
jest.mock("@/lib/statusServer", () => ({ getAuthenticatedUserId: async () => userId }));

const fetchMock = jest.fn();
const search = (q: string) => GET(new Request(`http://velo.test/api/geocode/search?q=${encodeURIComponent(q)}`));
const rows = [
  { lat: "6.5095123", lon: "3.3711456", address: { suburb: "Yaba", city: "Lagos", country: "Nigeria" } },
  { lat: "6.51", lon: "3.37", address: { suburb: "Yaba", city: "Lagos", country: "Nigeria" } }, // same label
  { lat: "not a number", lon: "3", address: { city: "Broken" } },
  { lat: "40.7", lon: "-74", address: { city: "New York", country: "United States" } },
];

beforeEach(() => {
  userId = "u1";
  fetchMock.mockReset().mockResolvedValue({ ok: true, json: async () => rows });
  global.fetch = fetchMock as never;
});

it("needs a signed-in user", async () => {
  userId = null;
  expect((await search("Yaba")).status).toBe(401);
  expect(fetchMock).not.toHaveBeenCalled();
});

it("refuses a search that is too short or too long, without calling out", async () => {
  expect((await search("a")).status).toBe(400);
  expect((await search("x".repeat(101))).status).toBe(400);
  expect(fetchMock).not.toHaveBeenCalled();
});

it("returns labelled places with rounded coordinates, once each, skipping unusable rows", async () => {
  const res = await search("Yaba lagos");
  expect(res.status).toBe(200);
  expect((await res.json()).data).toEqual([
    { name: "Yaba, Lagos, Nigeria", lat: 6.51, lng: 3.371 },
    { name: "New York, United States", lat: 40.7, lng: -74 },
  ]);
  const url = new URL(fetchMock.mock.calls[0][0]);
  expect(url.hostname).toBe("nominatim.openstreetmap.org");
  expect(url.searchParams.get("q")).toBe("Yaba lagos");
});

it("answers a repeated search from memory, whatever its case or spacing", async () => {
  await search("Ikeja city");
  await search("  ikeja   CITY ");
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

it("says so when the lookup service fails", async () => {
  fetchMock.mockResolvedValue({ ok: false });
  expect((await search("Somewhere new")).status).toBe(502);
  fetchMock.mockRejectedValue(new Error("timeout"));
  const log = jest.spyOn(console, "error").mockImplementation(() => {});
  expect((await search("Elsewhere new")).status).toBe(502);
  log.mockRestore();
});

it("limits one account to a few lookups a minute", async () => {
  userId = "busy";
  let last = 200;
  for (let i = 0; i < 12; i++) last = (await search(`place number ${i}`)).status;
  expect(last).toBe(429);
});
