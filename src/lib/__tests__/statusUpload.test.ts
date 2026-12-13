import { UPLOAD_CONCURRENCY, statusErrorMessage, uploadStatusFile, uploadStatusFiles } from "../statusUpload";

const file = (name: string, type = "image/jpeg") => new File(["x"], name, { type });

type Call = { url: string; init?: RequestInit };
let calls: Call[];
let s3Behaviour: (name: string, attempt: number) => Promise<unknown>;
let inFlight: number;
let maxInFlight: number;

beforeEach(() => {
  jest.useFakeTimers();
  jest.spyOn(console, "error").mockImplementation(() => {});
  calls = [];
  inFlight = 0;
  maxInFlight = 0;
  const attempts: Record<string, number> = {};
  s3Behaviour = async () => ({ ok: true });
  global.fetch = jest.fn(async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    if (url === "/api/upload") {
      const { filename } = JSON.parse(init?.body as string);
      return { ok: true, json: async () => ({ url: "https://post-s.s3.us-east-1.amazonaws.com/", fields: { key: `k/${filename}` } }) };
    }
    const name = ((init?.body as FormData).get("file") as File).name;
    attempts[name] = (attempts[name] ?? 0) + 1;
    inFlight++;
    maxInFlight = Math.max(maxInFlight, inFlight);
    try {
      await new Promise((resolve) => setTimeout(resolve, 10));
      return await s3Behaviour(name, attempts[name]);
    } finally {
      inFlight--;
    }
  }) as unknown as typeof fetch;
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

const run = async <T,>(work: Promise<T>) => {
  const settled = work.then(
    (value) => ({ value }),
    (error) => ({ error })
  );
  await jest.advanceTimersByTimeAsync(10_000);
  return settled;
};

describe("uploadStatusFile", () => {
  it("returns where the file ended up", async () => {
    const result = await run(uploadStatusFile(file("a b.jpg")));
    expect(result).toEqual({
      value: {
        mediaUrl: "https://post-s.s3.us-east-1.amazonaws.com/k/a%20b.jpg",
        mediaKey: "k/a b.jpg",
        mediaType: "image",
      },
    });
  });

  it("sends the file's bytes, read up front, under its own name", async () => {
    const photo = file("read.jpg");
    Object.defineProperty(photo, "arrayBuffer", { value: async () => new Uint8Array([97, 98, 99]).buffer });
    const result = await run(uploadStatusFile(photo));
    expect(result).toHaveProperty("value");
    const sent = (calls[1].init?.body as FormData).get("file") as File;
    expect(sent.name).toBe("read.jpg");
    expect(sent).not.toBe(photo);
    expect(sent.size).toBe(3);
    expect(sent.type).toBe("image/jpeg");
  });

  it("says so when the device no longer lets the file be read", async () => {
    const photo = file("gone.jpg");
    Object.defineProperty(photo, "arrayBuffer", { value: async () => Promise.reject(new DOMException("changed", "NotReadableError")) });
    const result = await run(uploadStatusFile(photo));
    expect(result).toEqual({ error: expect.objectContaining({ message: "Couldn't read gone.jpg. Choose it again." }) });
    expect(calls).toHaveLength(0);
  });

  it("tries a dropped connection once more, and then succeeds", async () => {
    s3Behaviour = async (_name, attempt) => {
      if (attempt === 1) throw new TypeError("Failed to fetch");
      return { ok: true };
    };
    const result = await run(uploadStatusFile(file("flaky.jpg")));
    expect(result).toHaveProperty("value");
    expect(calls.filter((c) => c.url !== "/api/upload")).toHaveLength(2);
  });

  it("gives up after the retry, in words instead of the browser's own", async () => {
    s3Behaviour = async () => {
      throw new TypeError("Failed to fetch");
    };
    const result = await run(uploadStatusFile(file("down.jpg")));
    expect(result).toEqual({
      error: expect.objectContaining({ message: "Couldn't upload down.jpg. Check your connection and try again." }),
    });
    expect(calls.filter((c) => c.url !== "/api/upload")).toHaveLength(2);
  });

  it("does not retry when S3 answers with a refusal", async () => {
    s3Behaviour = async () => ({ ok: false });
    const result = await run(uploadStatusFile(file("big.jpg")));
    expect(result).toEqual({ error: expect.objectContaining({ message: "Failed to upload big.jpg" }) });
    expect(calls.filter((c) => c.url !== "/api/upload")).toHaveLength(1);
  });

  it("fails when the upload address can't be made", async () => {
    (global.fetch as jest.Mock).mockResolvedValueOnce({ ok: false });
    const result = await run(uploadStatusFile(file("x.jpg")));
    expect(result).toEqual({ error: expect.objectContaining({ message: "Failed to prepare x.jpg" }) });
  });
});

describe("uploadStatusFiles", () => {
  it("uploads a few at a time and keeps the order", async () => {
    const files = Array.from({ length: 8 }, (_, i) => file(`p${i}.jpg`));
    const result = (await run(uploadStatusFiles(files))) as { value: { mediaKey: string }[] };
    expect(result.value.map((item) => item.mediaKey)).toEqual(files.map((f) => `k/${f.name}`));
    expect(maxInFlight).toBeGreaterThan(1);
    expect(maxInFlight).toBeLessThanOrEqual(UPLOAD_CONCURRENCY);
  });

  it("stops starting new uploads after one fails", async () => {
    s3Behaviour = async (name) => ({ ok: name !== "p0.jpg" });
    const files = Array.from({ length: 9 }, (_, i) => file(`p${i}.jpg`));
    const result = await run(uploadStatusFiles(files));
    expect(result).toEqual({ error: expect.objectContaining({ message: "Failed to upload p0.jpg" }) });
    expect(calls.filter((c) => c.url !== "/api/upload").length).toBeLessThan(9);
  });

  it("is fine with nothing to upload", async () => {
    expect(await uploadStatusFiles([])).toEqual([]);
  });
});

describe("statusErrorMessage", () => {
  it("replaces the browser's network wording and keeps real messages", () => {
    expect(statusErrorMessage(new TypeError("Failed to fetch"))).toBe("Couldn't reach OyaGist. Check your connection and try again.");
    expect(statusErrorMessage(new TypeError("Load failed"))).toBe("Couldn't reach OyaGist. Check your connection and try again.");
    expect(statusErrorMessage(new Error("Status request failed"))).toBe("Status request failed");
    expect(statusErrorMessage(new Error(""))).toBe("Could not post your status");
  });
});
