/**
 * @jest-environment node
 */
import { ObjectId } from "mongodb";

import { POST } from "@/app/api/statuses/share-post/route";
import { loadPostForViewer } from "@/lib/postAudience";
import { copyIntoStatusBucket, discardStatusCopies } from "@/lib/statusCopy";
import { createStatusForUser } from "@/lib/statusCreate";
import { getAuthenticatedUserId } from "@/lib/statusServer";
import { allowsStatusSharing } from "@/lib/userPrivacy";

const users = { findOne: jest.fn() };
const mockDb = { users: () => users };
jest.mock("@/lib/mongodb", () => ({
  MongoDBClient: jest.fn().mockImplementation(() => ({ init: jest.fn().mockResolvedValue(mockDb) })),
}));
jest.mock("@/lib/postAudience", () => ({ loadPostForViewer: jest.fn() }));
jest.mock("@/lib/statusCopy", () => ({ copyIntoStatusBucket: jest.fn(), discardStatusCopies: jest.fn() }));
jest.mock("@/lib/statusCreate", () => ({ createStatusForUser: jest.fn() }));
jest.mock("@/lib/userPrivacy", () => ({ allowsStatusSharing: jest.fn() }));
jest.mock("@/lib/statusServer", () => ({
  ...jest.requireActual("@/lib/statusServer"),
  getAuthenticatedUserId: jest.fn(),
}));

const viewerId = new ObjectId().toString();
const authorId = new ObjectId().toString();
const postId = new ObjectId().toString();
const req = (body: unknown) =>
  new Request("http://x/api/statuses/share-post", { method: "POST", body: JSON.stringify(body) });

const photo = "https://post-s.s3.us-east-1.amazonaws.com/2026/11/25/beach.jpg-1";
const clip = "https://post-s.s3.us-east-1.amazonaws.com/2026/11/25/wave%20one.mp4-2";
const publicPost = { PostID: postId, UserId: authorId, Type: "post", Visibility: "everyone", Image: [photo, clip] };

beforeEach(() => {
  jest.clearAllMocks();
  (getAuthenticatedUserId as jest.Mock).mockResolvedValue(viewerId);
  (loadPostForViewer as jest.Mock).mockResolvedValue(publicPost);
  (allowsStatusSharing as jest.Mock).mockResolvedValue(true);
  users.findOne.mockResolvedValue({ username: "ada" });
  let n = 0;
  (copyIntoStatusBucket as jest.Mock).mockImplementation(async () => {
    n += 1;
    return { mediaKey: `status-forward/copy-${n}`, mediaUrl: `https://article.s3.amazonaws.com/status-forward/copy-${n}` };
  });
  (createStatusForUser as jest.Mock).mockResolvedValue({ group: { statuses: [{ _id: "s1" }] } });
});

describe("POST /api/statuses/share-post", () => {
  it("needs sign-in and a real post id", async () => {
    (getAuthenticatedUserId as jest.Mock).mockResolvedValueOnce(null);
    expect((await POST(req({ postId }))).status).toBe(401);
    expect((await POST(req({ postId: "nope" }))).status).toBe(400);
    expect((await POST(req({}))).status).toBe(400);
  });

  it("answers the same for a post that doesn't exist and one the person may not read", async () => {
    (loadPostForViewer as jest.Mock).mockResolvedValue(null);
    expect((await POST(req({ postId }))).status).toBe(404);
    expect(loadPostForViewer).toHaveBeenCalledWith(mockDb, postId, viewerId);
    expect(copyIntoStatusBucket).not.toHaveBeenCalled();
  });

  it.each([
    ["a friends-only post", { Visibility: "friends" }],
    ["a private post", { Visibility: "me" }],
    ["a comment", { Type: "comment" }],
    ["a post with nothing to watch", { Image: [] }],
    ["a scheduled post", { scheduledFor: "2030-01-01T00:00:00.000Z" }],
  ])("won't share %s", async (_name, change) => {
    (loadPostForViewer as jest.Mock).mockResolvedValue({ ...publicPost, ...change });
    expect((await POST(req({ postId }))).status).toBe(422);
    expect(createStatusForUser).not.toHaveBeenCalled();
  });

  it("refuses when the author turned sharing to status off", async () => {
    (allowsStatusSharing as jest.Mock).mockResolvedValue(false);
    const res = await POST(req({ postId }));
    expect(res.status).toBe(403);
    expect(allowsStatusSharing).toHaveBeenCalledWith(authorId, mockDb);
    expect(copyIntoStatusBucket).not.toHaveBeenCalled();
    expect(createStatusForUser).not.toHaveBeenCalled();
  });

  it("never stops the author sharing their own reel, and doesn't look the setting up", async () => {
    (getAuthenticatedUserId as jest.Mock).mockResolvedValue(authorId);
    (allowsStatusSharing as jest.Mock).mockResolvedValue(false);
    expect((await POST(req({ postId }))).status).toBe(201);
    expect(allowsStatusSharing).not.toHaveBeenCalled();
  });

  it("copies each file into the status bucket and posts them together, credited and marked forwarded", async () => {
    const res = await POST(req({ postId }));
    expect(res.status).toBe(201);
    expect((await res.json()).data).toEqual([{ statuses: [{ _id: "s1" }] }]);

    // Its own copy of every file, found by bucket and decoded key.
    expect(copyIntoStatusBucket).toHaveBeenNthCalledWith(1, { bucket: "post-s", key: "2026/11/25/beach.jpg-1" }, expect.any(String));
    expect(copyIntoStatusBucket).toHaveBeenNthCalledWith(2, { bucket: "post-s", key: "2026/11/25/wave one.mp4-2" }, expect.any(String));

    expect(createStatusForUser).toHaveBeenCalledWith(
      viewerId,
      {
        items: [
          { mediaType: "image", mediaKey: "status-forward/copy-1", mediaUrl: "https://article.s3.amazonaws.com/status-forward/copy-1" },
          { mediaType: "video", mediaKey: "status-forward/copy-2", mediaUrl: "https://article.s3.amazonaws.com/status-forward/copy-2" },
        ],
        caption: "Reel by @ada",
      },
      mockDb,
      { forwarded: true }
    );
  });

  it("leaves out files a status can't hold: voice notes and links to other sites", async () => {
    (loadPostForViewer as jest.Mock).mockResolvedValue({
      ...publicPost,
      Image: ["https://post-s.s3.us-east-1.amazonaws.com/a/note.mp3-3", "https://images.unsplash.com/photo-1", photo],
    });
    expect((await POST(req({ postId }))).status).toBe(201);
    expect(copyIntoStatusBucket).toHaveBeenCalledTimes(1);
    expect((createStatusForUser as jest.Mock).mock.calls[0][1].items).toHaveLength(1);
  });

  it("has nothing to share when none of the files can be put in a status", async () => {
    (loadPostForViewer as jest.Mock).mockResolvedValue({ ...publicPost, Image: ["https://images.unsplash.com/photo-1"] });
    expect((await POST(req({ postId }))).status).toBe(422);
    expect(createStatusForUser).not.toHaveBeenCalled();
  });

  it("takes back the copies it already made when one fails, and makes no status", async () => {
    (copyIntoStatusBucket as jest.Mock)
      .mockResolvedValueOnce({ mediaKey: "status-forward/copy-1", mediaUrl: "u" })
      .mockRejectedValueOnce(new Error("S3 down"));
    jest.spyOn(console, "error").mockImplementation(() => {});
    const res = await POST(req({ postId }));
    expect(res.status).toBe(502);
    expect(discardStatusCopies).toHaveBeenCalledWith(["status-forward/copy-1"]);
    expect(createStatusForUser).not.toHaveBeenCalled();
  });

  it("takes back the copies when the status itself can't be made", async () => {
    (createStatusForUser as jest.Mock).mockResolvedValue(null);
    const res = await POST(req({ postId }));
    expect(res.status).toBe(422);
    expect(discardStatusCopies).toHaveBeenCalledWith(["status-forward/copy-1", "status-forward/copy-2"]);
  });
});
