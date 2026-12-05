import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import ShareButton from "@/components/ShareButton";
import { addReelToStatus } from "@/lib/reelShareApi";
import { toast } from "@/lib/toast";
import type { ClientPostSchema } from "@/lib/types/type";
import { upsertStatusGroup } from "@/redux/statusSlice";

const mockDispatch = jest.fn();
let mockUserId = "viewer";

jest.mock("@/lib/toast", () => ({ toast: { error: jest.fn(), success: jest.fn(), warning: jest.fn() } }));
jest.mock("@/lib/reelShareApi", () => ({ addReelToStatus: jest.fn() }));
jest.mock("@/redux/hooks", () => ({ useAppDispatch: () => mockDispatch }));
jest.mock("@/app/providers/SocketProvider", () => ({ useSocket: () => ({ emit: jest.fn() }) }));
jest.mock("@/app/providers/UserProvider", () => ({ useUser: () => ({ userdata: { _id: mockUserId } }) }));
jest.mock("@/components/PostMaker", () => ({ __esModule: true, default: () => null }));
jest.mock("@/components/ShareReelDialog", () => ({
  __esModule: true,
  default: ({ open, postId }: { open: boolean; postId: string }) =>
    open ? <div data-testid="reel-chat-picker">{postId}</div> : null,
}));

const post = (change: Partial<ClientPostSchema> = {}) =>
  ({
    PostID: "p1",
    UserId: "author",
    Type: "post",
    Visibility: "everyone",
    Image: ["https://post-s.s3.amazonaws.com/a.mp4"],
    NoOfShares: 0,
    Shared: false,
    ...change,
  }) as unknown as ClientPostSchema;

beforeAll(() => {
  window.matchMedia = ((q: string) =>
    ({ matches: false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }) as unknown as MediaQueryList) as typeof window.matchMedia;
});

beforeEach(() => {
  jest.clearAllMocks();
  mockUserId = "viewer";
});

/** Opens the share menu (the desktop one: the phone drawer shares the same options). */
async function openMenu(props: Partial<React.ComponentProps<typeof ShareButton>>) {
  render(
    <ShareButton {...props}>
      <span>Share it</span>
    </ShareButton>
  );
  const triggers = screen.getAllByText("Share it");
  await userEvent.click(triggers[triggers.length - 1]);
}

describe("ShareButton on a reel", () => {
  it("only offers repost and quote outside reels", async () => {
    await openMenu({ post: post() });
    expect(await screen.findByText("Repost")).toBeInTheDocument();
    expect(screen.getByText("Quote")).toBeInTheDocument();
    expect(screen.queryByText("Send in chat")).toBeNull();
    expect(screen.queryByText("Share to status")).toBeNull();
  });

  it("also offers to send it in a chat and to share it to status", async () => {
    await openMenu({ post: post(), reel: true });
    expect(await screen.findByText("Send in chat")).toBeInTheDocument();
    expect(screen.getByText("Share to status")).toBeInTheDocument();
  });

  it("leaves out sharing to status when the author turned it off, but still lets you send it in a chat", async () => {
    await openMenu({ post: post({ AllowStatusShare: false }), reel: true });
    expect(await screen.findByText("Send in chat")).toBeInTheDocument();
    expect(screen.queryByText("Share to status")).toBeNull();
  });

  it("never takes your own reel's status option away", async () => {
    mockUserId = "author";
    await openMenu({ post: post({ AllowStatusShare: false }), reel: true });
    expect(await screen.findByText("Share to status")).toBeInTheDocument();
  });

  it.each([
    ["friends-only", { Visibility: "friends" }],
    ["private", { Visibility: "me" }],
    ["a post with nothing to watch", { Image: [] }],
  ])("offers neither for %s posts", async (_name, change) => {
    await openMenu({ post: post(change as Partial<ClientPostSchema>), reel: true });
    expect(await screen.findByText("Repost")).toBeInTheDocument();
    expect(screen.queryByText("Send in chat")).toBeNull();
    expect(screen.queryByText("Share to status")).toBeNull();
  });

  it("opens the chat picker for this reel", async () => {
    await openMenu({ post: post(), reel: true });
    expect(screen.queryByTestId("reel-chat-picker")).toBeNull();
    await userEvent.click(await screen.findByText("Send in chat"));
    expect(await screen.findByTestId("reel-chat-picker")).toHaveTextContent("p1");
  });

  it("adds it to your status, puts the new status in the app and says so", async () => {
    const group = { user: { _id: "viewer" }, statuses: [{ _id: "s1" }] };
    (addReelToStatus as jest.Mock).mockResolvedValue({ ok: true, group });
    await openMenu({ post: post(), reel: true });
    await userEvent.click(await screen.findByText("Share to status"));

    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Added to your status"));
    expect(addReelToStatus).toHaveBeenCalledWith("p1");
    expect(mockDispatch).toHaveBeenCalledWith(upsertStatusGroup(group as never));
  });

  it("shows why it couldn't be added", async () => {
    (addReelToStatus as jest.Mock).mockResolvedValue({ ok: false, message: "The author has turned off sharing to status" });
    await openMenu({ post: post(), reel: true });
    await userEvent.click(await screen.findByText("Share to status"));

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("The author has turned off sharing to status"));
    expect(toast.success).not.toHaveBeenCalled();
    expect(mockDispatch).not.toHaveBeenCalled();
  });
});
