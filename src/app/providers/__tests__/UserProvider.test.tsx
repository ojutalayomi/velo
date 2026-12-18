import { configureStore } from "@reduxjs/toolkit";
import { act, render, screen, waitFor } from "@testing-library/react";
import React from "react";
import { Provider } from "react-redux";

import UserProvider, { useUser } from "@/app/providers/UserProvider";
import { announceSuspended } from "@/lib/suspendedEvent";
import { toast } from "@/lib/toast";
import { writeCachedUser } from "@/lib/userCache";
import signupReducer from "@/redux/signupSlice";
import userReducer from "@/redux/userSlice";

const mockListeners = new Set<(status: unknown) => void>();
let mockStatus = { online: true, effectiveType: "4g", downlink: 10, rtt: 50, saveData: false };

jest.mock("@/lib/network", () => ({
  networkMonitor: {
    getNetworkStatus: () => mockStatus,
    subscribe: (callback: (status: unknown) => void) => {
      mockListeners.add(callback);
      callback(mockStatus);
      return () => mockListeners.delete(callback);
    },
  },
}));
jest.mock("next/navigation", () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock("@/app/providers/SocketProvider", () => ({ useSocket: () => null }));
jest.mock("@/redux/chatSlice", () => ({ fetchChats: jest.fn() }));
jest.mock("@/lib/toast", () => ({ toast: { error: jest.fn() } }));
jest.mock("@/lib/chatCache", () => ({ clearChatCache: jest.fn().mockResolvedValue(undefined) }));

const fetchMock = jest.fn();

function setNetwork(online: boolean) {
  mockStatus = { ...mockStatus, online };
  act(() => mockListeners.forEach((listener) => listener(mockStatus)));
}

function Probe() {
  const { userdata } = useUser();
  return <p data-testid="user">{userdata._id || "none"}</p>;
}

function mount() {
  const store = configureStore({ reducer: { user: userReducer, signups: signupReducer } });
  render(
    <Provider store={store}>
      <UserProvider>
        <Probe />
      </UserProvider>
    </Provider>
  );
}

const savedUser = (id: string, ageMs = 0) =>
  localStorage.setItem(
    "userData",
    JSON.stringify({ data: { _id: id, name: id }, timestamp: Date.now() - ageMs })
  );

beforeEach(() => {
  localStorage.clear();
  mockListeners.clear();
  mockStatus = { ...mockStatus, online: true };
  fetchMock.mockReset();
  globalThis.fetch = fetchMock as unknown as typeof fetch;
});

describe("UserProvider offline", () => {
  it("starts as the saved user when opened offline, even if the saved copy is old", async () => {
    mockStatus = { ...mockStatus, online: false };
    savedUser("stale-user", 24 * 60 * 60 * 1000); // a day old: far past the online expiry

    mount();

    await waitFor(() => expect(screen.getByTestId("user")).toHaveTextContent("stale-user"));
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("has no user when offline with nothing saved (e.g. after logout)", async () => {
    mockStatus = { ...mockStatus, online: false };

    mount();

    await waitFor(() => expect(fetchMock).not.toHaveBeenCalled());
    expect(screen.getByTestId("user")).toHaveTextContent("none");
  });

  it("loads the current user from the server when online", async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ _id: "server-user", name: "S" }) });

    mount();

    await waitFor(() => expect(screen.getByTestId("user")).toHaveTextContent("server-user"));
    expect(fetchMock).toHaveBeenCalledWith("/api/getuser");
  });

  it("treats a 429 from the proxy as a rate limit whatever its wording, instead of retrying into it", async () => {
    // The proxy's own answer: its own message, not the route's.
    fetchMock.mockResolvedValue({
      ok: false,
      status: 429,
      json: async () => ({ message: "Too many requests. Please slow down." }),
    });
    savedUser("old-session-user", 24 * 60 * 60 * 1000); // must not be signed back in as this one

    mount();

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("User Data Is Loading", expect.anything()));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("user")).toHaveTextContent("none");
  });

  it("swaps the saved user for the real one when the connection returns", async () => {
    mockStatus = { ...mockStatus, online: false };
    savedUser("stale-user", 24 * 60 * 60 * 1000);
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ _id: "fresh-user", name: "F" }) });

    mount();
    await waitFor(() => expect(screen.getByTestId("user")).toHaveTextContent("stale-user"));
    expect(fetchMock).not.toHaveBeenCalled();

    setNetwork(true);

    await waitFor(() => expect(screen.getByTestId("user")).toHaveTextContent("fresh-user"));
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("picks up the user when a page opened offline with nothing saved comes online", async () => {
    mockStatus = { ...mockStatus, online: false };
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ _id: "late-user", name: "L" }) });

    mount();
    await waitFor(() => expect(screen.getByTestId("user")).toHaveTextContent("none"));

    setNetwork(true);

    await waitFor(() => expect(screen.getByTestId("user")).toHaveTextContent("late-user"));
  });

  it("does not use an expired saved copy when online", async () => {
    savedUser("stale-user", 24 * 60 * 60 * 1000);
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ _id: "server-user", name: "S" }) });

    mount();

    await waitFor(() => expect(screen.getByTestId("user")).toHaveTextContent("server-user"));
  });

  it("still uses a fresh saved copy online without asking the server", async () => {
    writeCachedUser({ _id: "recent-user", name: "R" } as never);

    mount();

    await waitFor(() => expect(screen.getByTestId("user")).toHaveTextContent("recent-user"));
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("falls back to the saved user when the request fails although the browser says online", async () => {
    savedUser("stale-user", 24 * 60 * 60 * 1000);
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));

    mount();

    await waitFor(() => expect(screen.getByTestId("user")).toHaveTextContent("stale-user"));
  });

  it("stays without a user when the request fails and nothing is saved", async () => {
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));

    mount();

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(screen.getByTestId("user")).toHaveTextContent("none");
  });
});

describe("UserProvider signed out", () => {
  const signedOut = () => fetchMock.mockResolvedValue({ ok: false, status: 401, json: async () => ({ message: "login" }) });

  it("tells a signed-out visitor to log in", async () => {
    window.history.pushState({}, "", "/home");
    signedOut();
    mount();
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("User needs to log in", expect.anything()));
  });

  it("stays quiet on the account screens, where the page is the way to sign in", async () => {
    (toast.error as jest.Mock).mockClear();
    window.history.pushState({}, "", "/accounts/login?backto=%2Fhome");
    signedOut();
    mount();
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    await act(async () => void (await Promise.resolve()));
    expect(toast.error).not.toHaveBeenCalled();
    window.history.pushState({}, "", "/");
  });
});

describe("UserProvider rate limited", () => {
  const limited = () => fetchMock.mockResolvedValue({ ok: false, status: 429, json: async () => ({}) });

  it("says the data is loading, except on the account screens", async () => {
    (toast.error as jest.Mock).mockClear();
    window.history.pushState({}, "", "/home");
    limited();
    mount();
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("User Data Is Loading", expect.anything()));

    (toast.error as jest.Mock).mockClear();
    window.history.pushState({}, "", "/accounts");
    mount();
    await waitFor(() => expect(fetchMock.mock.calls.length).toBeGreaterThan(1));
    await act(async () => void (await Promise.resolve()));
    expect(toast.error).not.toHaveBeenCalled();
    window.history.pushState({}, "", "/");
  });
});

describe("UserProvider suspended account", () => {
  const suspendedResponse = { ok: false, json: async () => ({ error: "Account suspended", code: "suspended" }) };

  it("shows the suspended screen, forgets the saved user and ends the session", async () => {
    savedUser("someone", 10 * 60 * 1000); // expired for the online check, so the server is asked
    fetchMock.mockResolvedValue(suspendedResponse);

    mount();

    expect(await screen.findByText("Your account has been suspended")).toBeInTheDocument();
    expect(screen.queryByTestId("user")).toBeNull();
    expect(localStorage.getItem("userData")).toBeNull();
    expect(fetchMock).toHaveBeenCalledWith("/api/logout", { method: "POST" });
    // It is a verdict, not a glitch: no retries.
    expect(fetchMock.mock.calls.filter(([url]) => url === "/api/getuser")).toHaveLength(1);
  });

  it("switches to the suspended screen when told while the app is open", async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ _id: "live-user", name: "L" }) });
    mount();
    await waitFor(() => expect(screen.getByTestId("user")).toHaveTextContent("live-user"));

    act(() => announceSuspended());

    expect(await screen.findByText("Your account has been suspended")).toBeInTheDocument();
    expect(localStorage.getItem("userData")).toBeNull();
  });
});
