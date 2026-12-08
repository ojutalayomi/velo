const snapshot = () => ({
  data: [{ tag: "velo", postCount: 5, authorCount: 3 }],
  windowHours: 24,
  generatedAt: new Date().toISOString(),
});

beforeEach(() => {
  jest.resetModules();
  localStorage.clear();
  jest.useFakeTimers();
  global.fetch = jest
    .fn()
    .mockImplementation(async () => ({ ok: true, json: async () => snapshot() }));
});
afterEach(() => jest.useRealTimers());

it("fetches the full list and coalesces concurrent sidebar/page requests", async () => {
  const store = await import("../trendsClient");
  const listener = jest.fn();
  const unsubscribe = store.subscribeTrends(listener);
  await Promise.all([store.refreshTrends(), store.refreshTrends()]);
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(fetch).toHaveBeenCalledWith(
    "/api/trends?limit=20",
    expect.objectContaining({ cache: "no-store" })
  );
  expect(store.getTrendsState()).toMatchObject({
    loading: false,
    error: false,
    snapshot: snapshot(),
  });
  expect(listener).toHaveBeenCalled();
  unsubscribe();
});
it("reuses a fresh snapshot across mounts and reloads after expiry", async () => {
  const store = await import("../trendsClient");
  await store.refreshTrends();
  await store.refreshTrends();
  expect(fetch).toHaveBeenCalledTimes(1);
  jest.advanceTimersByTime(300_001);
  await store.refreshTrends();
  expect(fetch).toHaveBeenCalledTimes(2);
});
it("does not add five minutes to an already nearly expired server snapshot", async () => {
  jest
    .mocked(fetch)
    .mockResolvedValue({
      ok: true,
      json: async () => ({
        ...snapshot(),
        generatedAt: new Date(Date.now() - 299_000).toISOString(),
      }),
    } as Response);
  const store = await import("../trendsClient");
  await store.refreshTrends();
  jest.advanceTimersByTime(1001);
  await store.refreshTrends();
  expect(fetch).toHaveBeenCalledTimes(2);
});
it("preserves previous results on failure and permits a forced retry", async () => {
  const store = await import("../trendsClient");
  await store.refreshTrends();
  const previous = store.getTrendsState().snapshot;
  jest.mocked(fetch).mockRejectedValueOnce(new Error("Offline"));
  await store.refreshTrends(true);
  expect(store.getTrendsState()).toEqual({ snapshot: previous, loading: false, error: true });
  await store.refreshTrends(true);
  expect(store.getTrendsState().error).toBe(false);
});
it("rejects malformed successful responses without poisoning the cache", async () => {
  jest
    .mocked(fetch)
    .mockResolvedValueOnce({ ok: true, json: async () => ({ data: [] }) } as Response);
  const store = await import("../trendsClient");
  await store.refreshTrends();
  expect(store.getTrendsState()).toEqual({ snapshot: null, loading: false, error: true });
  await store.refreshTrends();
  expect(store.getTrendsState().snapshot).not.toBeNull();
});
describe("which lists the client accepts", () => {
  const accept = async (data: unknown[]) => {
    jest.mocked(fetch).mockResolvedValue({
      ok: true,
      json: async () => ({ ...snapshot(), data }),
    } as Response);
    const store = await import("../trendsClient");
    await store.refreshTrends();
    return store.getTrendsState();
  };
  const hashtag = { tag: "velo", kind: "hashtag", postCount: 5, authorCount: 3 };
  const topic = { tag: "Fuel price", kind: "topic", postCount: 6, authorCount: 5 };

  it("accepts hashtags and topics together", async () => {
    const state = await accept([hashtag, topic]);
    expect(state.error).toBe(false);
    expect(state.snapshot?.data).toEqual([hashtag, topic]);
  });

  it("accepts topics in other languages", async () => {
    const state = await accept([{ ...topic, tag: "Nàìjíríà ọjọ́" }, { ...topic, tag: "École" }]);
    expect(state.error).toBe(false);
  });

  it("accepts a list saved before topics existed, where nothing has a kind", async () => {
    const state = await accept([{ tag: "velo", postCount: 5, authorCount: 3 }]);
    expect(state.error).toBe(false);
  });

  it.each([
    ["a topic with fewer people than a topic needs", { ...topic, authorCount: 4 }],
    ["a hashtag with fewer people than a hashtag needs", { ...hashtag, authorCount: 2 }],
    ["more people than posts", { ...topic, postCount: 4 }],
    ["an unknown kind", { ...topic, kind: "sponsored" }],
    ["a hashtag with a space or capital", { ...hashtag, tag: "Fuel price" }],
    ["a topic of three words", { ...topic, tag: "very big fuel price" }],
    ["a topic with markup", { ...topic, tag: "<b>price</b>" }],
    ["a topic with a leading space", { ...topic, tag: " fuel" }],
    ["an overlong topic", { ...topic, tag: "a".repeat(61) }],
    ["a tag that is not text", { ...topic, tag: 5 }],
    ["no tag", { kind: "topic", postCount: 6, authorCount: 5 }],
  ])("rejects %s", async (_label, trend) => {
    const state = await accept([trend]);
    expect(state).toEqual({ snapshot: null, loading: false, error: true });
  });
});

it("exposes a stable server snapshot without starting requests", async () => {
  const store = await import("../trendsClient");
  expect(store.getServerTrendsState()).toBe(store.getServerTrendsState());
  expect(fetch).not.toHaveBeenCalled();
});

it("falls back to the last saved list when the first request fails (offline start)", async () => {
  const first = await import("../trendsClient");
  await first.refreshTrends();
  const saved = first.getTrendsState().snapshot;
  expect(saved).not.toBeNull();

  jest.resetModules();
  jest.mocked(fetch).mockRejectedValueOnce(new Error("Offline"));
  const fresh = await import("../trendsClient");
  await fresh.refreshTrends();
  expect(fresh.getTrendsState()).toEqual({ snapshot: saved, loading: false, error: true });
});
