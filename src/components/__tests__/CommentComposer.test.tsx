import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import CommentComposer from "@/components/CommentComposer";
import type { ClientPostSchema } from "@/lib/types/type";

const mockEmit = jest.fn();
const mockDispatch = jest.fn();
const mockUpload = jest.fn();
const mockToast = { error: jest.fn(), warning: jest.fn() };
const mockReportShare = jest.fn();
let mockUser: { _id: string } = { _id: "u1" };

jest.mock("@/app/providers/SocketProvider", () => ({ useSocket: () => ({ emit: (...a: unknown[]) => mockEmit(...a) }) }));
jest.mock("@/app/providers/UserProvider", () => ({ useUser: () => ({ userdata: { ...mockUser, displayPicture: "" } }) }));
jest.mock("@/redux/hooks", () => ({ useAppDispatch: () => mockDispatch }));
jest.mock("@/lib/toast", () => ({ toast: { error: (...a: unknown[]) => mockToast.error(...a), warning: (...a: unknown[]) => mockToast.warning(...a) } }));
jest.mock("@/lib/postMediaUpload", () => ({ uploadPostMedia: (...a: unknown[]) => mockUpload(...a) }));
jest.mock("@/lib/klipy", () => ({
  klipyEnabled: () => true,
  reportKlipyShare: (...a: unknown[]) => mockReportShare(...a),
  postGifFrom: (kind: string, item: { slug: string; url: string }) => ({ provider: "klipy", kind, slug: item.slug, url: item.url }),
}));
jest.mock("next/image", () => ({ __esModule: true, default: () => null }));
jest.mock("@ojutalayomi/react-textarea-enhanced", () => ({
  TextAreaBox: ({ value, onChange, onKeyDown, placeholder }: any) => (
    <textarea aria-label="Comment text" placeholder={placeholder} value={value} onKeyDown={onKeyDown} onChange={(e) => onChange(e.target.value)} />
  ),
}));
jest.mock("@/components/chat/ExpressionPicker", () => ({
  ExpressionPicker: ({ onEmoji, onGif, onOpenChange }: any) => (
    <div>
      <button aria-label="Pick emoji" onClick={() => onEmoji("😀")} />
      <button
        aria-label="Pick GIF"
        onClick={() =>
          onGif?.({ kind: "gifs", item: { slug: "cat-1", url: "https://static.klipy.com/cat.webp" }, query: "cat", customerId: "c" })
        }
      />
      <button aria-label="Open picker" onClick={() => onOpenChange?.(true)} />
      <button aria-label="Close picker" onClick={() => onOpenChange?.(false)} />
    </div>
  ),
}));

const parent = { PostID: "p1", NoOfComment: 2 } as ClientPostSchema;
const image = (name = "a.png", type = "image/png", size = 1000) => {
  const f = new File(["x"], name, { type });
  Object.defineProperty(f, "size", { value: size });
  return f;
};
const sentComment = () => mockEmit.mock.calls.find(([event]) => event === "post")?.[1];

beforeAll(() => {
  URL.createObjectURL = jest.fn(() => "blob:preview");
  URL.revokeObjectURL = jest.fn();
});
beforeEach(() => {
  jest.clearAllMocks();
  mockUser = { _id: "u1" };
  mockUpload.mockResolvedValue(["https://post-s.s3.amazonaws.com/2026/12/11/u1/a.png"]);
});

describe.each(["card", "bar"] as const)("CommentComposer (%s)", (variant) => {
  const open = (props: Partial<React.ComponentProps<typeof CommentComposer>> = {}) =>
    render(<CommentComposer variant={variant} parent={parent} {...props} />);
  const choose = (...files: File[]) => {
    const input = screen.getByLabelText("Choose photos or videos") as HTMLInputElement;
    fireEvent.change(input, { target: { files } });
  };
  const sendButton = () => (variant === "card" ? screen.getByRole("button", { name: "Reply" }) : screen.getByRole("button", { name: "Send comment" }));

  it("offers media, emoji and GIF controls", () => {
    open();
    expect(screen.getByRole("button", { name: "Add photos or videos" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Pick emoji" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Pick GIF" })).toBeInTheDocument();
  });

  it("adds an emoji to the text", async () => {
    open();
    await userEvent.type(screen.getByLabelText("Comment text"), "nice ");
    await userEvent.click(screen.getByRole("button", { name: "Pick emoji" }));
    expect(screen.getByLabelText("Comment text")).toHaveValue("nice 😀");
  });

  it("sends a GIF or sticker straight away as its own comment", async () => {
    open();
    await userEvent.click(screen.getByRole("button", { name: "Pick GIF" }));
    const comment = sentComment();
    expect(comment.Caption).toBe("");
    expect(comment.Image).toEqual([]);
    expect(comment.Gif).toMatchObject({ provider: "klipy", slug: "cat-1" });
    expect(comment.ParentId).toBe("p1");
    expect(mockReportShare).toHaveBeenCalledWith("gifs", "cat-1", "c", "cat");
    expect(mockDispatch).toHaveBeenCalled(); // the post's comment count goes up
  });

  it("shows chosen media with a way to remove it, and enables sending without any text", () => {
    open();
    expect(sendButton()).toBeDisabled();
    choose(image("a.png"));
    expect(screen.getByAltText("a.png")).toBeInTheDocument();
    expect(sendButton()).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: "Remove a.png" }));
    expect(screen.queryByAltText("a.png")).not.toBeInTheDocument();
    expect(sendButton()).toBeDisabled();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:preview");
  });

  it("uploads the media and then sends it with the text", async () => {
    open();
    await userEvent.type(screen.getByLabelText("Comment text"), "look at this");
    choose(image("a.png"));
    await userEvent.click(sendButton());
    await waitFor(() => expect(sentComment()).toBeDefined());
    expect(mockUpload).toHaveBeenCalledWith([expect.objectContaining({ name: "a.png" })]);
    const comment = sentComment();
    expect(comment.Caption).toBe("look at this");
    expect(comment.Image).toEqual(["https://post-s.s3.amazonaws.com/2026/12/11/u1/a.png"]);
    expect(comment.Type).toBe("comment");
    // The box is emptied once it has gone out.
    await waitFor(() => expect(screen.getByLabelText("Comment text")).toHaveValue(""));
    expect(screen.queryByAltText("a.png")).not.toBeInTheDocument();
  });

  it("sends media with no text", async () => {
    open();
    choose(image("a.png"));
    await userEvent.click(sendButton());
    await waitFor(() => expect(sentComment()?.Caption).toBe(""));
    expect(sentComment().Image).toHaveLength(1);
  });

  it("keeps the text and media, and tells the person, when the upload fails", async () => {
    mockUpload.mockRejectedValue(new Error("Couldn't upload a.png."));
    open();
    await userEvent.type(screen.getByLabelText("Comment text"), "keep me");
    choose(image("a.png"));
    await userEvent.click(sendButton());
    await waitFor(() => expect(mockToast.error).toHaveBeenCalledWith("Couldn't upload a.png."));
    expect(sentComment()).toBeUndefined();
    expect(screen.getByLabelText("Comment text")).toHaveValue("keep me");
    expect(screen.getByAltText("a.png")).toBeInTheDocument();
    await waitFor(() => expect(sendButton()).toBeEnabled()); // and it can be tried again
  });

  it("does not send twice while the upload is running", async () => {
    let finish: (urls: string[]) => void = () => {};
    mockUpload.mockReturnValue(new Promise<string[]>((resolve) => (finish = resolve)));
    open();
    choose(image("a.png"));
    const send = sendButton(); // its label changes to "Posting" while it uploads, so keep hold of it
    await userEvent.click(send);
    expect(send).toBeDisabled();
    await userEvent.click(send);
    // Enter in the box goes around the disabled button, so the hook has to refuse it too.
    await userEvent.type(screen.getByLabelText("Comment text"), "{Enter}");
    expect(mockUpload).toHaveBeenCalledTimes(1);
    await act(async () => finish(["https://post-s.s3.amazonaws.com/k.png"]));
    expect(mockEmit.mock.calls.filter(([event]) => event === "post")).toHaveLength(1);
  });

  it("refuses files a comment can't carry and says why", () => {
    open();
    choose(image("song.mp3", "audio/mpeg"), image("big.mp4", "video/mp4", 11 * 1024 * 1024), image("ok.png"));
    expect(mockToast.warning).toHaveBeenCalledTimes(2);
    expect(screen.getByAltText("ok.png")).toBeInTheDocument();
    expect(screen.queryByAltText("song.mp3")).not.toBeInTheDocument();
  });

  it("stops at four photos or videos", () => {
    open();
    choose(...[1, 2, 3, 4, 5].map((n) => image(`p${n}.png`)));
    expect(screen.getAllByRole("listitem")).toHaveLength(4);
    expect(mockToast.warning).toHaveBeenCalledWith("A comment can have up to 4 photos or videos.");
  });

  it("sends nothing for a signed-out visitor and asks them to sign in", async () => {
    mockUser = { _id: "" };
    const onRequireSignIn = jest.fn();
    const chooser = jest.spyOn(HTMLInputElement.prototype, "click");
    open({ onRequireSignIn });
    await userEvent.click(screen.getByLabelText("Comment text"));
    expect(onRequireSignIn).toHaveBeenCalled();
    expect(sendButton()).toBeDisabled();
    // The media button asks them to sign in too, rather than opening the file chooser.
    onRequireSignIn.mockClear();
    await userEvent.click(screen.getByRole("button", { name: "Add photos or videos" }));
    expect(onRequireSignIn).toHaveBeenCalled();
    expect(chooser).not.toHaveBeenCalled();
    chooser.mockRestore();
  });
});

describe("CommentComposer card layout", () => {
  it("stays stacked while the picker is open", async () => {
    const { container } = render(<CommentComposer parent={parent} />);
    const row = () => container.querySelector(".group > div") as HTMLElement;
    expect(row().className).not.toMatch(/(^| )flex-col( |$)/);
    await userEvent.click(screen.getByRole("button", { name: "Open picker" }));
    expect(row().className).toMatch(/(^| )flex-col( |$)/);
    await userEvent.click(screen.getByRole("button", { name: "Close picker" }));
    expect(row().className).not.toMatch(/(^| )flex-col( |$)/);
  });
});
