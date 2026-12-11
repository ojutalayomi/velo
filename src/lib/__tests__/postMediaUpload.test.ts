import { uploadPostMedia } from "../postMediaUpload";

const file = (name: string) => new File(["x"], name, { type: "image/png" });

const respond = (ok: boolean, body: unknown = {}) => ({ ok, json: async () => body }) as Response;

const mockFetch = jest.fn();

describe("uploadPostMedia", () => {
  beforeEach(() => {
    mockFetch.mockReset();
    global.fetch = mockFetch as unknown as typeof fetch;
  });

  it("signs, uploads and returns the public URL of each file", async () => {
    const calls: string[] = [];
    mockFetch.mockImplementation(async (input: unknown) => {
      const url = String(input);
      calls.push(url);
      if (url === "/api/upload") return respond(true, { url: "https://bucket.s3.amazonaws.com/", fields: { key: "2026/12/11/u1/a b.png" } });
      return respond(true);
    });
    const urls = await uploadPostMedia([file("a b.png")]);
    expect(urls).toEqual(["https://bucket.s3.amazonaws.com/2026/12/11/u1/a%20b.png"]);
    expect(calls).toEqual(["/api/upload", "https://bucket.s3.amazonaws.com/"]);
  });

  it("rejects when signing is refused, naming the file", async () => {
    mockFetch.mockResolvedValue(respond(false));
    await expect(uploadPostMedia([file("bad.png")])).rejects.toThrow("bad.png");
  });

  it("rejects when the storage upload fails, so nothing is posted half-attached", async () => {
    mockFetch.mockImplementation(async (input: unknown) =>
      String(input) === "/api/upload"
        ? respond(true, { url: "https://bucket.s3.amazonaws.com/", fields: { key: "k.png" } })
        : respond(false)
    );
    await expect(uploadPostMedia([file("a.png"), file("b.png")])).rejects.toThrow("Couldn't upload");
  });
});
