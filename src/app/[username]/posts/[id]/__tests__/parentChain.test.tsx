import { configureStore } from "@reduxjs/toolkit";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Provider } from "react-redux";

import PostPage from "@/app/[username]/posts/[id]/page";
import { getPost } from "@/lib/getStatus";
import postsReducer, { setLoading } from "@/redux/postsSlice";

// Next hands out the same params object between renders; the page lists it as an effect dependency.
const mockParams = { id: "c3" };
jest.mock("next/navigation", () => ({
  useParams: () => mockParams,
  usePathname: () => "/ada/posts/c3",
  useRouter: () => ({ push: jest.fn(), replace: jest.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));
jest.mock("@/app/providers/SocketProvider", () => ({ useSocket: () => null }));
jest.mock("@/app/providers/UserProvider", () => ({ useUser: () => ({ userdata: { _id: "me" } }) }));
jest.mock("@/hooks/useNavigateWithHistory", () => ({ useNavigateWithHistory: () => jest.fn() }));
jest.mock("@/components/CommentComposer", () => ({ __esModule: true, default: () => null }));
jest.mock("@/components/PostAnalytics", () => ({ __esModule: true, default: () => null }));
jest.mock("@/components/PostCard", () => ({
  __esModule: true,
  default: ({ postData, threadIndent }: { postData: { PostID: string }; threadIndent?: boolean }) => (
    <article data-testid="post" data-indent={threadIndent ? "yes" : undefined}>
      {postData.PostID}
    </article>
  ),
}));
jest.mock("@/lib/getStatus", () => ({ getPost: jest.fn(), fetchCommentsPage: jest.fn() }));

const post = (PostID: string, ParentId: string, Type = "comment") => ({ _id: PostID, PostID, ParentId, Type });
const byId: Record<string, ReturnType<typeof post>> = {
  c3: post("c3", "c2"),
  c2: post("c2", "c1"),
  c1: post("c1", "root"),
  root: post("root", "", "post"),
};

const { fetchCommentsPage } = jest.requireMock("@/lib/getStatus") as { fetchCommentsPage: jest.Mock };

const shown = () => screen.getAllByTestId("post").map((el) => el.textContent);
// Scrolling up past the top (a wheel gesture) asks for the next parent.
const pullDown = () => fireEvent.wheel(screen.getByText("c3").closest("div[class*='overflow-auto']") as HTMLElement, { deltaY: -200 });

beforeEach(() => {
  jest.clearAllMocks();
  (getPost as jest.Mock).mockImplementation(async (id: string) => ({ post: byId[id], message: "ok" }));
  fetchCommentsPage.mockResolvedValue({ data: [], message: "ok", pagination: { skip: 0, limit: 20, hasMore: false } });
});

function mount() {
  const store = configureStore({ reducer: { posts: postsReducer } as never });
  store.dispatch(setLoading(false)); // the feed is not loading, so the page fetches the post itself
  return render(
    <Provider store={store}>
      <PostPage />
    </Provider>
  );
}

describe("post page: the chain of parents", () => {
  it("shows one more parent each time the reader pulls down, all the way to the top post", async () => {
    mount();
    await waitFor(() => expect(shown()).toEqual(["c3"]));

    pullDown();
    await waitFor(() => expect(shown()).toEqual(["c2", "c3"]));

    pullDown();
    await waitFor(() => expect(shown()).toEqual(["c1", "c2", "c3"]));

    pullDown();
    await waitFor(() => expect(shown()).toEqual(["root", "c1", "c2", "c3"]));

    // The top post has no parent: another pull asks for nothing.
    (getPost as jest.Mock).mockClear();
    await act(async () => {
      pullDown();
    });
    expect(getPost).not.toHaveBeenCalled();
  });

  it("ties the posts together with a line", async () => {
    const { container } = mount();
    await waitFor(() => expect(shown()).toEqual(["c3"]));
    expect(container.querySelectorAll("[data-thread-line]")).toHaveLength(0);

    pullDown();
    await waitFor(() => expect(shown()).toEqual(["c2", "c3"]));
    pullDown();
    await waitFor(() => expect(shown()).toEqual(["c1", "c2", "c3"]));

    const kinds = [...container.querySelectorAll("[data-thread-line]")].map((el) => el.getAttribute("data-thread-line"));
    // The line is unbroken: c1 leads down, c2 is joined from above and leads down, the opened post is joined from above.
    expect(kinds).toEqual(["below", "above", "below", "above"]);
  });

  it("moves the parents' words in from the line, but not the opened post's", async () => {
    mount();
    await waitFor(() => expect(shown()).toEqual(["c3"]));
    pullDown();
    await waitFor(() => expect(shown()).toEqual(["c2", "c3"]));

    const [parent, opened] = screen.getAllByTestId("post");
    expect(parent).toHaveAttribute("data-indent", "yes");
    expect(opened).not.toHaveAttribute("data-indent");
  });

  it("never lets the browser reload the page when the reader drags down, whether or not there is a parent to reveal", async () => {
    const { unmount } = mount();
    await waitFor(() => expect(shown()).toEqual(["c3"]));
    expect(document.documentElement).toHaveClass("overscroll-y-none");

    pullDown();
    await waitFor(() => expect(shown()).toEqual(["c2", "c3"]));
    pullDown();
    await waitFor(() => expect(shown()).toEqual(["c1", "c2", "c3"]));
    pullDown();
    await waitFor(() => expect(shown()).toEqual(["root", "c1", "c2", "c3"]));
    // Still blocked at the top of the thread, where there is nothing left to reveal.
    expect(document.documentElement).toHaveClass("overscroll-y-none");

    unmount();
    expect(document.documentElement).not.toHaveClass("overscroll-y-none");
  });
});
