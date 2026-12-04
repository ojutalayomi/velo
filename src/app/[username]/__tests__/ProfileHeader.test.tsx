import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import type { UserData } from "@/lib/types/user";

import ProfileHeader from "../ProfileHeader";

jest.mock("@/components/VerificationComponent", () => ({ Statuser: () => null }));
jest.mock("../ProfileMenu", () => ({ __esModule: true, default: () => <button>menu</button> }));

let observed: ((entries: Partial<IntersectionObserverEntry>[]) => void) | null = null;
beforeAll(() => {
  window.IntersectionObserver = class {
    constructor(cb: (entries: Partial<IntersectionObserverEntry>[]) => void) {
      observed = cb;
    }
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof IntersectionObserver;
});

const profile = { _id: "u1", username: "ada", name: "Ada Lovelace", postCount: 3 } as unknown as UserData;

function setup(overrides: Partial<React.ComponentProps<typeof ProfileHeader>> = {}) {
  const props = {
    profileData: profile,
    isOwnProfile: false,
    canMessage: true,
    postCount: 3,
    followBusy: false,
    onBack: jest.fn(),
    onMessage: jest.fn(),
    onEdit: jest.fn(),
    onFollow: jest.fn(),
    onOpenPhoto: jest.fn(),
    ...overrides,
  };
  render(<ProfileHeader {...props} />);
  return props;
}

const scrollPastName = () =>
  act(() => observed?.([{ isIntersecting: false, boundingClientRect: { top: -20 } as DOMRect }]));

describe("ProfileHeader sticky bar", () => {
  it("shows the actions only beside the avatar until the name scrolls away", () => {
    setup();
    expect(screen.getAllByRole("button", { name: "Follow" })).toHaveLength(1);
    expect(screen.getAllByRole("button", { name: "Message" })).toHaveLength(1);
  });

  it("repeats them in the bar once the name has scrolled away, and they work", async () => {
    const props = setup();
    scrollPastName();
    const follows = screen.getAllByRole("button", { name: "Follow" });
    expect(follows).toHaveLength(2);
    expect(screen.getAllByRole("button", { name: "Message" })).toHaveLength(2);
    await userEvent.click(follows[0]); // the one in the bar comes first in the DOM
    expect(props.onFollow).toHaveBeenCalledWith(true);
  });

  it("shows Edit profile in the bar on your own profile, and no Message", async () => {
    const props = setup({ isOwnProfile: true, canMessage: false });
    scrollPastName();
    const edits = screen.getAllByRole("button", { name: "Edit profile" });
    expect(edits).toHaveLength(2);
    expect(screen.queryByRole("button", { name: "Message" })).toBeNull();
    await userEvent.click(edits[0]);
    expect(props.onEdit).toHaveBeenCalled();
  });

  it("takes them away again when the name comes back into view", () => {
    setup();
    scrollPastName();
    act(() => observed?.([{ isIntersecting: true, boundingClientRect: { top: 40 } as DOMRect }]));
    expect(screen.getAllByRole("button", { name: "Follow" })).toHaveLength(1);
  });
});
