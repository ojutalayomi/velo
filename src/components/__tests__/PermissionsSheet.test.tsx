import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";

import { OPEN_PERMISSIONS_EVENT, PermissionStates } from "@/lib/permissions";

import { PermissionsSheet } from "../PermissionsSheet";

jest.mock("usehooks-ts", () => ({ useMediaQuery: () => false }));
jest.mock("@/app/providers/UserProvider", () => ({ useUser: () => ({ userdata: { _id: "u1" } }) }));
const subscribe = jest.fn();
jest.mock("@/hooks/usePushNotifications", () => ({ usePushNotifications: () => ({ subscribe }) }));
const mockRead = jest.fn();
const mockMedia = jest.fn();
const mockLocation = jest.fn();
jest.mock("@/lib/permissions", () => ({
  ...jest.requireActual("@/lib/permissions"),
  readPermissionStates: () => mockRead(),
  requestMedia: () => mockMedia(),
  requestLocation: () => mockLocation(),
}));

const all = (over: Partial<PermissionStates> = {}): PermissionStates => ({
  notifications: "prompt",
  media: "prompt",
  location: "prompt",
  ...over,
});

beforeEach(() => {
  jest.useFakeTimers();
  localStorage.clear();
  subscribe.mockReset().mockResolvedValue(true);
  mockMedia.mockReset().mockResolvedValue(undefined);
  mockLocation.mockReset().mockResolvedValue(undefined);
  mockRead.mockReset().mockResolvedValue(all());
});
afterEach(() => jest.useRealTimers());

async function showAfterSignIn() {
  render(<PermissionsSheet />);
  await act(async () => {
    jest.advanceTimersByTime(3100);
  });
}

describe("PermissionsSheet", () => {
  it("shows once after sign-in with each permission", async () => {
    await showAfterSignIn();
    expect(screen.getByText("Allow a few things")).toBeTruthy();
    expect(screen.getByText("Notifications")).toBeTruthy();
    expect(screen.getByText("Microphone and camera")).toBeTruthy();
    expect(screen.getByText("Location")).toBeTruthy();
  });

  it("asks for each one when its button is pressed", async () => {
    await showAfterSignIn();
    mockRead.mockResolvedValue(all({ media: "granted" }));
    fireEvent.click(screen.getByRole("button", { name: "Allow Microphone and camera" }));
    await waitFor(() => expect(mockMedia).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByLabelText("Microphone and camera allowed")).toBeTruthy());
  });

  it("'Allow all' goes through everything still undecided", async () => {
    await showAfterSignIn();
    fireEvent.click(screen.getByRole("button", { name: "Allow all" }));
    await waitFor(() => expect(mockLocation).toHaveBeenCalled());
    expect(subscribe).toHaveBeenCalled();
    expect(mockMedia).toHaveBeenCalled();
  });

  it("remembers 'Not now' and doesn't show again", async () => {
    await showAfterSignIn();
    fireEvent.click(screen.getByRole("button", { name: "Not now" }));
    expect(localStorage.getItem("velo:permissions-asked:u1")).toBe("1");

    document.body.innerHTML = "";
    await showAfterSignIn();
    expect(screen.queryByText("Allow a few things")).toBeNull();
  });

  it("doesn't show when nothing is left to allow, and hides unsupported rows", async () => {
    mockRead.mockResolvedValue(all({ notifications: "granted", media: "denied", location: "unsupported" }));
    await showAfterSignIn();
    expect(screen.queryByText("Allow a few things")).toBeNull();
  });

  it("can be opened again from settings and explains a blocked permission", async () => {
    localStorage.setItem("velo:permissions-asked:u1", "1");
    mockRead.mockResolvedValue(all({ media: "denied", location: "unsupported" }));
    render(<PermissionsSheet />);
    await act(async () => {
      jest.advanceTimersByTime(3100);
      window.dispatchEvent(new Event(OPEN_PERMISSIONS_EVENT));
    });
    await waitFor(() => expect(screen.getByText(/Blocked\. Turn it on/)).toBeTruthy());
    expect(screen.queryByText("Location")).toBeNull();
  });
});
