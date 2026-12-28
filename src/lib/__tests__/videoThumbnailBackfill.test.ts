import { s3ObjectUrl } from "@/lib/types/s3";
import {
  jobKey,
  parseLimit,
  pickPost,
  planJobs,
  regionOfLink,
  runJob,
  runPool,
  thumbnailKey,
  type JobDeps,
} from "@/lib/videoThumbnailBackfill";

const ADA = "64b7f0c2a1b2c3d4e5f60718";
const BEN = "64b7f0c2a1b2c3d4e5f60999";
const HOST = "https://post-s.s3.us-east-1.amazonaws.com";
const VIDEO = `${HOST}/2026/1/5/${ADA}/clip-ab12.mp4`;
const row = (first: unknown, change = {}) => ({ PostID: "p1", UserId: ADA, Image: [first], ...change });

describe("pickPost", () => {
  it("takes a video in our bucket, old names included", () => {
    for (const video of [VIDEO, `${HOST}/2025/8/10/20250810_192936.mp4-912`, "https://post-s.s3.amazonaws.com/a/b.mov"]) {
      expect(pickPost(row(video))).toEqual({ ok: true, postId: "p1", userId: ADA, video });
    }
  });

  it("judges a post by its first item only", () => {
    expect(pickPost(row(VIDEO, { Image: [`${HOST}/a.jpg`, VIDEO] }))).toEqual({ ok: false, reason: "image" });
    expect(pickPost(row(VIDEO, { Image: [VIDEO, `${HOST}/a.jpg`] })).ok).toBe(true);
  });

  it.each([
    [`${HOST}/a/photo.jpg`, "image"],
    ["https://images.unsplash.com/photo-1", "image"],
    [`${HOST}/a/song.mp3`, "audio"],
    [`${HOST}/a/note.m4a`, "audio"],
    ["https://videos.pond5.com/a.mp4", "notOurs"],
    ["https://post-s.s3.us-east-1.amazonaws.com.evil.com/a.mp4", "notOurs"],
    ["https://evil.com/post-s.s3.amazonaws.com/a.mp4", "notOurs"],
    ["https://files-for-chat.s3.amazonaws.com/a.mp4", "notOurs"],
    ["http://post-s.s3.amazonaws.com/a.mp4", "notOurs"],
    ["2025/8/10/clip.mp4", "notOurs"],
    ["", "notOurs"],
    [5, "notOurs"],
  ])("skips %s as %s", (first, reason) => {
    expect(pickPost(row(first))).toEqual({ ok: false, reason });
  });

  it("skips a post whose author the key couldn't name", () => {
    expect(pickPost(row(VIDEO, { UserId: "someone" }))).toEqual({ ok: false, reason: "owner" });
    expect(pickPost(row(VIDEO, { UserId: undefined }))).toEqual({ ok: false, reason: "owner" });
    expect(pickPost(row(VIDEO, { PostID: undefined }))).toEqual({ ok: false, reason: "owner" });
  });

  it("copes with media that isn't a list", () => {
    expect(pickPost(row("", { Image: "x" }))).toEqual({ ok: false, reason: "notOurs" });
  });
});

describe("regionOfLink", () => {
  it("reads the region when the link names one", () => {
    expect(regionOfLink(VIDEO)).toBe("us-east-1");
    expect(regionOfLink("https://post-s.s3-eu-west-2.amazonaws.com/a.mp4")).toBe("eu-west-2");
    expect(regionOfLink("https://post-s.s3.amazonaws.com/a.mp4")).toBeUndefined();
    expect(regionOfLink("https://post-s.s3-accelerate.amazonaws.com/a.mp4")).toBeUndefined();
    expect(regionOfLink("https://other.s3.us-east-1.amazonaws.com/a.mp4")).toBeUndefined();
  });
});

describe("thumbnailKey", () => {
  const key = thumbnailKey(ADA, new Date("2026-01-05T23:30:00Z"), "ab12cd34");

  it("is dated, owned by the author and a jpg", () => {
    expect(key).toBe(`2026/01/05/${ADA}/thumbnail-ab12cd34.jpg`);
  });

  it("has the author where the socket server looks when it deletes a post's files", () => {
    const link = s3ObjectUrl(`${HOST}/`, key);
    const parts = new URL(link).pathname.slice(1).split("/");
    expect(parts).toHaveLength(5);
    expect(parts[3]).toBe(ADA);
  });
});

describe("planJobs", () => {
  it("shares a video between one author's posts, never between two authors", () => {
    const jobs = planJobs([
      { collection: "Posts", postId: "p1", userId: ADA, video: VIDEO },
      { collection: "Posts_Shares", postId: "q1", userId: ADA, video: VIDEO },
      { collection: "Posts", postId: "p2", userId: BEN, video: VIDEO },
    ]);
    expect(jobs.map((j) => [j.userId, j.targets.map((t) => t.postId)])).toEqual([
      [ADA, ["p1", "q1"]],
      [BEN, ["p2"]],
    ]);
    expect(jobKey(ADA, VIDEO)).not.toBe(jobKey(BEN, VIDEO));
  });
});

describe("parseLimit", () => {
  it("reads a positive whole number", () => {
    expect(parseLimit([])).toBeUndefined();
    expect(parseLimit(["--limit=5"])).toBe(5);
  });
  it.each(["--limit", "--limit=", "--limit=0", "--limit=-1", "--limit=2.5", "--limit=all"])("refuses %s", (arg) => {
    expect(() => parseLimit([arg])).toThrow("--limit");
  });
});

describe("runPool", () => {
  it("does everything, never more than the size at once", async () => {
    let running = 0;
    let most = 0;
    const done: number[] = [];
    await runPool([1, 2, 3, 4, 5], 2, async (n) => {
      most = Math.max(most, ++running);
      await new Promise((r) => setTimeout(r, 5));
      running--;
      done.push(n);
    });
    expect(most).toBe(2);
    expect(done.sort()).toEqual([1, 2, 3, 4, 5]);
  });
});

describe("runJob", () => {
  const job = {
    userId: ADA,
    video: VIDEO,
    targets: [
      { collection: "Posts", postId: "p1" },
      { collection: "Posts_Shares", postId: "q1" },
    ],
  };
  const deps = (change: Partial<JobDeps<string>> = {}) => ({
    stillNeeds: jest.fn().mockResolvedValue(true),
    make: jest.fn().mockResolvedValue("thumb"),
    save: jest.fn().mockResolvedValue(true),
    ...change,
  });

  it("makes one thumbnail for all of its posts", async () => {
    const d = deps();
    expect(await runJob(job, d)).toEqual({ saved: ["p1", "q1"], skipped: [], noPicture: [] });
    expect(d.make).toHaveBeenCalledTimes(1);
    expect(d.save).toHaveBeenCalledWith(job.targets[1], VIDEO, "thumb");
  });

  it("uses the one the author already has", async () => {
    const d = deps({ existing: "earlier" });
    await runJob(job, d);
    expect(d.make).not.toHaveBeenCalled();
    expect(d.save).toHaveBeenCalledWith(job.targets[0], VIDEO, "earlier");
  });

  it("makes nothing when no post needs it any more", async () => {
    const d = deps({ stillNeeds: jest.fn().mockResolvedValue(false) });
    expect((await runJob(job, d)).skipped).toEqual(["p1", "q1"]);
    expect(d.make).not.toHaveBeenCalled();
  });

  it("saves nothing for a file with no picture", async () => {
    const d = deps({ make: jest.fn().mockResolvedValue(null) });
    expect((await runJob(job, d)).noPicture).toEqual(["p1", "q1"]);
    expect(d.save).not.toHaveBeenCalled();
  });

  it("says when an upload ended up unused", async () => {
    const d = deps({ save: jest.fn().mockResolvedValue(false) });
    expect(await runJob(job, d)).toMatchObject({ saved: [], unused: "thumb" });
  });
});
