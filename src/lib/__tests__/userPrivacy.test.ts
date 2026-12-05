/**
 * @jest-environment node
 */
import type { MongoDBClient } from "@/lib/mongodb";
import { allowsStatusSharing, getPrivacySettings, PRIVACY_DEFAULTS } from "@/lib/userPrivacy";

const findOne = jest.fn();
const db = { userSettings: () => ({ findOne }) } as unknown as MongoDBClient;
jest.mock("@/lib/mongodb", () => ({
  MongoDBClient: jest.fn().mockImplementation(() => ({ init: jest.fn().mockResolvedValue({ userSettings: () => ({ findOne }) }) })),
}));

beforeEach(() => jest.clearAllMocks());

describe("allowsStatusSharing", () => {
  it("is on for someone who never saved a setting", async () => {
    findOne.mockResolvedValue(null);
    expect(await allowsStatusSharing("u1", db)).toBe(true);
  });

  it("is on when the saved settings don't mention it (an older account)", async () => {
    findOne.mockResolvedValue({ userId: "u1", showLastSeen: false });
    expect(await allowsStatusSharing("u1", db)).toBe(true);
  });

  it("is off only when the user switched it off", async () => {
    findOne.mockResolvedValue({ userId: "u1", allowStatusSharing: false });
    expect(await allowsStatusSharing("u1", db)).toBe(false);
    findOne.mockResolvedValue({ userId: "u1", allowStatusSharing: true });
    expect(await allowsStatusSharing("u1", db)).toBe(true);
  });
});

describe("getPrivacySettings", () => {
  it("includes the sharing switch, on by default, and keeps a saved off", async () => {
    expect(PRIVACY_DEFAULTS.allowStatusSharing).toBe(true);
    findOne.mockResolvedValue(null);
    expect((await getPrivacySettings("u1")).allowStatusSharing).toBe(true);
    findOne.mockResolvedValue({ allowStatusSharing: false });
    expect((await getPrivacySettings("u1")).allowStatusSharing).toBe(false);
  });
});
