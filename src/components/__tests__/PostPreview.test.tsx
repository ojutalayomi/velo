import { configureStore } from "@reduxjs/toolkit";
import { render, screen, waitFor } from "@testing-library/react";
import { Provider } from "react-redux";

import PostPreview from "@/components/PostPreview";
import { getPost } from "@/lib/getStatus";
import postsReducer from "@/redux/postsSlice";

let mockUser: { _id: string } = { _id: "u1" };
const shareProps = jest.fn();

jest.mock("next/navigation", () => ({
  useRouter: () => ({ push: jest.fn(), back: jest.fn() }),
  useParams: () => ({ username: "ada", id: "p1", index: "0" }),
}));
jest.mock("@/app/providers/SocketProvider", () => ({ useSocket: () => ({ emit: jest.fn(), on: jest.fn(), off: jest.fn() }) }));
jest.mock("@/app/providers/UserProvider", () => ({ useUser: () => ({ userdata: mockUser }) }));
jest.mock("@/hooks/useNavigateWithHistory", () => ({ useNavigateWithHistory: () => jest.fn() }));
jest.mock("@/lib/toast", () => ({ toast: { error: jest.fn(), warning: jest.fn(), success: jest.fn() } }));
jest.mock("@/lib/getStatus", () => ({ getPost: jest.fn(), fetchCommentsPage: jest.fn() }));
jest.mock("swiper", () => ({ __esModule: true, default: class {} }));
jest.mock("@/components/Footer", () => ({ Footer: () => null }));
jest.mock("@/components/imageContent", () => ({ __esModule: true, default: () => null }));
jest.mock("@/components/PostCard", () => ({ __esModule: true, default: () => null }));
jest.mock("@/components/PostAnalytics", () => ({ __esModule: true, default: () => null }));
jest.mock("@/components/CommentComposer", () => ({ __esModule: true, default: () => null }));
jest.mock("@/templates/mediaSlides", () => ({ __esModule: true, default: () => <div data-testid="slides" /> }));
jest.mock("@/templates/PostProps", () => ({ Comments: () => null, formatNo: (n: number) => String(n) }));
jest.mock("@/components/comments/CaptionBlock", () => ({
  CaptionBlock: ({ post, isOwn }: { post: { Caption: string }; isOwn: boolean }) => (
    <p data-testid="caption" data-own={String(isOwn)}>{post.Caption}</p>
  ),
}));
jest.mock("@/components/ShareButton", () => ({
  __esModule: true,
  default: ({ post, children }: { post?: { PostID: string }; children: React.ReactNode }) => {
    shareProps(post);
    return <>{children}</>;
  },
}));

const fetched = {
  PostID: "p1",
  _id: "p1",
  UserId: "u1",
  Username: "ada",
  Caption: "Fetched caption",
  Image: ["https://post-s.s3.amazonaws.com/a.png"],
  Type: "post",
  NoOfComment: 0,
};

beforeEach(() => {
  jest.clearAllMocks();
  mockUser = { _id: "u1" };
  (getPost as jest.Mock).mockResolvedValue({ post: fetched });
  window.matchMedia = ((q: string) =>
    ({ matches: false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }) as unknown as MediaQueryList) as typeof window.matchMedia;
});

const renderPreview = () => {
  // The feed has finished loading (without this post in it), as on a direct visit to the link.
  const initial = postsReducer(undefined, { type: "init" });
  const store = configureStore({ reducer: { posts: postsReducer }, preloadedState: { posts: { ...initial, loading: false } } });
  return render(
    <Provider store={store}>
      <PostPreview />
    </Provider>
  );
};

describe("PostPreview opened straight from its link", () => {
  it("doesn't crash while the post is not in the store yet, then shows the fetched post", async () => {
    // The post isn't in Redux on a direct visit or a refresh; this used to throw reading `UserId`.
    expect(renderPreview).not.toThrow();
    await waitFor(() => expect(getPost).toHaveBeenCalledWith("p1"));
    expect(await screen.findByTestId("caption")).toHaveTextContent("Fetched caption");
  });

  it("knows the viewer is the author once the post is fetched, and gives Share the post", async () => {
    renderPreview();
    expect(await screen.findByTestId("caption")).toHaveAttribute("data-own", "true");
    await waitFor(() => expect(shareProps).toHaveBeenLastCalledWith(expect.objectContaining({ PostID: "p1" })));
  });

  it("doesn't treat someone else as the author", async () => {
    mockUser = { _id: "someone-else" };
    renderPreview();
    expect(await screen.findByTestId("caption")).toHaveAttribute("data-own", "false");
  });
});
