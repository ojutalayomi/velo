/** @jest-environment node */
import { ObjectId } from "mongodb";

import { deletableStatusKeys, mediaKeyOwner, statusMediaKey } from "@/lib/statusMedia";

const me = new ObjectId().toString();
const other = new ObjectId().toString();
const url = (key: string, bucket = "post-s") => `https://${bucket}.s3.amazonaws.com/${key}`;
const mine = url(`2026/11/28/${me}/pic-ab12.png`);

function fakeDb(opts: { otherStatus?: boolean; usedBy?: "posts" | "postsComments" | "postsShares" } = {}) {
  const coll = (used: boolean) => ({ findOne: jest.fn(async () => (used ? { _id: 1 } : null)) });
  return {
    statuses: () => coll(!!opts.otherStatus),
    posts: () => coll(opts.usedBy === "posts"),
    postsComments: () => coll(opts.usedBy === "postsComments"),
    postsShares: () => coll(opts.usedBy === "postsShares"),
  } as never;
}
const st = (mediaUrl: unknown) => [{ _id: new ObjectId(), mediaUrl }];

describe("statusMediaKey", () => {
  it("reads the key of a link into the status bucket", () => {
    expect(statusMediaKey(url("2026/a b.png".replace(" ", "%20")))).toBe("2026/a b.png");
  });
  it.each([
    url("a.png", "files-for-chat"),
    "http://post-s.s3.amazonaws.com/a.png",
    "https://evil.example/post-s.s3.amazonaws.com/a.png",
    url("a/../b.png"),
    url("a%2f..%2fb.png"),
    url("a.png") + "?x=1",
    "",
    42,
  ])("refuses %p", (v) => expect(statusMediaKey(v)).toBeNull());
});

it("reads the uploader from a key", () => {
  expect(mediaKeyOwner(`2026/11/28/${me}/pic.png`)).toBe(me);
  expect(mediaKeyOwner("2026/11/28/pic.png")).toBeNull();
});

describe("deletableStatusKeys", () => {
  it("returns the author's own upload", async () => {
    expect(await deletableStatusKeys(fakeDb(), st(mine), me)).toEqual([`2026/11/28/${me}/pic-ab12.png`]);
  });
  it("returns the server's own forwarded copy", async () => {
    expect(await deletableStatusKeys(fakeDb(), st(url("status-forward/abc-pic.png")), me)).toEqual(["status-forward/abc-pic.png"]);
  });
  it("never returns someone else's object, or one with no owner, or one from another bucket", async () => {
    expect(await deletableStatusKeys(fakeDb(), st(url(`2026/11/28/${other}/x.png`)), me)).toEqual([]);
    expect(await deletableStatusKeys(fakeDb(), st(url("2020/old-photo.png")), me)).toEqual([]);
    expect(await deletableStatusKeys(fakeDb(), st(url(`2026/11/28/${me}/x.png`, "files-for-chat")), me)).toEqual([]);
  });
  it("keeps a file another status or a post still shows", async () => {
    expect(await deletableStatusKeys(fakeDb({ otherStatus: true }), st(mine), me)).toEqual([]);
    for (const usedBy of ["posts", "postsComments", "postsShares"] as const) {
      expect(await deletableStatusKeys(fakeDb({ usedBy }), st(mine), me)).toEqual([]);
    }
  });
  it("skips text statuses", async () => {
    expect(await deletableStatusKeys(fakeDb(), st(""), me)).toEqual([]);
    expect(await deletableStatusKeys(fakeDb(), st(undefined), me)).toEqual([]);
  });
});
