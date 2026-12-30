/** @jest-environment node */
import { ObjectId } from "mongodb";

import handler from "@/pages/api/user/update";

const uid = new ObjectId();
let current: Record<string, unknown>;
const updateOne = jest.fn(async () => ({}));

jest.mock("@/lib/auth", () => ({ verifyToken: jest.fn(async () => ({ _id: uid.toString() })) }));
jest.mock("@/lib/mongodb", () => ({
  MongoDBClient: jest.fn().mockImplementation(() => ({
    init: async () => ({ users: () => ({ findOne: async () => current, updateOne }) }),
  })),
}));

const announce = jest.fn(async (id: string) => !!id);
jest.mock("@/lib/socket", () => ({ announceProfileUpdate: (id: string) => announce(id), emitViaSocketServer: jest.fn() }));
jest.mock("@/lib/verification", () => ({
  checkNameChange: async () => ({ watched: false, removeBadge: false }),
  isApprovedUsername: async () => false,
  settleNames: jest.fn(),
}));

const run = async (body: unknown) => {
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
  await handler({ method: "PUT", cookies: { velo_12: "t" }, body } as never, res as never);
  return res;
};

beforeEach(() => {
  updateOne.mockClear();
  announce.mockClear();
  current = { _id: uid, username: "me", displayPicture: "https://lh3.googleusercontent.com/a/me", coverPhoto: "" };
});

it("refuses a picture hosted somewhere else", async () => {
  const res = await run({ displayPicture: "https://evil.example/pixel.png" });
  expect(res.status).toHaveBeenCalledWith(400);
  expect(updateOne).not.toHaveBeenCalled();
});

it("refuses a cover photo from the profile bucket and one over plain http", async () => {
  expect((await run({ coverPhoto: "https://profile-display-images.s3.amazonaws.com/a.png" })).status).toHaveBeenCalledWith(400);
  expect((await run({ coverPhoto: "http://profile-banner-images.s3.amazonaws.com/a.png" })).status).toHaveBeenCalledWith(400);
});

it("accepts a picture uploaded to our bucket", async () => {
  const res = await run({ displayPicture: "https://profile-display-images.s3.amazonaws.com/2026/a.png" });
  expect(res.status).toHaveBeenCalledWith(200);
  expect(updateOne).toHaveBeenCalled();
});

it("lets an account keep the picture it already has, such as Google's", async () => {
  const res = await run({ displayPicture: "https://lh3.googleusercontent.com/a/me", bio: "hi" });
  expect(res.status).toHaveBeenCalledWith(200);
});

it("lets a picture be removed", async () => {
  expect((await run({ displayPicture: "" })).status).toHaveBeenCalledWith(200);
});

it("saves a valid bottom bar choice with only the two known fields", async () => {
  const res = await run({ bottomBar: { style: "pill", labels: true, extra: "x" } });
  expect(res.status).toHaveBeenCalledWith(200);
  const set = (updateOne.mock.calls[0] as unknown as [unknown, { $set: Record<string, unknown> }])[1].$set;
  expect(set.bottomBar).toEqual({ style: "pill", labels: true });
});

it("refuses a bottom bar that is not a known style", async () => {
  expect((await run({ bottomBar: { style: "wild", labels: true } })).status).toHaveBeenCalledWith(400);
  expect((await run({ bottomBar: { style: "pill" } })).status).toHaveBeenCalledWith(400);
  expect((await run({ bottomBar: "pill" })).status).toHaveBeenCalledWith(400);
  expect(updateOne).not.toHaveBeenCalled();
});

it("tells open chats about a new name or picture, and about nothing else", async () => {
  await run({ name: "New Name" });
  await run({ displayPicture: "" });
  expect(announce.mock.calls).toEqual([[uid.toString()], [uid.toString()]]);
  announce.mockClear();
  await run({ bio: "hi", displayPicture: "https://lh3.googleusercontent.com/a/me" });
  expect(announce).not.toHaveBeenCalled();
});
