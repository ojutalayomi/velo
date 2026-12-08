/** @jest-environment node */
import type { NextApiRequest, NextApiResponse } from "next";

import handle from "../../pages/api/trends";
import type { TrendsResponse } from "../trends";
import { getPublicTrends } from "../trendsServer";

jest.mock("../trendsServer", () => ({ getPublicTrends: jest.fn() }));

const snapshot: TrendsResponse = {
  data: Array.from({ length: 20 }, (_, i) => ({
    tag: `tag${i}`,
    postCount: 30 - i,
    authorCount: 3,
  })),
  windowHours: 24,
  generatedAt: "2026-11-02T12:00:00.000Z",
};
function response() {
  const res = { status: jest.fn(), json: jest.fn(), setHeader: jest.fn() };
  res.status.mockReturnValue(res);
  res.json.mockReturnValue(res);
  return res;
}
function request(limit?: string | string[], method = "GET") {
  return { method, query: limit === undefined ? {} : { limit } } as NextApiRequest;
}
async function call(req: NextApiRequest) {
  const res = response();
  await handle(req, res as unknown as NextApiResponse);
  return res;
}
/** The last Cache-Control the handler set: that is the one the client receives. */
function cacheControl(res: ReturnType<typeof response>) {
  const calls = res.setHeader.mock.calls.filter(([name]) => name === "Cache-Control");
  return calls[calls.length - 1]?.[1];
}
beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(getPublicTrends).mockResolvedValue(snapshot);
});

describe("GET /api/trends", () => {
  it.each([
    [undefined, 5],
    ["1", 1],
    ["20", 20],
  ] as const)(
    "returns limit %p with window metadata without mutating the cached full snapshot",
    async (limit, count) => {
      const res = await call(request(limit));
      expect(res.status).toHaveBeenCalledWith(200);
      expect(cacheControl(res)).toBe("public, s-maxage=60, stale-while-revalidate=60");
      expect(res.json).toHaveBeenCalledWith({ ...snapshot, data: snapshot.data.slice(0, count) });
      expect(snapshot.data).toHaveLength(20);
      expect(getPublicTrends).toHaveBeenCalledTimes(1);
    }
  );
  it("sends only the public fields, even if the server list carries more", async () => {
    jest
      .mocked(getPublicTrends)
      .mockResolvedValueOnce({ ...snapshot, inference: { enabled: true } } as TrendsResponse);
    const res = await call(request("1"));
    expect(res.json).toHaveBeenCalledWith({
      data: snapshot.data.slice(0, 1),
      windowHours: 24,
      generatedAt: snapshot.generatedAt,
    });
  });
  it.each(["0", "21", "1.5", "1e1", "", " 5", ["5"], ["1", "2"]])(
    "rejects invalid limit %p before touching the database/cache",
    async (limit) => {
      const res = await call(request(limit));
      expect(res.status).toHaveBeenCalledWith(400);
      expect(cacheControl(res)).toBe("no-store");
      expect(getPublicTrends).not.toHaveBeenCalled();
    }
  );
  it("rejects non-GET methods with Allow", async () => {
    const res = await call(request(undefined, "POST"));
    expect(res.status).toHaveBeenCalledWith(405);
    expect(cacheControl(res)).toBe("no-store");
    expect(res.setHeader).toHaveBeenCalledWith("Allow", "GET");
    expect(getPublicTrends).not.toHaveBeenCalled();
  });
  it("returns a generic error and no-store on refresh failure", async () => {
    jest.mocked(getPublicTrends).mockRejectedValueOnce(new Error("private db details"));
    const log = jest.spyOn(console, "error").mockImplementation(() => {});
    try {
      const res = await call(request());
      expect(res.status).toHaveBeenCalledWith(500);
      expect(cacheControl(res)).toBe("no-store");
      expect(res.json).toHaveBeenCalledWith({ message: "Internal Server Error" });
    } finally {
      log.mockRestore();
    }
  });
});
