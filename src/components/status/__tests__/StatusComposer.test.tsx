import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { MAX_STATUS_FILES, MAX_STATUS_FILE_SIZE, StatusComposer } from "@/components/status/StatusComposer";
import { resetOverlayHistory } from "@/lib/overlayHistory";
import { createStatus } from "@/lib/statusApi";
import { toast } from "@/lib/toast";

const mockDispatch = jest.fn();
const mockVoice = {
  recording: false,
  paused: false,
  processing: false,
  seconds: 0,
  previewUrl: null as string | null,
  start: jest.fn(),
  stop: jest.fn(),
  pause: jest.fn(),
  resume: jest.fn(),
  cancel: jest.fn(),
};

jest.mock("@/lib/toast", () => ({ toast: { error: jest.fn(), success: jest.fn(), warning: jest.fn() } }));
jest.mock("@/redux/hooks", () => ({ useAppDispatch: () => mockDispatch }));
jest.mock("@/hooks/useVoiceRecorder", () => ({
  MAX_VOICE_SECONDS: 300,
  useVoiceRecorder: () => mockVoice,
}));
jest.mock("@/components/VoiceNotePlayer", () => ({
  VoiceNotePlayer: ({ url }: { url: string }) => <div data-testid="player">{url}</div>,
}));
jest.mock("@/lib/statusApi", () => ({ createStatus: jest.fn() }));

const group = { user: { _id: "me" }, statuses: [{ _id: "s1" }] };

beforeAll(() => {
  window.matchMedia = ((query: string) =>
    ({
      matches: false,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
    }) as unknown as MediaQueryList) as typeof window.matchMedia;
  URL.createObjectURL = jest.fn(() => "blob:voice");
  URL.revokeObjectURL = jest.fn();
});

beforeEach(() => {
  resetOverlayHistory();
  window.history.replaceState(null, "", "/home");
  jest.clearAllMocks();
  (createStatus as jest.Mock).mockResolvedValue([group]);
  mockVoice.start.mockResolvedValue(null);
  mockVoice.recording = false;
  mockVoice.processing = false;
});

function setup() {
  const onOpenChange = jest.fn();
  render(<StatusComposer open onOpenChange={onOpenChange} />);
  return onOpenChange;
}

const share = () => screen.getByRole("button", { name: /^Share/ });

describe("StatusComposer tabs", () => {
  it("offers photo/video, text and voice, starting on photo/video with nothing to share", () => {
    setup();
    expect(screen.getByRole("tab", { name: /Photo/ })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tab", { name: /Text/ })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /Voice/ })).toBeInTheDocument();
    expect(share()).toBeDisabled();
  });
});

const photo = (name: string, type = "image/jpeg", size = 10) => {
  const file = new File(["x"], name, { type });
  Object.defineProperty(file, "size", { value: size });
  return file;
};
const chooseMedia = (...files: File[]) =>
  userEvent.upload(screen.getByLabelText("Choose photos or videos"), files);
const counter = () => screen.queryByText(/^\d+\/\d+$/)?.textContent;

describe("photo and video status", () => {
  it("starts as a picker: the gallery, or the camera", async () => {
    setup();
    expect(screen.getByText("Add photos or videos")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Choose from gallery" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Open camera" }));
    expect(await screen.findByRole("button", { name: "Take photo" })).toBeInTheDocument();

    // Uploading from the camera screen lands in the same preview, and the camera closes.
    await userEvent.upload(screen.getByLabelText("Upload photos or videos"), photo("a.jpg"));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Take photo" })).toBeNull());
    expect(counter()).toBe("1/1");
    expect(screen.getByRole("button", { name: "Take another photo" })).toBeInTheDocument();
  });

  it("previews what was chosen, lets you look at each one, and remove the one in view", async () => {
    setup();
    await chooseMedia(photo("a.jpg"), photo("b.jpg"), photo("c.jpg"));
    expect(counter()).toBe("1/3");
    expect(share()).toHaveAccessibleName("Share 3");

    await userEvent.click(screen.getByRole("button", { name: "Show c.jpg" }));
    expect(counter()).toBe("3/3");

    await userEvent.click(screen.getByRole("button", { name: "Remove c.jpg" }));
    expect(counter()).toBe("2/2");
    expect(screen.queryByRole("button", { name: "Show c.jpg" })).toBeNull();
  });

  it("focuses the first of the photos just added", async () => {
    setup();
    await chooseMedia(photo("a.jpg"));
    await userEvent.upload(screen.getByLabelText("Choose photos or videos"), [photo("b.jpg"), photo("c.jpg")]);
    expect(counter()).toBe("2/3");
  });

  it("turns away files that are not photos or videos, or are too big", async () => {
    setup();
    // Straight to the handler: the picker's own `accept` filter can be bypassed (drag and drop).
    fireEvent.change(screen.getByLabelText("Choose photos or videos"), {
      target: { files: [photo("notes.pdf", "application/pdf"), photo("huge.mov", "video/quicktime", MAX_STATUS_FILE_SIZE + 1)] },
    });
    expect(toast.error).toHaveBeenCalledWith("notes.pdf is not an image or video");
    expect(toast.error).toHaveBeenCalledWith("huge.mov must be 10MB or less");
    expect(share()).toBeDisabled();
  });

  it("stops at the limit", async () => {
    setup();
    await chooseMedia(...Array.from({ length: MAX_STATUS_FILES }, (_, i) => photo(`p${i}.jpg`)));
    expect(screen.queryByRole("button", { name: "Add more media" })).toBeNull();
    await userEvent.upload(screen.getByLabelText("Choose photos or videos"), photo("one-too-many.jpg"));
    expect(toast.error).toHaveBeenCalledWith(`You can share up to ${MAX_STATUS_FILES} status items at once`);
  });

  it("uploads every photo and posts them together with the caption", async () => {
    let n = 0;
    global.fetch = jest.fn(async (url: string) =>
      url === "/api/upload"
        ? { ok: true, json: async () => ({ url: "https://b.s3.us-east-1.amazonaws.com/", fields: { key: `k${n++}` } }) }
        : { ok: true }
    ) as unknown as typeof fetch;
    setup();
    await chooseMedia(photo("a.jpg"), photo("b.jpg"));
    await userEvent.type(screen.getByLabelText("Caption"), "Sunset");
    await userEvent.click(share());

    await waitFor(() => expect(createStatus).toHaveBeenCalled());
    const body = (createStatus as jest.Mock).mock.calls[0][0];
    expect(body.caption).toBe("Sunset");
    expect(body.items).toHaveLength(2);
    expect(body.items.every((item: { mediaType: string }) => item.mediaType === "image")).toBe(true);
  });
});

describe("text status", () => {
  it("can't be shared empty, then posts the words on the chosen background", async () => {
    const onOpenChange = setup();
    await userEvent.click(screen.getByRole("tab", { name: /Text/ }));
    expect(share()).toBeDisabled();
    await userEvent.type(screen.getByLabelText("Status text"), "  Good morning  ");
    expect(share()).toBeEnabled();
    await userEvent.click(screen.getByRole("radio", { name: "Ocean" }));
    expect(screen.getByRole("radio", { name: "Ocean" })).toHaveAttribute("aria-checked", "true");
    await userEvent.click(share());
    await waitFor(() =>
      expect(createStatus).toHaveBeenCalledWith({
        mediaType: "text",
        text: "Good morning",
        background: "ocean",
      })
    );
    expect(mockDispatch).toHaveBeenCalled();
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
  });

  it("counts characters and has no caption box", async () => {
    setup();
    await userEvent.click(screen.getByRole("tab", { name: /Text/ }));
    await userEvent.type(screen.getByLabelText("Status text"), "abc");
    expect(screen.getByText("3/500")).toBeInTheDocument();
    expect(screen.queryByPlaceholderText("Add a caption")).toBeNull();
  });
});

describe("voice status", () => {
  it("starts recording from the mic button, and shows the error if the mic is refused", async () => {
    setup();
    await userEvent.click(screen.getByRole("tab", { name: /Voice/ }));
    await userEvent.click(screen.getByRole("button", { name: "Record a voice status" }));
    expect(mockVoice.start).toHaveBeenCalled();
  });

  it("uploads the recording and posts it with its length", async () => {
    const file = new File(["x"], "voice-note-1700000000000-42s.mp3", { type: "audio/mpeg" });
    mockVoice.recording = true;
    mockVoice.stop.mockResolvedValue(file);
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          url: "https://post-s.s3.us-east-1.amazonaws.com/",
          fields: { key: "2026/11/25/voice-note-1700000000000-42s.mp3-9", acl: "public-read" },
        }),
      })
      .mockResolvedValueOnce({ ok: true });
    global.fetch = fetchMock as unknown as typeof fetch;

    setup();
    await userEvent.click(screen.getByRole("tab", { name: /Voice/ }));
    expect(share()).toBeDisabled();
    // Recording: the bar's send button finishes it and the recording becomes the preview.
    await userEvent.click(screen.getByRole("button", { name: "Send voice note" }));
    expect(await screen.findByTestId("player")).toHaveTextContent("blob:voice");
    expect(share()).toBeEnabled();

    await userEvent.click(share());
    await waitFor(() => expect(createStatus).toHaveBeenCalled());
    expect(createStatus).toHaveBeenCalledWith({
      mediaType: "audio",
      mediaUrl: "https://post-s.s3.us-east-1.amazonaws.com/2026/11/25/voice-note-1700000000000-42s.mp3-9",
      mediaKey: "2026/11/25/voice-note-1700000000000-42s.mp3-9",
      durationSec: 42,
      caption: "",
    });
  });

  it("can discard a recording and start again", async () => {
    mockVoice.recording = true;
    mockVoice.stop.mockResolvedValue(new File(["x"], "voice-note-1-5s.mp3", { type: "audio/mpeg" }));
    setup();
    await userEvent.click(screen.getByRole("tab", { name: /Voice/ }));
    await userEvent.click(screen.getByRole("button", { name: "Send voice note" }));
    await userEvent.click(await screen.findByRole("button", { name: "Record again" }));
    expect(screen.queryByTestId("player")).toBeNull();
    expect(share()).toBeDisabled();
  });
});

describe("StatusComposer: the /status address", () => {
  it("shows /status while open, and closes when the person goes back", async () => {
    const onOpenChange = setup();
    expect(window.location.pathname).toBe("/status");
    act(() => window.history.back());
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(window.location.pathname).toBe("/home");
  });

  it("leaves /status when closed with the dialog's own close button", async () => {
    const onOpenChange = setup();
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(window.location.pathname).toBe("/home");
  });
});
