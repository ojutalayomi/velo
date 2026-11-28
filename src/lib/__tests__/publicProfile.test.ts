import { PUBLIC_PROFILE_FIELDS, publicBirthday, toPublicProfile } from "@/lib/publicProfile";

/** Every field that exists on a stored user today, public or not (taken from the Users collection). */
const STORED_USER = {
  _id: "64b7f0c2a1b2c3d4e5f60718",
  userId: "u1",
  username: "ada",
  name: "Ada L",
  firstname: "Ada",
  lastname: "L",
  bio: "hi",
  displayPicture: "https://x/p.png",
  coverPhoto: "https://x/c.png",
  website: "https://ada.dev",
  location: "Lagos",
  followers: 3,
  following: 4,
  noOfUpdates: 2,
  isPrivate: false,
  verified: true,
  accountType: "human",
  time: "2024-01-01T00:00:00.000Z",
  dob: "1994-03-05T00:00:00.000Z",
  // never public:
  email: "ada@example.com",
  password: "$2b$hash",
  passkeys: [{ credentialID: "abc", publicKey: "def", counter: 3 }],
  providers: { google: { id: "g1", lastUsed: "now" } },
  role: "admin",
  suspended: false,
  lastLogin: "yesterday",
  lastSeen: "now",
  lastUpdate: ["a"],
  signUpCount: 1,
  resetAttempts: 2,
  password_reset_time: "t",
  resetToken: "r",
  resetTokenExpiry: "e",
  confirmationToken: "c",
  loginToken: "l",
  lastResetAttempt: { a: "b" },
  isEmailConfirmed: true,
  usernameChangedAt: "t",
  theme: "dark",
  isFollowing: true,
};

describe("toPublicProfile", () => {
  it("returns only whitelisted fields", () => {
    const keys = Object.keys(toPublicProfile(STORED_USER, "someone-else"));
    expect(keys.every((key) => (PUBLIC_PROFILE_FIELDS as readonly string[]).includes(key))).toBe(true);
    for (const secret of [
      "email", "password", "passkeys", "providers", "role", "suspended", "lastLogin", "lastSeen",
      "lastUpdate", "signUpCount", "resetAttempts", "password_reset_time", "resetToken",
      "resetTokenExpiry", "confirmationToken", "loginToken", "lastResetAttempt", "isEmailConfirmed",
      "usernameChangedAt", "theme", "isFollowing",
    ]) {
      expect(keys).not.toContain(secret);
    }
  });

  it("does not let a future field on the user document leak", () => {
    const profile = toPublicProfile({ ...STORED_USER, twoFactorSecret: "s", phone: "+234" }, null);
    expect(profile).not.toHaveProperty("twoFactorSecret");
    expect(profile).not.toHaveProperty("phone");
  });

  it("keeps what the profile page shows", () => {
    expect(toPublicProfile(STORED_USER, null)).toMatchObject({
      username: "ada", name: "Ada L", bio: "hi", location: "Lagos", followers: 3, following: 4, verified: true, isPrivate: false,
    });
  });

  it("hides the birth year from everyone but the owner", () => {
    expect(toPublicProfile(STORED_USER, null).dob).toBe("2000-03-05T00:00:00.000Z");
    expect(toPublicProfile(STORED_USER, "other").dob).toBe("2000-03-05T00:00:00.000Z");
    expect(toPublicProfile(STORED_USER, STORED_USER._id).dob).toBe("1994-03-05T00:00:00.000Z");
  });
});

describe("publicBirthday", () => {
  it("keeps month and day, and 29 February stays valid", () => {
    expect(publicBirthday("1996-02-29", false)).toBe("2000-02-29");
    expect(new Date(publicBirthday("1996-02-29", false)!).getUTCDate()).toBe(29);
  });

  it("drops anything that is not an ISO date", () => {
    for (const bad of [undefined, null, 5, "", "March 5", "05/03/1994", {}]) {
      expect(publicBirthday(bad, false)).toBeUndefined();
      expect(publicBirthday(bad, true)).toBeUndefined();
    }
  });
});
