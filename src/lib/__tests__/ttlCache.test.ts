import { createSingleFlight, createTtlCache } from "@/lib/ttlCache";

it("does not remember a value the keep rule refuses", async () => {
  const cache = createTtlCache<string | null>(1000, () => 0, 10, (value) => value !== null);
  const load = jest.fn<Promise<string | null>, []>();
  load.mockResolvedValueOnce(null).mockResolvedValue("found");
  expect(await cache("a", load)).toBeNull();
  expect(await cache("a", load)).toBe("found");
  expect(await cache("a", load)).toBe("found");
  expect(load).toHaveBeenCalledTimes(2);
});

it("single flight shares a running load and keeps nothing", async () => {
  const flight = createSingleFlight<number>();
  let n = 0;
  const load = jest.fn(async () => ++n);
  const both = await Promise.all([flight("k", load), flight("k", load)]);
  expect(both).toEqual([1, 1]);
  expect(await flight("k", load)).toBe(2);
});
