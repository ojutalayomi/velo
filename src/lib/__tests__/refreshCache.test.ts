import { createRefreshCache } from "../refreshCache";

describe("createRefreshCache", () => {
  it("shares one load between callers and keeps the value until it expires", async () => {
    let time = 0;
    const load = jest.fn().mockResolvedValue("a");
    const get = createRefreshCache<string>(load, 1000, () => time);
    const first = get();
    expect(get()).toBe(first);
    expect(await first).toBe("a");
    time = 999;
    expect(await get()).toBe("a");
    expect(load).toHaveBeenCalledTimes(1);
    time = 1000;
    await get();
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("does not keep a failure, and does not serve an expired value instead of an error", async () => {
    let time = 0;
    const load = jest.fn().mockResolvedValueOnce("a").mockRejectedValueOnce(new Error("down")).mockResolvedValue("b");
    const get = createRefreshCache<string>(load, 1000, () => time);
    await get();
    time = 1000;
    await expect(get()).rejects.toThrow("down");
    await expect(get()).resolves.toBe("b");
  });

  it("forgets the value on reset, so the next call loads again", async () => {
    const load = jest.fn().mockResolvedValueOnce("old").mockResolvedValueOnce("new");
    const get = createRefreshCache<string>(load, 60_000);
    expect(await get()).toBe("old");
    get.reset();
    expect(await get()).toBe("new");
  });

  it("does not let a load that began before a reset put its older answer back", async () => {
    let finishOld!: (value: string) => void;
    const load = jest
      .fn()
      .mockImplementationOnce(() => new Promise<string>((resolve) => (finishOld = resolve)))
      .mockResolvedValueOnce("new");
    const get = createRefreshCache<string>(load, 60_000);
    const old = get();
    // Let the first load start before resetting.
    await Promise.resolve();
    get.reset();
    expect(await get()).toBe("new");
    finishOld("old");
    expect(await old).toBe("old");
    // The older answer finished last but must not have replaced the newer one.
    expect(await get()).toBe("new");
    expect(load).toHaveBeenCalledTimes(2);
  });

  describe("an argument for the load", () => {
    it("is handed to the load by the call that starts it", async () => {
      const load = jest.fn(async (since: number) => `since ${since}`);
      const get = createRefreshCache(load, 60_000);
      expect(await get(5)).toBe("since 5");
      expect(load).toHaveBeenCalledWith(5);
    });

    it("is ignored by calls that are served from the kept value or a load already running", async () => {
      let time = 0;
      const load = jest.fn(async (since: number) => `since ${since}`);
      const get = createRefreshCache(load, 1000, () => time);
      const running = get(1);
      expect(get(2)).toBe(running);
      expect(await running).toBe("since 1");
      time = 999;
      expect(await get(3)).toBe("since 1");
      expect(load).toHaveBeenCalledTimes(1);
      // Once the value expires the next caller's argument is used.
      time = 1000;
      expect(await get(4)).toBe("since 4");
      expect(load).toHaveBeenCalledTimes(2);
    });

    it("is used again by the load that follows a reset", async () => {
      const load = jest.fn(async (since: number) => `since ${since}`);
      const get = createRefreshCache(load, 60_000);
      await get(1);
      get.reset();
      expect(await get(2)).toBe("since 2");
    });
  });
});
