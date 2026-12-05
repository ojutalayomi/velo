import { fetchCommentsPage } from "@/lib/getStatus";

const fetchMock = jest.fn();
beforeEach(() => {
  fetchMock.mockReset();
  fetchMock.mockResolvedValue({
    ok: true,
    json: async () => ({ data: { comments: [], message: "Success" }, pagination: { skip: 0, limit: 10, hasMore: false } }),
    text: async () => "",
  });
  global.fetch = fetchMock as unknown as typeof fetch;
});

describe("fetchCommentsPage order", () => {
  it("asks for the newest first by default", async () => {
    await fetchCommentsPage("p1", 20, 10);
    expect(fetchMock.mock.calls[0][0]).toBe("/api/comments/p1?limit=10&skip=20");
  });

  it("asks for the oldest first for a conversation of replies", async () => {
    await fetchCommentsPage("c1", 0, 10, "asc");
    expect(fetchMock.mock.calls[0][0]).toBe("/api/comments/c1?limit=10&skip=0&order=asc");
  });
});
