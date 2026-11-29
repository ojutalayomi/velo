import { isAllowedCoverPhoto, isAllowedProfilePicture } from "@/lib/signupRules";

const ok = "https://profile-display-images.s3.amazonaws.com/2026/a.png";
const cover = "https://profile-banner-images.s3.eu-west-1.amazonaws.com/2026/b.png";

it("allows our own buckets and clearing the picture", () => {
  expect(isAllowedProfilePicture(ok)).toBe(true);
  expect(isAllowedProfilePicture("")).toBe(true);
  expect(isAllowedCoverPhoto(cover)).toBe(true);
});

it("keeps each image to its own bucket", () => {
  expect(isAllowedProfilePicture(cover)).toBe(false);
  expect(isAllowedCoverPhoto(ok)).toBe(false);
});

it.each([
  "http://profile-display-images.s3.amazonaws.com/a.png",
  "https://evil.example/pixel.png",
  "https://profile-display-images.s3.amazonaws.com.evil.example/a.png",
  "https://evil.example/@profile-display-images.s3.amazonaws.com/a.png",
  "https://user:pw@profile-display-images.s3.amazonaws.com/a.png",
  "https://profile-display-images.s3.amazonaws.com/a.png?x=1",
])("rejects %s", (u) => expect(isAllowedProfilePicture(u)).toBe(false));
