/**
 * @jest-environment node
 */
import type { MongoDBClient } from "@/lib/mongodb";
import { createStatusForUser } from "@/lib/statusCreate";

const insertMany = jest.fn();
const db = { statuses: () => ({ insertMany }) } as unknown as MongoDBClient;

jest.mock("@/lib/socket", () => ({ emitViaSocketServer: jest.fn().mockResolvedValue(undefined) }));
// next/jest rewrites `import { after } from "next/server"` to this path, which doesn't exist here.
jest.mock(
  "next/dist/server/web/exports/after",
  () => ({ __esModule: true, default: (fn: () => unknown) => fn() }),
  { virtual: true }
);
jest.mock("@/lib/statusServer", () => ({
  ...jest.requireActual("@/lib/statusServer"),
  ensureStatusIndexes: jest.fn(),
  resolveStatusMentions: jest.fn().mockResolvedValue([]),
  getStatusGroupForOwner: jest.fn().mockResolvedValue(null),
  getFollowerUserIds: jest.fn().mockResolvedValue([]),
}));

beforeEach(() => jest.clearAllMocks());

const text = { mediaType: "text", text: "hello", background: "brand" };
const inserted = () => insertMany.mock.calls[0][0][0];

describe("createStatusForUser: the forwarded mark", () => {
  it("marks what the server says it forwarded", async () => {
    await createStatusForUser("u1", text, db, { forwarded: true });
    expect(inserted().forwarded).toBe(true);
  });

  it("leaves an ordinary status unmarked", async () => {
    await createStatusForUser("u1", text, db);
    expect(inserted()).not.toHaveProperty("forwarded");
  });

  it("ignores a `forwarded` flag in the request itself", async () => {
    await createStatusForUser("u1", { ...text, forwarded: true }, db);
    expect(inserted()).not.toHaveProperty("forwarded");
  });
});
