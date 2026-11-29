/** @jest-environment node */
import { SocialMediaUser } from "@/lib/class/User";

it("can be built from a look-up that found nobody", () => {
  expect(new SocialMediaUser(null).isUserNull()).toBe(true);
  expect(new SocialMediaUser(undefined).isUserNull()).toBe(true);
});

it("is not null when built from a document", () => {
  expect(new SocialMediaUser({ _id: "x", email: "a@b.co" } as never).isUserNull()).toBe(false);
});
