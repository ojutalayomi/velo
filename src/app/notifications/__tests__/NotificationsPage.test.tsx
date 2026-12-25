import { act, configure, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";

import NotificationPage from "@/app/notifications/page";
import type { NotificationActor, NotificationGroup } from "@/lib/types/type";
import { clearNotificationMemory } from "@/lib/notificationMemory";

configure({ asyncUtilTimeout: 5000 });
jest.setTimeout(20000);

const mockDispatch = jest.fn();
const mockPush = jest.fn();
const mockRouter = { push: mockPush };

const mockSocket = {
  handlers: new Map<string, (payload?: unknown) => void>(),
  on: jest.fn((event: string, handler: (payload?: unknown) => void) => {
    mockSocket.handlers.set(event, handler);
  }),
  off: jest.fn((event: string) => {
    mockSocket.handlers.delete(event);
  }),
};

jest.mock("@/app/providers/SocketProvider", () => ({
  useSocket: () => mockSocket,
}));

const mockUserId = { current: "u1" };
jest.mock("@/app/providers/UserProvider", () => ({
  useUser: () => ({ userdata: { _id: mockUserId.current } }),
}));

const mockSaveFeed = jest.fn();
const mockLoadFeed = jest.fn();
jest.mock("@/lib/feedCache", () => ({
  saveFeed: (...args: unknown[]) => mockSaveFeed(...args),
  loadFeed: (...args: unknown[]) => mockLoadFeed(...args),
}));

jest.mock("@/redux/hooks", () => ({
  useAppDispatch: () => mockDispatch,
}));

jest.mock("@/hooks/useNavigateWithHistory", () => ({
  useNavigateWithHistory: () => jest.fn(),
}));

jest.mock("next/navigation", () => ({
  useRouter: () => mockRouter,
}));

jest.mock("next/link", () => ({
  __esModule: true,
  default: ({ href, children, ...props }: { href: string; children: ReactNode }) => (
    <a href={String(href)} {...props}>
      {children}
    </a>
  ),
}));

const alex: NotificationActor = {
  id: "a1",
  name: "Alex Johnson",
  username: "alex",
  displayPicture: "",
  verified: true,
};

const sam: NotificationActor = {
  id: "a2",
  name: "Sam Lee",
  username: "sam",
  displayPicture: "",
  verified: false,
};

function group(overrides: Partial<NotificationGroup> = {}): NotificationGroup {
  return {
    groupKey: "like:post:p1",
    type: "like",
    targetType: "post",
    targetId: "p1",
    url: "/alex/posts/p1",
    latestAt: new Date().toISOString(),
    count: 2,
    actorCount: 2,
    unread: true,
    actors: [alex, sam],
    ...overrides,
  };
}

/** The line a notification reads as. A verified badge sits inside it, so it is not a single text node. */
const sentence = (text: string) => (_: string, element: Element | null) =>
  element?.tagName === "P" && element.textContent === text;

function jsonResponse(body: unknown, status = 200) {
  return Promise.resolve({
    ok: status < 400,
    status,
    json: async () => body,
  } as Response);
}

const fetchMock = jest.fn();

function installFetch(data: NotificationGroup[]) {
  fetchMock.mockImplementation((input: RequestInfo | URL) => {
    const url = String(input);

    if (url.includes("/api/notifications/read")) {
      return jsonResponse({ success: true, modified: 2, unreadCount: 0 });
    }

    const parsed = new URL(url, "http://localhost");
    const tab = parsed.searchParams.get("tab");
    const filtered =
      tab === "mentions"
        ? data.filter((item) => item.type === "mention")
        : tab === "verified"
          ? data.filter((item) => item.actors.some((actor) => actor.verified))
          : data;

    return jsonResponse({
      data: filtered,
      pagination: { skip: 0, limit: 30, hasMore: false },
      unreadCount: 2,
    });
  });
}

function requestUrls() {
  return fetchMock.mock.calls.map(([input]) => String(input));
}

beforeEach(() => {
  clearNotificationMemory();
  jest.clearAllMocks();
  mockSocket.handlers.clear();
  global.fetch = fetchMock as unknown as typeof fetch;
  mockUserId.current = "u1";
  mockSaveFeed.mockResolvedValue(true);
  mockLoadFeed.mockResolvedValue(null);
});

describe("Notifications page", () => {
  it("renders grouped rows and marks the inbox read once", async () => {
    installFetch([group()]);

    render(<NotificationPage />);

    expect(
      await screen.findByText(sentence("Alex Johnson and Sam Lee liked your post"))
    ).toBeInTheDocument();

    await waitFor(() => {
      expect(requestUrls()).toContain("/api/notifications/read");
    });
    expect(requestUrls().filter((url) => url === "/api/notifications/read")).toHaveLength(1);

    const readCall = fetchMock.mock.calls.find(([input]) =>
      String(input).includes("/api/notifications/read")
    );
    const init = readCall?.[1] as RequestInit;
    expect(JSON.parse(String(init.body))).toEqual({
      before: expect.any(String),
    });
  });

  it("requests the mentions tab when it is selected", async () => {
    installFetch([group()]);
    const user = userEvent.setup();

    render(<NotificationPage />);
    await screen.findByText(sentence("Alex Johnson and Sam Lee liked your post"));

    await user.click(screen.getByRole("tab", { name: "Mentions" }));

    await waitFor(() => {
      expect(
        requestUrls().some((url) => url.includes("tab=mentions"))
      ).toBe(true);
    });
    expect(await screen.findByText("No mentions yet.")).toBeInTheDocument();
  });

  it("shows the empty state for the active tab", async () => {
    installFetch([]);
    render(<NotificationPage />);

    expect(await screen.findByText("You're all caught up.")).toBeInTheDocument();
  });

  it("merges live notification events into the list", async () => {
    installFetch([group({ actors: [alex], actorCount: 1, count: 1 })]);
    render(<NotificationPage />);

    expect(await screen.findByText(sentence("Alex Johnson liked your post"))).toBeInTheDocument();

    const handler = mockSocket.handlers.get("notification:new");
    expect(handler).toBeDefined();

    await act(async () => {
      handler?.({
        notification: {
          groupKey: "like:post:p1",
          type: "like",
          targetType: "post",
          targetId: "p1",
          url: "/alex/posts/p1",
          createdAt: new Date().toISOString(),
          actor: sam,
        },
        unreadCount: 3,
      });
    });

    expect(
      await screen.findByText(sentence("Alex Johnson and Sam Lee liked your post"))
    ).toBeInTheDocument();
  });

  it("redirects to login when the API returns 401", async () => {
    fetchMock.mockResolvedValue(jsonResponse({ message: "Unauthorized" }, 401));

    render(<NotificationPage />);

    await waitFor(() => {
      expect(mockPush).toHaveBeenCalledWith("/accounts/login");
    });
  });

  it("saves the first page of each tab for offline use", async () => {
    installFetch([group()]);
    render(<NotificationPage />);
    await screen.findByText(sentence("Alex Johnson and Sam Lee liked your post"));
    expect(mockSaveFeed).toHaveBeenCalledWith(
      "notifications:all",
      "u1",
      [expect.objectContaining({ groupKey: "like:post:p1" })],
      expect.anything()
    );
  });

  it("shows the saved list when offline and does not mark it read", async () => {
    mockLoadFeed.mockResolvedValue({ data: [group()], pagination: {}, savedAt: 1 });
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
    render(<NotificationPage />);
    expect(await screen.findByText(sentence("Alex Johnson and Sam Lee liked your post"))).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Showing what was saved");
    expect(requestUrls().some((u) => u.includes("/read"))).toBe(false);
  });

  it("says so when offline with nothing saved", async () => {
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
    render(<NotificationPage />);
    expect(await screen.findByText("Could not load notifications.")).toBeInTheDocument();
  });

  it("retries from the saved copy once the user is known", async () => {
    mockUserId.current = "";
    mockLoadFeed.mockImplementation(async (_key: string, uid: string) =>
      uid ? { data: [group()], pagination: {}, savedAt: 1 } : null
    );
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
    const view = render(<NotificationPage />);
    expect(await screen.findByText("Could not load notifications.")).toBeInTheDocument();
    mockUserId.current = "u1";
    view.rerender(<NotificationPage />);
    expect(await screen.findByText(sentence("Alex Johnson and Sam Lee liked your post"))).toBeInTheDocument();
  });
});

describe("Notifications page: a flat list", () => {
  it("lists each notification as a link to what it is about", async () => {
    installFetch([
      group({ groupKey: "a", url: "/alex/posts/p1", unread: false }),
      group({ groupKey: "b", type: "follow", targetType: "user", url: "/sam", actors: [sam], actorCount: 1, unread: false }),
    ]);
    render(<NotificationPage />);

    const items = await screen.findAllByRole("listitem");
    expect(items).toHaveLength(2);
    expect(items[0].querySelector("a")).toHaveAttribute("href", "/alex/posts/p1");
    expect(items[1].querySelector("a")).toHaveAttribute("href", "/sam");
    expect(items[1]).toHaveTextContent("Sam Lee started following you");
  });

  it("marks only the unread ones", async () => {
    installFetch([
      group({ groupKey: "new", unread: true }),
      group({ groupKey: "old", type: "follow", targetType: "user", actors: [sam], actorCount: 1, unread: false }),
    ]);
    render(<NotificationPage />);

    const [unread, read] = await screen.findAllByRole("listitem");
    expect(unread.querySelector("[aria-label='Unread notification']")).not.toBeNull();
    expect(read.querySelector("[aria-label='Unread notification']")).toBeNull();
  });

  it("shows a snippet without quotation marks around it", async () => {
    installFetch([group({ type: "comment", snippet: "Nice one", unread: false })]);
    render(<NotificationPage />);

    expect(await screen.findByText("Nice one")).toBeInTheDocument();
  });

  it("explains an empty tab", async () => {
    installFetch([]);
    const user = userEvent.setup();
    render(<NotificationPage />);

    expect(await screen.findByText("Likes, replies, follows and mentions will show up here.")).toBeInTheDocument();
    await user.click(screen.getByRole("tab", { name: "Mentions" }));
    expect(await screen.findByText("When someone @mentions you, it will show up here.")).toBeInTheDocument();
  });

  it("has a real back button and a link to the settings page", async () => {
    installFetch([]);
    render(<NotificationPage />);
    await screen.findByText("You're all caught up.");

    expect(screen.getByRole("button", { name: "Go back" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Notification settings" })).toHaveAttribute(
      "href",
      "/notifications/settings"
    );
  });

  it("keeps the notification settings off this page", async () => {
    installFetch([group()]);
    render(<NotificationPage />);
    await screen.findByText(sentence("Alex Johnson and Sam Lee liked your post"));

    expect(screen.queryByText(/Push notifications/)).toBeNull();
    expect(screen.queryByRole("switch")).toBeNull();
  });
});

describe("Notifications page: what is new", () => {
  const marker = "[aria-label='Unread notification']";
  const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 50)); });

  it("keeps the unread markers once the inbox has been marked read", async () => {
    installFetch([group({ unread: true })]);
    render(<NotificationPage />);
    const row = (await screen.findByText(sentence("Alex Johnson and Sam Lee liked your post"))).closest("li")!;

    await waitFor(() => expect(requestUrls()).toContain("/api/notifications/read"));
    await settle();

    expect(mockDispatch).toHaveBeenCalled(); // the nav badge was cleared...
    expect(row.querySelector(marker)).not.toBeNull(); // ...but what was new still shows
  });

  it("still marks what was new after switching tabs, when the server no longer says unread", async () => {
    let opened = false;
    fetchMock.mockImplementation((input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/api/notifications/read")) {
        opened = true;
        return jsonResponse({ success: true, unreadCount: 0 });
      }
      // Once the inbox has been marked read, the server reports every group as read.
      return jsonResponse({
        data: [group({ unread: !opened })],
        pagination: { skip: 0, limit: 30, hasMore: false },
        unreadCount: 0,
      });
    });
    const user = userEvent.setup();
    render(<NotificationPage />);
    await screen.findByText(sentence("Alex Johnson and Sam Lee liked your post"));
    await waitFor(() => expect(opened).toBe(true));

    await user.click(screen.getByRole("tab", { name: "Verified" }));
    const row = (await screen.findByText(sentence("Alex Johnson and Sam Lee liked your post"))).closest("li")!;

    expect(row.querySelector(marker)).not.toBeNull();
  });

  it("does not mark read groups as new", async () => {
    installFetch([group({ unread: false })]);
    render(<NotificationPage />);
    const row = (await screen.findByText(sentence("Alex Johnson and Sam Lee liked your post"))).closest("li")!;
    await settle();

    expect(row.querySelector(marker)).toBeNull();
  });

  it("saves the offline copy as read, since opening the inbox reads it", async () => {
    installFetch([group({ unread: true })]);
    render(<NotificationPage />);
    await screen.findByText(sentence("Alex Johnson and Sam Lee liked your post"));

    expect(mockSaveFeed).toHaveBeenCalledWith(
      "notifications:all",
      "u1",
      [expect.objectContaining({ groupKey: "like:post:p1", unread: false })],
      expect.anything()
    );
  });
});

describe("Notifications page: the verified badge", () => {
  it("stays with the last word of the sentence, so it can't wrap onto a line of its own", async () => {
    installFetch([group({ unread: false })]); // Alex Johnson is verified
    render(<NotificationPage />);
    const line = (await screen.findByText(sentence("Alex Johnson and Sam Lee liked your post"))) as HTMLElement;

    const lastWord = line.querySelector("span.whitespace-nowrap");
    expect(lastWord).toHaveTextContent("post");
    expect(lastWord?.querySelector("svg")).not.toBeNull();
    // Everything before it can wrap freely.
    expect(line.firstChild?.textContent).toBe("Alex Johnson and Sam Lee liked your ");
  });

  it("leaves the sentence alone when nobody in it is verified", async () => {
    installFetch([group({ actors: [sam], actorCount: 1, unread: false })]);
    render(<NotificationPage />);
    const line = await screen.findByText("Sam Lee liked your post");

    expect(line.querySelector("svg")).toBeNull();
    expect(line.querySelector(".whitespace-nowrap")).toBeNull();
  });
});
