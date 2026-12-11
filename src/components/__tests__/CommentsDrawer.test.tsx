import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import CommentsDrawer from "@/components/CommentsDrawer";
import { fetchCommentsPage } from "@/lib/getStatus";
import type { ClientPostSchema } from "@/lib/types/type";

const mockEmit = jest.fn();
const mockDispatch = jest.fn();
const socketHandlers: Record<string, (data: unknown) => void> = {};
const mockSocket = {
  emit: (...a: unknown[]) => mockEmit(...a),
  on: (event: string, fn: (data: unknown) => void) => {
    socketHandlers[event] = fn;
  },
  off: (event: string) => {
    delete socketHandlers[event];
  },
};
let mockUser: { _id: string; displayPicture: string } = { _id: "me", displayPicture: "" };

jest.mock("@/app/providers/SocketProvider", () => ({ useSocket: () => mockSocket }));
jest.mock("@/app/providers/UserProvider", () => ({ useUser: () => ({ userdata: mockUser }) }));
jest.mock("@/redux/hooks", () => ({ useAppDispatch: () => mockDispatch }));
jest.mock("@/lib/getStatus", () => ({ fetchCommentsPage: jest.fn() }));
jest.mock("@/components/VerificationComponent", () => ({ Statuser: () => null }));
const mockUpload = jest.fn();
const mockToast = { error: jest.fn(), warning: jest.fn() };
jest.mock("@/lib/postMediaUpload", () => ({ uploadPostMedia: (...a: unknown[]) => mockUpload(...a) }));
jest.mock("@/lib/toast", () => ({
  toast: { error: (...a: unknown[]) => mockToast.error(...a), warning: (...a: unknown[]) => mockToast.warning(...a) },
}));
jest.mock("@/lib/klipy", () => ({
  ...jest.requireActual("@/lib/klipy"),
  klipyEnabled: () => true,
  reportKlipyShare: jest.fn(),
}));
jest.mock("@/components/chat/ExpressionPicker", () => ({
  ExpressionPicker: ({ onGif, onEmoji }: { onGif?: (pick: unknown) => void; onEmoji: (e: string) => void }) => (
    <>
      <button aria-label="Add an emoji" onClick={() => onEmoji("😀")} />
      {onGif && (
        <button
          aria-label="Add a GIF or sticker"
          onClick={() =>
            onGif({
              kind: "stickers",
              item: { slug: "wave", title: "Wave", url: "https://static.klipy.com/wave.webp", width: 200, height: 200 },
              query: "wave",
              customerId: "cust",
            })
          }
        />
      )}
    </>
  ),
}));

const fetchPage = fetchCommentsPage as jest.Mock;

const photo = (name = "a.png", type = "image/png") => new File(["x"], name, { type });
const choose = (...files: File[]) =>
  fireEvent.change(screen.getByLabelText("Choose photos or videos"), { target: { files } });
const UPLOADED = "https://post-s.s3.amazonaws.com/2026/12/11/me/a-ab12.png";

beforeAll(() => {
  URL.createObjectURL = jest.fn(() => "blob:preview");
  URL.revokeObjectURL = jest.fn();
  window.matchMedia = ((q: string) =>
    ({ matches: false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }) as unknown as MediaQueryList) as typeof window.matchMedia;
  window.IntersectionObserver = class {
    observe() {}
    disconnect() {}
    unobserve() {}
    takeRecords() {
      return [];
    }
  } as unknown as typeof IntersectionObserver;
  Element.prototype.scrollTo = jest.fn();
});

const make = (over: Partial<ClientPostSchema>): ClientPostSchema =>
  ({
    _id: "x",
    PostID: "x",
    UserId: "author",
    ParentId: "",
    Username: "author",
    NameOfPoster: "Ada Author",
    DisplayPicture: "",
    Verified: false,
    Caption: "",
    TimeOfPost: new Date().toISOString(),
    NoOfComment: 0,
    Visibility: "everyone",
    WhoCanComment: "everyone",
    IsFollowing: false,
    Type: "post",
    ...over,
  }) as ClientPostSchema;

const reel = make({ _id: "reel", PostID: "reel", Caption: "Sunset at the beach", NoOfComment: 2 });
const first = make({ _id: "c1", PostID: "c1", ParentId: "reel", Username: "bola", Caption: "Lovely!", NoOfComment: 2 });
const gifComment = make({
  _id: "c2",
  PostID: "c2",
  ParentId: "reel",
  Username: "chi",
  Caption: "",
  Gif: { provider: "klipy", kind: "gifs", slug: "cat", url: "https://static.klipy.com/cat.webp", title: "Dancing cat", width: 300, height: 200 },
});
const reply = (id: string, parent: string, username: string, caption: string) =>
  make({ _id: id, PostID: id, ParentId: parent, Username: username, Caption: caption });

const page = (data: ClientPostSchema[], hasMore = false) => ({
  data,
  message: "Success",
  pagination: { skip: 0, limit: 20, hasMore },
});

function setup(props: Partial<React.ComponentProps<typeof CommentsDrawer>> = {}) {
  const onClose = jest.fn();
  const onToggleFollow = jest.fn();
  const onRequireSignIn = jest.fn();
  render(
    <CommentsDrawer
      post={reel}
      open
      onClose={onClose}
      onToggleFollow={onToggleFollow}
      onRequireSignIn={onRequireSignIn}
      {...props}
    />
  );
  return { onClose, onToggleFollow, onRequireSignIn };
}

beforeEach(() => {
  jest.clearAllMocks();
  mockUser = { _id: "me", displayPicture: "" };
  mockUpload.mockResolvedValue([UPLOADED]);
  Object.keys(socketHandlers).forEach((k) => delete socketHandlers[k]);
  fetchPage.mockImplementation(async (parentId: string) => {
    if (parentId === "reel") return page([first, gifComment]);
    if (parentId === "c1") return page([reply("r1", "c1", "ayo", "Thanks!"), reply("r2", "c1", "dee", "Same here")]);
    return page([]);
  });
});

describe("CommentsDrawer: the caption", () => {
  it("shows the caption first, so tapping it on the reel has somewhere to land", async () => {
    setup();
    const caption = within(await screen.findByRole("region", { name: "Caption" }));
    expect(caption.getByText("Sunset at the beach")).toBeInTheDocument();
    expect(caption.getByText("Ada Author")).toBeInTheDocument();
  });

  it("clips a long caption until asked", async () => {
    setup({ post: make({ ...reel, Caption: "word ".repeat(80) }) });
    expect(await screen.findByTestId("caption-text")).toHaveClass("line-clamp-3");
    await userEvent.click(screen.getByRole("button", { name: "more" }));
    expect(screen.getByTestId("caption-text")).not.toHaveClass("line-clamp-3");
  });

  it("needs no 'more' button for a short caption", async () => {
    setup();
    await screen.findByText("Lovely!");
    expect(screen.queryByRole("button", { name: "more" })).toBeNull();
  });

  it("starts expanded when opened by tapping the caption", async () => {
    setup({ post: make({ ...reel, Caption: "word ".repeat(80) }), expandCaption: true });
    expect(await screen.findByTestId("caption-text")).not.toHaveClass("line-clamp-3");
    expect(screen.getByRole("button", { name: "Show less" })).toBeInTheDocument();
  });

  it("has a follow button for someone else's reel, and none for your own", async () => {
    const { onToggleFollow } = setup();
    await userEvent.click(await screen.findByRole("button", { name: "Follow" }));
    expect(onToggleFollow).toHaveBeenCalledTimes(1);
  });

  it("does not offer to follow yourself", async () => {
    setup({ post: make({ ...reel, UserId: "me" }) });
    await screen.findByText("Lovely!");
    expect(screen.queryByRole("button", { name: /Follow/ })).toBeNull();
  });
});

describe("CommentsDrawer: comments and replies", () => {
  it("lists the comments, including a GIF comment with no words", async () => {
    setup();
    expect(await screen.findByText("Lovely!")).toBeInTheDocument();
    expect(screen.getByAltText("Dancing cat")).toHaveAttribute("src", "https://static.klipy.com/cat.webp");
    expect(fetchPage).toHaveBeenCalledWith("reel", 0, 20, "desc");
  });

  it("shows the photos and videos a comment carries, with or without words", async () => {
    const media = (name: string) => `https://post-s.s3.amazonaws.com/2026/12/11/abc/${name}`;
    fetchPage.mockImplementation(async (parentId: string) =>
      parentId === "reel"
        ? page([
            make({ _id: "m1", PostID: "m1", ParentId: "reel", Username: "kemi", Caption: "Look at this", Image: [media("a.png"), media("b.mp4")] }),
            make({ _id: "m2", PostID: "m2", ParentId: "reel", Username: "tolu", Caption: "", Image: [media("c.jpg")] }),
          ])
        : page([])
    );
    setup();
    expect(await screen.findByText("Look at this")).toBeInTheDocument();
    expect(screen.getAllByRole("group", { name: "Photos and videos" })).toHaveLength(2);
    expect(screen.getByRole("link", { name: "Open photo 1 of 2" })).toHaveAttribute("href", media("a.png"));
    expect(screen.getByLabelText("video 2 of 2")).toHaveAttribute("src", media("b.mp4"));
    expect(screen.getByRole("link", { name: "Open photo" })).toHaveAttribute("href", media("c.jpg"));
  });

  it("counts the comments in the title", async () => {
    setup();
    expect(await screen.findByText("Comments · 2")).toBeInTheDocument();
  });

  it("loads a comment's replies oldest first when asked, and hides them again", async () => {
    setup();
    await userEvent.click(await screen.findByRole("button", { name: "View 2 replies" }));
    expect(await screen.findByText("Thanks!")).toBeInTheDocument();
    expect(screen.getByText("Same here")).toBeInTheDocument();
    expect(fetchPage).toHaveBeenCalledWith("c1", 0, 10, "asc");

    await userEvent.click(screen.getByRole("button", { name: "Hide replies" }));
    expect(screen.queryByText("Thanks!")).toBeNull();
    // Opening again does not fetch twice.
    await userEvent.click(screen.getByRole("button", { name: "View 2 replies" }));
    expect(screen.getByText("Thanks!")).toBeInTheDocument();
    expect(fetchPage.mock.calls.filter(([id]) => id === "c1")).toHaveLength(1);
  });

  it("says which reply a deeper reply answers", async () => {
    fetchPage.mockImplementation(async (parentId: string) => {
      if (parentId === "reel") return page([first]);
      if (parentId === "c1") return page([reply("r1", "c1", "ayo", "Thanks!")].map((r) => ({ ...r, NoOfComment: 1 }) as ClientPostSchema));
      if (parentId === "r1") return page([reply("rr1", "r1", "bola", "Welcome")]);
      return page([]);
    });
    setup();
    await userEvent.click(await screen.findByRole("button", { name: "View 2 replies" }));
    await userEvent.click(await screen.findByRole("button", { name: "View 1 reply" }));
    const deep = (await screen.findByText("Welcome")).closest("p");
    expect(deep).toHaveTextContent("@ayoWelcome");
  });

  it("shows a message when nobody has commented", async () => {
    fetchPage.mockResolvedValue(page([]));
    setup();
    expect(await screen.findByText("No comments yet. Start the conversation.")).toBeInTheDocument();
  });

  it("shows the error with a way to try again", async () => {
    fetchPage.mockRejectedValueOnce(new Error("Network down"));
    setup();
    expect(await screen.findByText("Network down")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("Lovely!")).toBeInTheDocument();
  });
});

describe("CommentsDrawer: writing", () => {
  it("sends a comment on the reel", async () => {
    setup();
    await screen.findByText("Lovely!");
    await userEvent.type(screen.getByRole("textbox", { name: "Write a comment" }), "Great shot");
    await userEvent.click(screen.getByRole("button", { name: "Send comment" }));
    expect(mockEmit).toHaveBeenCalledWith(
      "post",
      expect.objectContaining({ Type: "comment", ParentId: "reel", Caption: "Great shot" })
    );
  });

  it("answers a comment: the chip says who, and the reply goes to that comment", async () => {
    setup();
    await userEvent.click(await screen.findByRole("button", { name: "Reply to bola" }));
    expect(screen.getByText(/Replying to/)).toHaveTextContent("Replying to @bola");
    await userEvent.type(screen.getByRole("textbox", { name: "Reply to bola" }), "Agreed");
    await userEvent.click(screen.getByRole("button", { name: "Send comment" }));

    expect(mockEmit).toHaveBeenCalledWith(
      "post",
      expect.objectContaining({ Type: "comment", ParentId: "c1", Caption: "Agreed" })
    );
    // Back to commenting on the reel, with the comment's replies open so the answer will show.
    expect(screen.queryByText(/Replying to/)).toBeNull();
    expect(await screen.findByText("Thanks!")).toBeInTheDocument();
    // A reply doesn't touch the reel's own comment count.
    expect(mockDispatch).not.toHaveBeenCalled();
  });

  it("can drop the reply and go back to commenting on the reel", async () => {
    setup();
    await userEvent.click(await screen.findByRole("button", { name: "Reply to bola" }));
    await userEvent.click(screen.getByRole("button", { name: "Cancel reply" }));
    expect(screen.getByRole("textbox", { name: "Write a comment" })).toBeInTheDocument();
  });

  it("sends a GIF or sticker as a comment of its own", async () => {
    setup();
    await screen.findByText("Lovely!");
    await userEvent.click(screen.getByRole("button", { name: "Add a GIF or sticker" }));
    expect(mockEmit).toHaveBeenCalledWith(
      "post",
      expect.objectContaining({
        Type: "comment",
        ParentId: "reel",
        Caption: "",
        Gif: expect.objectContaining({ provider: "klipy", kind: "stickers", slug: "wave", url: "https://static.klipy.com/wave.webp" }),
      })
    );
  });

  it("sends photos and videos with the comment, once they are uploaded", async () => {
    setup();
    await screen.findByText("Lovely!");
    await userEvent.type(screen.getByRole("textbox", { name: "Write a comment" }), "Look");
    choose(photo("a.png"));
    expect(screen.getByAltText("a.png")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Send comment" }));
    await waitFor(() => expect(mockEmit).toHaveBeenCalled());
    expect(mockUpload).toHaveBeenCalledWith([expect.objectContaining({ name: "a.png" })]);
    expect(mockEmit).toHaveBeenCalledWith(
      "post",
      expect.objectContaining({ Type: "comment", ParentId: "reel", Caption: "Look", Image: [UPLOADED] })
    );
    await waitFor(() => expect(screen.getByRole("textbox", { name: "Write a comment" })).toHaveValue(""));
    expect(screen.queryByAltText("a.png")).toBeNull();
    expect(mockDispatch).toHaveBeenCalled(); // the reel's comment count goes up
  });

  it("sends a photo with no words, and lets one be taken off first", async () => {
    setup();
    await screen.findByText("Lovely!");
    const send = screen.getByRole("button", { name: "Send comment" });
    expect(send).toBeDisabled();
    choose(photo("a.png"), photo("b.png"));
    expect(send).toBeEnabled();
    await userEvent.click(screen.getByRole("button", { name: "Remove a.png" }));
    await userEvent.click(send);
    await waitFor(() => expect(mockEmit).toHaveBeenCalled());
    expect(mockUpload).toHaveBeenCalledWith([expect.objectContaining({ name: "b.png" })]);
    expect(mockEmit).toHaveBeenCalledWith("post", expect.objectContaining({ Caption: "", Image: [UPLOADED] }));
  });

  it("sends photos to the comment being answered, and then goes back to the reel", async () => {
    setup();
    await userEvent.click(await screen.findByRole("button", { name: "Reply to bola" }));
    choose(photo("a.png"));
    await userEvent.click(screen.getByRole("button", { name: "Send comment" }));
    await waitFor(() => expect(mockEmit).toHaveBeenCalled());
    expect(mockEmit).toHaveBeenCalledWith(
      "post",
      expect.objectContaining({ ParentId: "c1", Image: [UPLOADED] })
    );
    // The reply chip stays until the upload is done, then the drawer goes back to the reel.
    await waitFor(() => expect(screen.queryByText(/Replying to/)).toBeNull());
    expect(mockDispatch).not.toHaveBeenCalled();
  });

  it("keeps what was written and says so when the upload fails", async () => {
    mockUpload.mockRejectedValue(new Error("Couldn't upload a.png."));
    setup();
    await screen.findByText("Lovely!");
    await userEvent.type(screen.getByRole("textbox", { name: "Write a comment" }), "keep me");
    choose(photo("a.png"));
    await userEvent.click(screen.getByRole("button", { name: "Send comment" }));
    await waitFor(() => expect(mockToast.error).toHaveBeenCalledWith("Couldn't upload a.png."));
    expect(mockEmit).not.toHaveBeenCalled();
    expect(screen.getByRole("textbox", { name: "Write a comment" })).toHaveValue("keep me");
    expect(screen.getByAltText("a.png")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("button", { name: "Send comment" })).toBeEnabled());
  });

  it("refuses a file a comment can't carry", async () => {
    setup();
    await screen.findByText("Lovely!");
    choose(photo("song.mp3", "audio/mpeg"));
    expect(mockToast.warning).toHaveBeenCalledWith(expect.stringContaining("song.mp3"));
    expect(screen.queryByRole("list", { name: "Attached media" })).toBeNull();
    expect(screen.getByRole("button", { name: "Send comment" })).toBeDisabled();
  });

  it("sends a signed-out visitor to sign in, without opening the file chooser", async () => {
    mockUser = { _id: "", displayPicture: "" };
    const open = jest.spyOn(HTMLInputElement.prototype, "click");
    const { onRequireSignIn } = setup();
    await screen.findByText("Lovely!");
    await userEvent.click(screen.getByRole("button", { name: "Add photos or videos" }));
    expect(onRequireSignIn).toHaveBeenCalled();
    expect(open).not.toHaveBeenCalled();
    open.mockRestore();
  });

  it("adds an emoji to the words", async () => {
    setup();
    await screen.findByText("Lovely!");
    await userEvent.click(screen.getByRole("button", { name: "Add an emoji" }));
    expect(screen.getByRole("textbox", { name: "Write a comment" })).toHaveValue("😀");
  });

  it("sends a signed-out visitor to sign in instead of posting", async () => {
    mockUser = { _id: "", displayPicture: "" };
    const { onRequireSignIn } = setup();
    await screen.findByText("Lovely!");
    await userEvent.click(screen.getByRole("textbox", { name: "Write a comment" }));
    expect(onRequireSignIn).toHaveBeenCalled();
    expect(mockEmit).not.toHaveBeenCalled();
  });

  it("has no box when comments are off, and says so", async () => {
    setup({ post: make({ ...reel, WhoCanComment: "none" }) });
    expect(await screen.findByText("Comments are turned off for this post.")).toBeInTheDocument();
    expect(screen.queryByRole("textbox")).toBeNull();
  });
});

describe("CommentsDrawer: live updates", () => {
  it("shows a new comment at the top and counts it", async () => {
    setup();
    await screen.findByText("Lovely!");
    act(() => socketHandlers.newComment({ blog: reply("n1", "reel", "ife", "First!") }));
    expect(await screen.findByText("First!")).toBeInTheDocument();
    expect(screen.getByText("Comments · 3")).toBeInTheDocument();
    const items = screen.getAllByRole("listitem");
    expect(within(items[0]).getByText("First!")).toBeInTheDocument();
  });

  it("shows a new reply under its comment when the replies are open, and bumps the count", async () => {
    setup();
    await userEvent.click(await screen.findByRole("button", { name: "View 2 replies" }));
    await screen.findByText("Same here");
    act(() => socketHandlers.newComment({ blog: reply("n2", "c1", "ife", "Me too") }));
    expect(await screen.findByText("Me too")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Hide replies" }));
    expect(screen.getByRole("button", { name: "View 3 replies" })).toBeInTheDocument();
  });

  it("ignores comments on other posts", async () => {
    setup();
    await screen.findByText("Lovely!");
    act(() => socketHandlers.newComment({ blog: reply("z", "elsewhere", "ife", "Not here") }));
    expect(screen.queryByText("Not here")).toBeNull();
  });
});

describe("CommentsDrawer: closing", () => {
  it("closes from its button", async () => {
    const { onClose } = setup();
    await userEvent.click(await screen.findByRole("button", { name: "Close comments" }));
    expect(onClose).toHaveBeenCalled();
  });

  it("renders nothing while closed", () => {
    setup({ open: false });
    expect(screen.queryByTestId("comments-panel")).toBeNull();
  });

  it("starts from the new reel's comments when another is opened", async () => {
    const other = make({ _id: "reel2", PostID: "reel2", Caption: "Another", NoOfComment: 0 });
    fetchPage.mockImplementation(async (id: string) => (id === "reel" ? page([first]) : page([reply("o1", "reel2", "kay", "On the other reel")])));
    const { rerender } = render(<CommentsDrawer post={reel} open onClose={jest.fn()} onToggleFollow={jest.fn()} />);
    await screen.findByText("Lovely!");
    rerender(<CommentsDrawer post={other} open onClose={jest.fn()} onToggleFollow={jest.fn()} />);
    expect(await screen.findByText("On the other reel")).toBeInTheDocument();
    expect(screen.queryByText("Lovely!")).toBeNull();
    await waitFor(() => expect(fetchPage).toHaveBeenCalledWith("reel2", 0, 20, "desc"));
  });
});
