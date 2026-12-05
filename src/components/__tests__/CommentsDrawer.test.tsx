import { act, render, screen, waitFor, within } from "@testing-library/react";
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

beforeAll(() => {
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
