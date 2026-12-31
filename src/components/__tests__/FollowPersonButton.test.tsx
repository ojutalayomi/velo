import { act, fireEvent, render, screen } from "@testing-library/react";
import React from "react";

import { FollowPersonButton } from "@/components/chat/FollowPersonButton";
import type { UserData } from "@/lib/types/user";

const submit = jest.fn();
const toastError = jest.fn();
jest.mock("@/lib/followApi", () => ({ submitFollowUpdate: (...a: unknown[]) => submit(...a) }));
jest.mock("@/lib/toast", () => ({ toast: { error: (...a: unknown[]) => toastError(...a), success: jest.fn() } }));

const answer = (body: object, ok = true) => ({ ok, json: async () => body });
async function tap(person: Partial<UserData>) {
  const onChange = jest.fn();
  render(<FollowPersonButton viewerId="me" person={{ _id: "p1", followers: 4, ...person } as unknown as UserData} onChange={onChange} />);
  await act(async () => void fireEvent.click(screen.getByRole("button")));
  return onChange;
}
beforeEach(() => jest.clearAllMocks());

it("follows, and counts the new follower", async () => {
  submit.mockResolvedValue(answer({}));
  const onChange = await tap({ isFollowing: false });
  expect(submit).toHaveBeenCalledWith({ followerId: "me", followedId: "p1", follow: true });
  expect(onChange).toHaveBeenCalledWith({ isFollowing: true, isRequested: false, followers: 5 });
});

it("unfollows", async () => {
  submit.mockResolvedValue(answer({}));
  expect(await tap({ isFollowing: true })).toHaveBeenCalledWith({ isFollowing: false, isRequested: false, followers: 3 });
});

it("shows a request to a private account, and takes it back without touching the count", async () => {
  submit.mockResolvedValue(answer({ requested: true }));
  expect(await tap({ isFollowing: false })).toHaveBeenCalledWith({ isFollowing: false, isRequested: true });
  document.body.innerHTML = "";
  submit.mockResolvedValue(answer({ cancelled: true }));
  const onChange = await tap({ isRequested: true });
  expect(submit).toHaveBeenLastCalledWith({ followerId: "me", followedId: "p1", follow: false });
  expect(onChange).toHaveBeenCalledWith({ isFollowing: false, isRequested: false });
});

it("changes nothing when the server refuses, and says why", async () => {
  submit.mockResolvedValue(answer({ message: "You can't follow this account" }, false));
  expect(await tap({})).not.toHaveBeenCalled();
  expect(toastError).toHaveBeenCalledWith("You can't follow this account");
});
