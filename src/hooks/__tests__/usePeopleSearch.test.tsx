import { act, renderHook } from "@testing-library/react";

import { usePeopleSearch } from "@/hooks/usePeopleSearch";

const user = (id: string, username = id) => ({ _id: id, username }) as Record<string, unknown>;
const page = (data: Record<string, unknown>[], hasMore = false, skip = 0) => ({
  data,
  pagination: { skip, limit: 15, hasMore },
});

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

const settle = () => act(async () => {
  await jest.advanceTimersByTimeAsync(300);
});

describe("usePeopleSearch", () => {
  it("waits for a pause in typing, then searches once", async () => {
    const search = jest.fn().mockResolvedValue(page([user("1", "ada")]));
    const { result } = renderHook(() => usePeopleSearch("me", search));

    act(() => result.current.onInput("a"));
    act(() => result.current.onInput("ad"));
    act(() => result.current.onInput("ada"));
    expect(result.current.loading).toBe(true);
    expect(search).not.toHaveBeenCalled();

    await settle();

    expect(search).toHaveBeenCalledTimes(1);
    expect(search).toHaveBeenCalledWith("ada", 0, 15);
    expect(result.current.results).toHaveLength(1);
    expect(result.current.loading).toBe(false);
  });

  it("leaves yourself out of the results", async () => {
    const search = jest.fn().mockResolvedValue(page([user("1", "me"), user("2", "ada")]));
    const { result } = renderHook(() => usePeopleSearch("me", search));

    act(() => result.current.onInput("a"));
    await settle();

    expect(result.current.results.map((u) => u.username)).toEqual(["ada"]);
  });

  it("ignores an answer that arrives after a newer search began", async () => {
    let resolveFirst: (v: unknown) => void = () => {};
    const search = jest
      .fn()
      .mockImplementationOnce(() => new Promise((r) => (resolveFirst = r)))
      .mockResolvedValueOnce(page([user("2", "bob")]));
    const { result } = renderHook(() => usePeopleSearch("me", search));

    act(() => result.current.onInput("al"));
    await settle(); // first search is now in flight
    act(() => result.current.onInput("bo"));
    await settle();
    await act(async () => resolveFirst(page([user("1", "alice")])));

    expect(result.current.results.map((u) => u.username)).toEqual(["bob"]);
  });

  it("clears at once when the box is emptied, with no search", async () => {
    const search = jest.fn().mockResolvedValue(page([user("1", "ada")]));
    const { result } = renderHook(() => usePeopleSearch("me", search));
    act(() => result.current.onInput("ada"));
    await settle();

    act(() => result.current.onInput(""));
    await settle();

    expect(result.current.results).toEqual([]);
    expect(result.current.active).toBe(false);
    expect(result.current.empty).toBe(false);
    expect(search).toHaveBeenCalledTimes(1);
  });

  it("reports nobody found, and a failed search so it can be retried", async () => {
    const search = jest.fn().mockResolvedValueOnce(page([])).mockRejectedValueOnce(new Error("x"));
    const { result } = renderHook(() => usePeopleSearch("me", search));

    act(() => result.current.onInput("zzz"));
    await settle();
    expect(result.current.empty).toBe(true);

    act(() => result.current.onInput("zzzz"));
    await settle();
    expect(result.current.error).toBe(true);
    expect(result.current.empty).toBe(false);

    search.mockResolvedValueOnce(page([user("1", "zed")]));
    await act(async () => {
      result.current.retry();
    });
    expect(result.current.error).toBe(false);
    expect(result.current.results).toHaveLength(1);
  });

  it("loads further pages without repeating anyone", async () => {
    const search = jest
      .fn()
      .mockResolvedValueOnce(page([user("1"), user("2")], true))
      .mockResolvedValueOnce(page([user("2"), user("3")], false, 15));
    const { result } = renderHook(() => usePeopleSearch("me", search));
    act(() => result.current.onInput("a"));
    await settle();
    expect(result.current.hasMore).toBe(true);

    await act(async () => {
      await result.current.loadMore();
    });

    expect(search).toHaveBeenLastCalledWith("a", 15, 15);
    expect(result.current.results.map((u) => u._id)).toEqual(["1", "2", "3"]);
    expect(result.current.hasMore).toBe(false);
  });
});
