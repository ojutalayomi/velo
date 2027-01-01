import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";

import PostMaker from "@/components/PostMaker";
import { prefillComposer } from "@/lib/composePrefill";
import { toLocalInputValue } from "@/lib/scheduleInput";

const mockEmit = jest.fn();
const mockReportShare = jest.fn();

jest.mock("next/navigation", () => ({
  usePathname: () => "/home",
  useRouter: () => ({ back: jest.fn(), push: jest.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));
jest.mock("@/app/providers/SocketProvider", () => ({ useSocket: () => ({ emit: (...a: unknown[]) => mockEmit(...a) }) }));
jest.mock("@/app/providers/UserProvider", () => ({ useUser: () => ({ userdata: { _id: "u1", verified: false, displayPicture: "" } }) }));
jest.mock("@/hooks/useCaptionLimit", () => ({ useCaptionLimit: () => 1000 }));
jest.mock("@/hooks/useNavigateWithHistory", () => ({ useNavigateWithHistory: () => jest.fn() }));
jest.mock("@/hooks/useFileStorage", () => ({
  useGlobalFileStorage: () => {
    const [files, setFiles] = useState<File[]>([]);
    return { files, setFiles, clearFiles: () => setFiles([]) };
  },
}));
jest.mock("@ojutalayomi/react-textarea-enhanced", () => ({
  TextAreaBox: ({ value, onChange }: { value: string; onChange: (v: string) => void }) => (
    <textarea aria-label="Post text" value={value} onChange={(e) => onChange(e.target.value)} />
  ),
}));
jest.mock("@/components/camera/CameraCapture", () => ({
  CameraCapture: ({ open, onFiles }: { open: boolean; onFiles: (files: File[]) => void }) =>
    open ? <button onClick={() => onFiles([new File(["x"], "snap.jpg", { type: "image/jpeg" })])}>Snap</button> : null,
}));
jest.mock("@/components/LocationPicker", () => ({ LocationPicker: () => null }));
jest.mock("@/components/PollCreator", () => ({ PollCreator: () => null }));
jest.mock("@/components/CropMediaInterface", () => ({ __esModule: true, default: () => null }));
jest.mock("@/components/ui/emoji-picker", () => ({ EmojiPicker: () => <button aria-label="Add emoji" /> }));
jest.mock("@/templates/ThreadSlides", () => ({ __esModule: true, default: () => null }));
jest.mock("@/templates/PostProps", () => ({ updateLiveTime: () => "" }));
jest.mock("@/components/RenderTextWithLinks", () => ({ renderTextWithLinks: (t: string) => t }));
jest.mock("@/lib/toast", () => ({ toast: { error: jest.fn(), warning: jest.fn(), success: jest.fn() } }));
jest.mock("usehooks-ts", () => ({ useMediaQuery: () => false }));
jest.mock("@/lib/klipy", () => ({
  klipyEnabled: () => true,
  reportKlipyShare: (...a: unknown[]) => mockReportShare(...a),
}));
jest.mock("@/components/chat/ExpressionPicker", () => ({
  ExpressionPicker: ({ onGif }: { onGif?: (pick: unknown) => void }) => (
    <button
      aria-label="Add a GIF or sticker"
      onClick={() =>
        onGif?.({
          kind: "gifs",
          item: { slug: "cat-1", title: "Cat", url: "https://static.klipy.com/cat.webp", width: 320, height: 240 },
          query: "cat",
          customerId: "cust",
        })
      }
    />
  ),
}));
jest.mock("@/components/chat/GifMessage", () => ({ GifMessage: () => <div data-testid="gif-preview" /> }));

const mockThumbnail = jest.fn();
jest.mock("@/lib/videoThumbnail", () => ({
  videoThumbnail: jest.fn().mockResolvedValue(null),
  uploadVideoThumbnail: (...a: unknown[]) => mockThumbnail(...a),
}));

beforeAll(() => {
  class Observer {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  Object.assign(window, { ResizeObserver: Observer, IntersectionObserver: Observer });
  window.matchMedia =
    window.matchMedia ||
    ((query: string) =>
      ({ matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }) as unknown as MediaQueryList);
  Element.prototype.scrollIntoView = () => {};
});

beforeEach(() => {
  localStorage.clear();
  mockEmit.mockClear();
  mockReportShare.mockClear();
  mockThumbnail.mockReset().mockResolvedValue(undefined);
});

const open = (props: Partial<React.ComponentProps<typeof PostMaker>> = {}) =>
  render(<PostMaker open onOpenChange={() => {}} {...props} />);

const posted = () => mockEmit.mock.calls.find(([event]) => event === "post")?.[1];

describe("PostMaker", () => {
  it("has the new toolbar", () => {
    open();
    for (const label of ["Add photos or videos", "Take a photo", "Add audio", "Add a GIF or sticker", "Add emoji", "Add poll", "Schedule post", "Add location"]) {
      expect(screen.getByRole("button", { name: label })).toBeInTheDocument();
    }
  });

  it("keeps what is attached when a photo is taken", async () => {
    URL.createObjectURL = jest.fn(() => "blob:x");
    open();
    const input = document.getElementById("mediaInput") as HTMLInputElement;
    await userEvent.upload(input, new File(["x"], "old.jpg", { type: "image/jpeg" }));
    await userEvent.click(screen.getByRole("button", { name: "Take a photo" }));
    await userEvent.click(screen.getByText("Snap"));
    expect(screen.getByAltText("old.jpg")).toBeInTheDocument();
    expect(screen.getByAltText("snap.jpg")).toBeInTheDocument();
  });

  it("sets who can see and reply from one visibility choice", async () => {
    open();
    expect(screen.getByText("Everyone can see and reply")).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText("Post text"), "hello");
    await userEvent.click(screen.getByRole("button", { name: "Post" }));
    await waitFor(() => expect(posted()).toBeDefined());
    expect(posted()).toMatchObject({ Visibility: "everyone", WhoCanComment: "everyone", Caption: "hello" });
    expect(posted().scheduledFor).toBeUndefined();
  });

  it("has no visibility choice on a reply", () => {
    open({ type: "comment", post: { PostID: "p1", Username: "ayo", NameOfPoster: "Ayo", Image: [], Caption: "", TimeOfPost: "" } as never });
    expect(screen.queryByLabelText("Who can see this post")).toBeNull();
    expect(screen.queryByText(/can see and reply/)).toBeNull();
  });

  it("takes a post drafted by the assistant", async () => {
    open();
    act(() => prefillComposer("Good morning Lagos"));
    expect(screen.getByLabelText("Post text")).toHaveValue("Good morning Lagos");
  });

  it("schedules a post for later", async () => {
    open();
    await userEvent.type(screen.getByLabelText("Post text"), "later");
    await userEvent.click(screen.getByRole("button", { name: "Schedule post" }));
    fireEvent.change(await screen.findByLabelText("Publish time"), {
      target: { value: toLocalInputValue(new Date(Date.now() + 3 * 3600_000)) },
    });
    await userEvent.click(screen.getAllByRole("button", { name: "Schedule" })[0]);
    expect(await screen.findByText(/Goes live/)).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Schedule" }));
    await waitFor(() => expect(posted()).toBeDefined());
    expect(posted().scheduledFor).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(posted().Caption).toBe("later");
  });

  it("posts a GIF on its own and tells KLIPY", async () => {
    open();
    await userEvent.click(screen.getByRole("button", { name: "Add a GIF or sticker" }));
    expect(screen.getByTestId("gif-preview")).toBeInTheDocument();
    // A GIF stands alone: photos, audio and polls are off while it is attached.
    expect(screen.getByRole("button", { name: "Add photos or videos" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Add audio" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Add poll" })).toBeDisabled();

    await userEvent.click(screen.getByRole("button", { name: "Post" }));
    await waitFor(() => expect(posted()).toBeDefined());
    expect(posted().Gif).toMatchObject({ provider: "klipy", kind: "gifs", slug: "cat-1", url: "https://static.klipy.com/cat.webp" });
    expect(mockReportShare).toHaveBeenCalledWith("gifs", "cat-1", "cust", "cat");
  });

  it("lets the GIF be taken off again", async () => {
    open();
    await userEvent.click(screen.getByRole("button", { name: "Add a GIF or sticker" }));
    await userEvent.click(screen.getByRole("button", { name: "Remove GIF or sticker" }));
    expect(screen.queryByTestId("gif-preview")).toBeNull();
    expect(screen.getByRole("button", { name: "Add audio" })).toBeEnabled();
  });

  describe("with a video", () => {
    const realFetch = global.fetch;
    afterEach(() => {
      global.fetch = realFetch;
    });

    const postVideo = async (props: Partial<React.ComponentProps<typeof PostMaker>> = {}, action = "Post") => {
      URL.createObjectURL = jest.fn(() => "blob:x");
      global.fetch = jest.fn(async (url: string) =>
        url === "/api/upload"
          ? { ok: true, json: async () => ({ url: "https://post-s.s3.amazonaws.com/", fields: { key: "clip.mp4" } }) }
          : { ok: true }
      ) as never;
      open(props);
      const input = document.getElementById("mediaInput") as HTMLInputElement;
      await userEvent.upload(input, new File(["x"], "clip.mp4", { type: "video/mp4" }));
      await userEvent.click(screen.getByRole("button", { name: action }));
      await waitFor(() => expect(mockEmit).toHaveBeenCalled());
    };
    const quoted = { PostID: "p1", Username: "ayo", NameOfPoster: "Ayo", Image: [], Caption: "", TimeOfPost: "" } as never;

    it("sends the thumbnail's link with the post", async () => {
      mockThumbnail.mockResolvedValue("https://post-s.s3.amazonaws.com/t.jpg");
      await postVideo();
      expect(posted()).toMatchObject({
        Image: ["https://post-s.s3.amazonaws.com/clip.mp4"],
        Thumbnail: "https://post-s.s3.amazonaws.com/t.jpg",
      });
    });

    it("still posts when there is no thumbnail", async () => {
      await postVideo();
      expect(posted().Image).toEqual(["https://post-s.s3.amazonaws.com/clip.mp4"]);
      expect(posted()).not.toHaveProperty("Thumbnail");
    });

    it("sends it with a quote too", async () => {
      mockThumbnail.mockResolvedValue("https://post-s.s3.amazonaws.com/t.jpg");
      await postVideo({ type: "quote", post: quoted }, "Repost");
      const [event, payload] = mockEmit.mock.calls[0];
      expect(event).toBe("reactToPost(share)");
      expect(payload.post.Thumbnail).toBe("https://post-s.s3.amazonaws.com/t.jpg");
    });

    it("makes none for a reply, which explore never shows", async () => {
      await postVideo({ type: "comment", post: quoted }, "Reply");
      expect(mockThumbnail).not.toHaveBeenCalled();
    });
  });
});
