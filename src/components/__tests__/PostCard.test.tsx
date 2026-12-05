import { configureStore } from "@reduxjs/toolkit";
import { act, render, screen, waitFor } from "@testing-library/react";
import { Provider } from "react-redux";

import PostCard from "@/components/PostCard";
import postsReducer from "@/redux/postsSlice";

jest.mock("next/navigation", () => ({
  usePathname: () => "/home",
  useRouter: () => ({ push: jest.fn(), replace: jest.fn() }),
}));
jest.mock("@/app/providers/SocketProvider", () => ({ useSocket: () => null }));
jest.mock("@/app/providers/UserProvider", () => ({ useUser: () => ({ userdata: { _id: "me" } }) }));
jest.mock("@/lib/toast", () => ({ toast: Object.assign(jest.fn(), { error: jest.fn(), success: jest.fn() }) }));
jest.mock("@/components/PostMaker", () => ({ __esModule: true, default: ({ children }: { children?: React.ReactNode }) => <>{children}</> }));
jest.mock("@/components/ShareButton", () => ({ __esModule: true, default: ({ children }: { children?: React.ReactNode }) => <>{children}</> }));
jest.mock("@/components/ReportDialog", () => ({ __esModule: true, default: () => null }));
jest.mock("@/templates/ThreadSlides", () => ({ __esModule: true, default: () => <div data-testid="media" /> }));

// The preview card itself is tested on its own: here only the post's side of the deal matters.
let mockAvailable: ((available: boolean) => void) | undefined;
jest.mock("@/components/LinkPreview", () => ({
  LinkPreview: ({ url, onAvailable }: { url: string; onAvailable?: (available: boolean) => void }) => {
    mockAvailable = onAvailable;
    return <div data-testid="link-preview">{url}</div>;
  },
}));

beforeAll(() => {
  window.matchMedia = ((query: string) =>
    ({ matches: false, media: query, addEventListener: () => {}, removeEventListener: () => {} }) as unknown as MediaQueryList) as typeof window.matchMedia;
});

beforeEach(() => {
  mockAvailable = undefined;
});

const post = (overrides: Record<string, unknown> = {}) => ({
  _id: "p1",
  PostID: "p1-abcd",
  UserId: "u1",
  Username: "ada",
  NameOfPoster: "Ada Lovelace",
  DisplayPicture: "",
  Caption: "",
  Image: [],
  Type: "post",
  TimeOfPost: "1/12/2026, 10:00:00",
  NoOfLikes: 0,
  NoOfComment: 0,
  NoOfShares: 0,
  NoOfBookmarks: 0,
  ...overrides,
});

async function mount(overrides: Record<string, unknown>, props: { threadIndent?: boolean } = {}) {
  const store = configureStore({ reducer: { posts: postsReducer } as never });
  const view = render(
    <Provider store={store}>
      <PostCard postData={post(overrides) as never} {...props} />
    </Provider>
  );
  await screen.findByText("Ada Lovelace");
  return view;
}

const URL_ONLY = "https://example.com/story";

describe("PostCard: link preview for caption-only posts", () => {
  it("shows the link as text until its card is ready, then the card alone", async () => {
    await mount({ Caption: URL_ONLY });
    expect(screen.getByRole("link", { name: URL_ONLY })).toBeInTheDocument();
    expect(screen.getByTestId("link-preview")).toHaveTextContent(URL_ONLY);

    act(() => mockAvailable?.(true));
    await waitFor(() => expect(screen.queryByRole("link", { name: URL_ONLY })).toBeNull());
    expect(screen.getByTestId("link-preview")).toBeInTheDocument();
  });

  it("keeps the link as text when there is no preview to show", async () => {
    await mount({ Caption: URL_ONLY });
    act(() => mockAvailable?.(false));
    expect(screen.getByRole("link", { name: URL_ONLY })).toBeInTheDocument();
  });

  it("shows the words and the card of a caption that has both", async () => {
    await mount({ Caption: `Worth a read ${URL_ONLY}` });
    act(() => mockAvailable?.(true));
    expect(screen.getByText(/Worth a read/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: URL_ONLY })).toBeInTheDocument();
    expect(screen.getByTestId("link-preview")).toHaveTextContent(URL_ONLY);
  });

  it("previews the first link of a caption, without the full stop that ends the sentence", async () => {
    await mount({ Caption: `Start here: ${URL_ONLY}. Then https://other.example.com` });
    expect(screen.getByTestId("link-preview")).toHaveTextContent(URL_ONLY);
    expect(screen.getByTestId("link-preview").textContent).not.toMatch(/\.$/);
  });

  it("has no card for a caption without a link", async () => {
    await mount({ Caption: "just words" });
    expect(screen.queryByTestId("link-preview")).toBeNull();
  });

  it("has no card when the post has media", async () => {
    await mount({ Caption: `look ${URL_ONLY}`, Image: ["a.jpg"] });
    expect(screen.queryByTestId("link-preview")).toBeNull();
    expect(screen.getByTestId("media")).toBeInTheDocument();
  });
});

describe("PostCard in a thread (threadIndent)", () => {
  it("indents the post's content as one block and leaves the avatar row alone", async () => {
    const { container } = await mount({ Caption: `hi ${URL_ONLY}` }, { threadIndent: true });
    const indent = screen.getByTestId("link-preview").closest(".pl-13");
    expect(indent).not.toBeNull();
    expect(indent).toContainElement(screen.getByRole("button", { name: "Like post" }));
    expect(screen.getByText("Ada Lovelace").closest(".pl-13")).toBeNull();
    // No padding on the card itself: that is what stretched a preview's background into the margin.
    expect(screen.getByTestId("link-preview")).not.toHaveClass("pl-13");
    expect(container.innerHTML).not.toContain("[&>:not(");
  });

  it("does not indent anything outside a thread", async () => {
    const { container } = await mount({ Caption: `hi ${URL_ONLY}` });
    expect(container.querySelector(".pl-13")).toBeNull();
  });
});
