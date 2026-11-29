/** @jest-environment node */
import { ObjectId } from "mongodb";

import { DELETE } from "@/app/api/statuses/[id]/route";
import { deleteBucketObjects } from "@/lib/chatFiles";
import { getAuthenticatedUserId } from "@/lib/statusServer";

const owner = new ObjectId().toString();
const other = new ObjectId().toString();
const statusId = new ObjectId();
const url = (key: string) => `https://post-s.s3.amazonaws.com/${key}`;

const statuses = { findOne: jest.fn(), deleteOne: jest.fn() };
const empty = { findOne: jest.fn(async () => null) };
const mockDb = {
  statuses: () => statuses,
  statusViewers: () => ({ deleteMany: jest.fn() }),
  statusLikes: () => ({ deleteMany: jest.fn() }),
  posts: () => empty,
  postsComments: () => empty,
  postsShares: () => empty,
  followers: () => ({ find: () => ({ project: () => ({ toArray: async () => [] }) }) }),
};

jest.mock("@/lib/mongodb", () => ({ MongoDBClient: jest.fn().mockImplementation(() => ({ init: async () => mockDb })) }));
jest.mock("@/lib/socket", () => ({ emitViaSocketServer: jest.fn().mockResolvedValue(undefined) }));
jest.mock("@/lib/chatFiles", () => ({ deleteBucketObjects: jest.fn().mockResolvedValue(undefined) }));
jest.mock("next/dist/server/web/exports/after", () => ({ __esModule: true, default: (fn: () => unknown) => fn() }), { virtual: true });
jest.mock("@/lib/statusServer", () => ({
  ...jest.requireActual("@/lib/statusServer"),
  getAuthenticatedUserId: jest.fn(),
  ensureStatusIndexes: jest.fn(),
  getFollowerUserIds: jest.fn().mockResolvedValue([]),
}));

const run = () => DELETE(new Request("http://x"), { params: Promise.resolve({ id: statusId.toString() }) });

beforeEach(() => {
  jest.clearAllMocks();
  (getAuthenticatedUserId as jest.Mock).mockResolvedValue(owner);
  statuses.findOne.mockResolvedValue(null); // no other status uses the file
});

it("removes the file of a status when its author deletes it", async () => {
  const key = `2026/11/28/${owner}/pic-ab12.png`;
  statuses.findOne.mockResolvedValueOnce({ _id: statusId, userId: owner, mediaUrl: url(key) }).mockResolvedValue(null);
  expect((await run()).status).toBe(200);
  expect(deleteBucketObjects).toHaveBeenCalledWith("post-s", [key]);
});

it("does not touch a file that belongs to someone else, even if the status points at it", async () => {
  statuses.findOne
    .mockResolvedValueOnce({ _id: statusId, userId: owner, mediaUrl: url(`2026/11/28/${other}/theirs.png`) })
    .mockResolvedValue(null);
  expect((await run()).status).toBe(200);
  expect(deleteBucketObjects).not.toHaveBeenCalled();
});

it("still deletes the status when storage fails", async () => {
  jest.spyOn(console, "error").mockImplementation(() => {});
  (deleteBucketObjects as jest.Mock).mockRejectedValueOnce(new Error("s3 down"));
  statuses.findOne.mockResolvedValueOnce({ _id: statusId, userId: owner, mediaUrl: url(`2026/11/28/${owner}/p.png`) }).mockResolvedValue(null);
  expect((await run()).status).toBe(200);
  expect(statuses.deleteOne).toHaveBeenCalled();
});

it("leaves everything alone for someone who is not the author", async () => {
  statuses.findOne.mockResolvedValueOnce({ _id: statusId, userId: other, mediaUrl: url(`2026/11/28/${other}/p.png`) });
  expect((await run()).status).toBe(403);
  expect(deleteBucketObjects).not.toHaveBeenCalled();
});
