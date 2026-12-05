import { render, screen, waitFor } from "@testing-library/react";

import ExploreReel from "@/components/ExploreReel";
import { clearExplorePostsCache } from "@/lib/explorePostsCache";
import { fetchExplorePosts, getPost } from "@/lib/getStatus";
import { toast } from "@/lib/toast";
import type { ClientPostSchema } from "@/lib/types/type";

let mockStart: string | null = null;

jest.mock("@/lib/toast", () => ({ toast: { error: jest.fn(), success: jest.fn(), warning: jest.fn() } }));
jest.mock("@/lib/getStatus", () => ({ fetchExplorePosts: jest.fn(), getPost: jest.fn() }));
jest.mock("next/navigation", () => ({
  useRouter: () => ({ push: jest.fn(), back: jest.fn(), replace: jest.fn() }),
  useSearchParams: () => ({ get: (key: string) => (key === "start" ? mockStart : null) }),
}));
jest.mock("@/redux/hooks", () => ({ useAppDispatch: () => jest.fn() }));
jest.mock("@/app/providers/SocketProvider", () => ({ useSocket: () => null }));
jest.mock("@/app/providers/UserProvider", () => ({ useUser: () => ({ userdata: { _id: "viewer" } }) }));
jest.mock("@/components/CommentsDrawer", () => ({ __esModule: true, default: () => null }));
jest.mock("@/components/PostAnalytics", () => ({ __esModule: true, default: () => null }));
jest.mock("@/components/ShareButton", () => ({
  __esModule: true,
  default: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

const reel = (id: string, caption: string, change: Partial<ClientPostSchema> = {}) =>
  ({
    _id: `_${id}`,
    PostID: id,
    UserId: "author",
    Username: "ada",
    NameOfPoster: "Ada",
    Caption: caption,
    Image: [`https://post-s.s3.amazonaws.com/${id}.jpg`],
    NoOfLikes: 0,
    NoOfComment: 0,
    NoOfShares: 0,
    NoOfBookmarks: 0,
    ...change,
  }) as unknown as ClientPostSchema;


beforeAll(() => {
  window.IntersectionObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
    takeRecords() {
      return [];
    }
  } as unknown as typeof IntersectionObserver;
  Element.prototype.scrollTo = jest.fn();
  HTMLMediaElement.prototype.play = jest.fn().mockResolvedValue(undefined);
  HTMLMediaElement.prototype.pause = jest.fn();
});

beforeEach(() => {
  jest.clearAllMocks();
  clearExplorePostsCache();
  mockStart = null;
  (fetchExplorePosts as jest.Mock).mockResolvedValue({
    data: [reel("a", "First in feed"), reel("b", "Second in feed")],
    pagination: { skip: 0, limit: 2, hasMore: false },
  });
});

describe("ExploreReel and pull-to-refresh", () => {
  it("keeps the browser from reloading the page when the reader swipes down on the first reel, and gives it back when leaving", async () => {
    const { unmount } = render(<ExploreReel />);
    await screen.findByText("First in feed");
    expect(document.documentElement).toHaveClass("overscroll-y-none");
    unmount();
    expect(document.documentElement).not.toHaveClass("overscroll-y-none");
  });
});

describe("ExploreReel opened at a reel", () => {
  it("puts a reel that isn't in the first page of the feed first", async () => {
    mockStart = "shared";
    (getPost as jest.Mock).mockResolvedValue({ post: reel("shared", "Sent in a chat") });
    render(<ExploreReel />);

    await screen.findByText("Sent in a chat");
    expect(getPost).toHaveBeenCalledWith("shared");
    const all = screen.getAllByText(/Sent in a chat|First in feed|Second in feed/).map((n) => n.textContent);
    expect(all).toEqual(["Sent in a chat", "First in feed", "Second in feed"]);
  });

  it("doesn't fetch it when the feed already has it", async () => {
    mockStart = "b";
    render(<ExploreReel />);
    await screen.findByText("Second in feed");
    expect(getPost).not.toHaveBeenCalled();
  });

  it("asks once, however often the list changes", async () => {
    mockStart = "shared";
    (getPost as jest.Mock).mockResolvedValue({ post: reel("shared", "Sent in a chat") });
    const { rerender } = render(<ExploreReel />);
    await screen.findByText("Sent in a chat");
    rerender(<ExploreReel />);
    expect(getPost).toHaveBeenCalledTimes(1);
  });

  it("says so when the reel can't be read, and still shows the feed", async () => {
    mockStart = "gone";
    (getPost as jest.Mock).mockRejectedValue(new Error("Oops! Post not found."));
    render(<ExploreReel />);

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("This reel isn't available"));
    expect(await screen.findByText("First in feed")).toBeInTheDocument();
  });

  it("won't open a post with nothing to watch", async () => {
    mockStart = "texty";
    (getPost as jest.Mock).mockResolvedValue({ post: reel("texty", "Just words", { Image: [] }) });
    render(<ExploreReel />);

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("This reel isn't available"));
    expect(screen.queryByText("Just words")).toBeNull();
  });

  it("doesn't look anything up when opened without a start", async () => {
    render(<ExploreReel />);
    await screen.findByText("First in feed");
    expect(getPost).not.toHaveBeenCalled();
  });
});
