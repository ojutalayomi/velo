import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { CameraCapture } from "../CameraCapture";
import { photoFileName } from "@/lib/cameraPhoto";

jest.mock("usehooks-ts", () => ({ useMediaQuery: () => false }));

const stopTrack = jest.fn();
const stream = () => {
  const track = { stop: stopTrack, addEventListener: () => {}, getSettings: () => ({}) };
  return { getTracks: () => [track], getVideoTracks: () => [track] };
};
const getUserMedia = jest.fn();

beforeEach(() => {
  jest.clearAllMocks();
  Object.defineProperty(navigator, "mediaDevices", {
    configurable: true,
    value: { getUserMedia, enumerateDevices: async () => [] },
  });
  HTMLMediaElement.prototype.play = async () => {};
});

const setup = () => {
  const onFiles = jest.fn();
  const onOpenChange = jest.fn();
  const view = render(<CameraCapture open onOpenChange={onOpenChange} onFiles={onFiles} />);
  return { onFiles, onOpenChange, ...view };
};

it("explains a blocked camera, still lets you upload, and can try again", async () => {
  getUserMedia.mockRejectedValueOnce(Object.assign(new Error("denied"), { name: "NotAllowedError" }));
  const { onFiles, onOpenChange } = setup();
  expect(await screen.findByText(/camera is blocked for this site/)).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Take photo" })).toBeDisabled();

  getUserMedia.mockResolvedValueOnce(stream());
  await userEvent.click(screen.getByRole("button", { name: "Try again" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Take photo" })).toBeEnabled());

  const file = new File(["x"], "a.jpg", { type: "image/jpeg" });
  await userEvent.upload(screen.getByLabelText("Upload photos or videos"), file);
  expect(onFiles).toHaveBeenCalledWith([file]);
  expect(onOpenChange).toHaveBeenCalledWith(false);
});

it("switches the camera off when it was closed during the permission question", async () => {
  let allow: (s: unknown) => void = () => {};
  getUserMedia.mockReturnValueOnce(new Promise((resolve) => (allow = resolve)));
  const { unmount } = setup();
  await waitFor(() => expect(getUserMedia).toHaveBeenCalled());
  unmount();
  await act(async () => allow(stream()));
  expect(stopTrack).toHaveBeenCalled();
});

it("names photos by when they were taken", () => {
  expect(photoFileName(new Date(2026, 0, 5, 9, 3, 7))).toBe("photo-20260105-090307.jpg");
});
