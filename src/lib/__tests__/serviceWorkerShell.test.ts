/**
 * @jest-environment node
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import vm from "node:vm";

/* Runs the real serviceworker/index.js in a sandbox with a fake `caches`, `fetch` and events. */

type Listener = (event: unknown) => void;
const keyOf = (k: unknown) => (typeof k === "string" ? k : (k as { url: string }).url);

function makeCaches(fetchMock: jest.Mock) {
  const stores = new Map<string, Map<string, Response>>();
  const open = async (name: string) => {
    const entries = stores.get(name) ?? new Map<string, Response>();
    stores.set(name, entries);
    return {
      match: async (k: unknown) => entries.get(keyOf(k))?.clone(),
      put: async (k: unknown, r: Response) => {
        if (r.status === 206) throw new TypeError("partial");
        entries.set(keyOf(k), r);
      },
      delete: async (k: unknown) => entries.delete(keyOf(k)),
      keys: async () => [...entries.keys()].map((url) => ({ url })),
      add: async (url: string) => entries.set(url, await fetchMock(url)),
    };
  };
  return {
    stores,
    api: {
      open,
      keys: async () => [...stores.keys()],
      delete: async (name: string) => stores.delete(name),
    },
    names: (name: string) => [...(stores.get(name)?.keys() ?? [])],
  };
}

function loadWorker(href = "https://app.test/sw.js?shell=1") {
  const listeners: Record<string, Listener[]> = {};
  const fetchMock = jest.fn();
  const store = makeCaches(fetchMock);
  const self = {
    location: new URL(href),
    addEventListener: (type: string, fn: Listener) => (listeners[type] ??= []).push(fn),
    skipWaiting: jest.fn(async () => {}),
    clients: { claim: jest.fn(async () => {}), matchAll: jest.fn(async () => []) },
    registration: { showNotification: jest.fn(), getNotifications: jest.fn(async () => []) },
  };
  const context = vm.createContext({
    self,
    caches: store.api,
    fetch: fetchMock,
    Response,
    Request,
    Headers,
    URL,
    URLSearchParams,
    setTimeout,
    clearTimeout,
    console,
    TextEncoder,
    MessageChannel,
  });
  vm.runInContext(readFileSync(join(process.cwd(), "serviceworker/index.js"), "utf8"), context);
  return { listeners, fetchMock, store, self };
}
type Worker = ReturnType<typeof loadWorker>;

type FakeRequest = {
  url: string;
  method: string;
  mode: string;
  destination: string;
  headers: Headers;
};
const req = (
  path: string,
  init: Omit<Partial<FakeRequest>, "headers"> & { headers?: Record<string, string> } = {}
): FakeRequest => ({
  url: path.startsWith("http") ? path : `https://app.test${path}`,
  method: "GET",
  mode: "cors",
  destination: "",
  ...init,
  headers: new Headers(init.headers),
});
const navigate = (path: string) => req(path, { mode: "navigate", destination: "document" });

async function dispatchFetch(worker: Worker, request: FakeRequest) {
  let responded: Promise<Response> | undefined;
  const waits: Promise<unknown>[] = [];
  const event = {
    request,
    respondWith: (p: Promise<Response>) => (responded = Promise.resolve(p)),
    waitUntil: (p: Promise<unknown>) => waits.push(Promise.resolve(p)),
  };
  (worker.listeners.fetch ?? []).forEach((l) => l(event));
  return {
    handled: !!responded,
    response: responded ? await responded : undefined,
    settle: () => Promise.all(waits),
  };
}

async function dispatchLifecycle(worker: Worker, type: "install" | "activate") {
  const waits: Promise<unknown>[] = [];
  (worker.listeners[type] ?? []).forEach((l) => l({ waitUntil: (p: Promise<unknown>) => waits.push(Promise.resolve(p)) }));
  await Promise.all(waits);
}

const html = (body = "<html>page</html>", init: ResponseInit = {}) =>
  new Response(body, { status: 200, headers: { "content-type": "text/html; charset=utf-8" }, ...init });
const image = () => new Response("png", { status: 200, headers: { "content-type": "image/png" } });
const withFlag = (response: Response, flags: Record<string, unknown>) => {
  for (const [key, value] of Object.entries(flags)) Object.defineProperty(response, key, { value });
  return response;
};

afterEach(() => {
  jest.useRealTimers();
});

describe("worker basics", () => {
  it("keeps the push handlers", () => {
    const { listeners } = loadWorker();
    expect(Object.keys(listeners)).toEqual(
      expect.arrayContaining(["push", "notificationclick", "pushsubscriptionchange", "install", "activate", "fetch"])
    );
  });

  it("does nothing on fetch without the ?shell=1 flag (e.g. next dev)", async () => {
    const worker = loadWorker("https://app.test/sw.js");
    for (const r of [navigate("/chats"), req("/_next/static/a.js"), req("/a.png", { destination: "image" })]) {
      expect((await dispatchFetch(worker, r)).handled).toBe(false);
    }
  });

  it("does not precache the offline page without the flag", async () => {
    const worker = loadWorker("https://app.test/sw.js");
    await dispatchLifecycle(worker, "install");
    expect(worker.fetchMock).not.toHaveBeenCalled();
  });
});

describe("requests it must leave alone", () => {
  it.each([
    ["a POST", req("/chats", { method: "POST", mode: "navigate" })],
    ["another origin", req("https://files-for-chat.s3.amazonaws.com/a.png", { destination: "image" })],
    ["an API call", req("/api/chats")],
    ["a Range request", req("/_next/static/a.js", { headers: { range: "bytes=0-10" } })],
    ["an RSC prefetch", req("/chats?_rsc=abc", { headers: { RSC: "1", "Next-Router-Prefetch": "1" } })],
    ["an RSC fetch of a never-cached path", req("/accounts/login?_rsc=abc", { headers: { RSC: "1" } })],
    ["the worker script", req("/sw.js")],
  ])("passes through %s", async (_label, request) => {
    const worker = loadWorker();
    expect((await dispatchFetch(worker, request)).handled).toBe(false);
  });

  it.each(["/accounts/login", "/accounts/logout", "/auth/error", "/admin/users", "/api/chats"])(
    "never takes over a navigation to %s",
    async (path) => {
      const worker = loadWorker();
      expect((await dispatchFetch(worker, navigate(path))).handled).toBe(false);
    }
  );
});

const flight = (body = "flight-data") =>
  new Response(body, { status: 200, headers: { "content-type": "text/x-component" } });

describe("page data (RSC) fetches", () => {
  const rsc = (path = "/chats/1?_rsc=abc") => req(path, { headers: { RSC: "1" } });

  it("uses the network first and keeps a copy", async () => {
    const worker = loadWorker();
    worker.fetchMock.mockResolvedValue(flight("live"));

    const result = await dispatchFetch(worker, rsc());
    await result.settle();

    expect(await result.response!.text()).toBe("live");
    // Kept under the page it was opened from and under the path alone, because the ?_rsc hash changes.
    expect(worker.store.names("velo-pages-v1").sort()).toEqual([
      "https://app.test/chats/1?__rsc_from=*",
      "https://app.test/chats/1?__rsc_from=-",
    ]);
  });

  it("offline, answers a request with a different hash from the copy of the same page", async () => {
    const worker = loadWorker();
    worker.fetchMock.mockResolvedValueOnce(flight("saved"));
    await (await dispatchFetch(worker, rsc("/chats/1?_rsc=abc"))).settle();

    worker.fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
    const offline = await dispatchFetch(worker, rsc("/chats/1?_rsc=other"));

    expect(await offline.response!.text()).toBe("saved");
  });

  it("answers from the saved copy when the network is down, so Next never reloads the page", async () => {
    const worker = loadWorker();
    worker.fetchMock.mockResolvedValueOnce(flight("saved"));
    await (await dispatchFetch(worker, rsc())).settle();

    worker.fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
    const offline = await dispatchFetch(worker, rsc());

    expect(await offline.response!.text()).toBe("saved");
  });

  it("still fails when nothing was saved", async () => {
    const worker = loadWorker();
    worker.fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));

    await expect(dispatchFetch(worker, rsc())).rejects.toThrow("Failed to fetch");
  });

  it("does not keep error or non-flight responses", async () => {
    const worker = loadWorker();
    worker.fetchMock.mockResolvedValueOnce(new Response("nope", { status: 500, headers: { "content-type": "text/x-component" } }));
    await (await dispatchFetch(worker, rsc())).settle();
    worker.fetchMock.mockResolvedValueOnce(html("<html>login</html>"));
    await (await dispatchFetch(worker, rsc("/chats/2?_rsc=abc"))).settle();

    expect(worker.store.names("velo-pages-v1")).toEqual([]);
  });
});

describe("saving pages ahead of time", () => {
  async function send(worker: Worker, data: unknown) {
    const waits: Promise<unknown>[] = [];
    (worker.listeners.message ?? []).forEach((l) => l({ data, waitUntil: (p: Promise<unknown>) => waits.push(Promise.resolve(p)) }));
    await Promise.all(waits);
  }
  const dated = (body: string, date: Date) =>
    new Response(body, { status: 200, headers: { "content-type": "text/html", date: date.toUTCString() } });

  it("downloads and keeps the requested chat pages", async () => {
    const worker = loadWorker();
    worker.fetchMock.mockImplementation(async () => html("<html>chat</html>"));

    await send(worker, { type: "save-pages", urls: ["/chats/a", "/chats/a/settings", "/chats/group/g", "/chats/me"] });

    expect(worker.store.names("velo-pages-v1").sort()).toEqual([
      "https://app.test/chats/a",
      "https://app.test/chats/a/settings",
      "https://app.test/chats/group/g",
      "https://app.test/chats/me",
    ]);
  });

  it("also keeps the notifications page", async () => {
    const worker = loadWorker();
    worker.fetchMock.mockImplementation(async () => html("<html>notifications</html>"));
    await send(worker, { type: "save-pages", urls: ["/notifications", "/ayo", "/api/x", "/admin/y"] });
    expect(worker.store.names("velo-pages-v1").sort()).toEqual(["https://app.test/ayo", "https://app.test/notifications"]);
  });

  it("serves a saved page offline, even though it was never opened", async () => {
    const worker = loadWorker();
    worker.fetchMock.mockResolvedValueOnce(html("<html>saved ahead</html>"));
    await send(worker, { type: "save-pages", urls: ["/chats/a"] });

    worker.fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
    const offline = await dispatchFetch(worker, navigate("/chats/a"));

    expect(await offline.response!.text()).toBe("<html>saved ahead</html>");
  });

  it("only accepts chat page paths", async () => {
    const worker = loadWorker();
    worker.fetchMock.mockImplementation(async () => html());

    await send(worker, {
      type: "save-pages",
      urls: ["/api/chats", "/accounts/login", "https://evil.test/chats/a", "/chats/a/../../x", "/admin", 5],
    });

    expect(worker.fetchMock).not.toHaveBeenCalled();
  });

  it("skips pages saved recently and refreshes old ones", async () => {
    const worker = loadWorker();
    worker.fetchMock.mockResolvedValueOnce(dated("<html>one</html>", new Date()));
    await send(worker, { type: "save-pages", urls: ["/chats/a"] });
    worker.fetchMock.mockClear();

    await send(worker, { type: "save-pages", urls: ["/chats/a"] });
    expect(worker.fetchMock).not.toHaveBeenCalled();

    const old = loadWorker();
    old.fetchMock.mockResolvedValueOnce(dated("<html>old</html>", new Date(Date.now() - 24 * 3600 * 1000)));
    await send(old, { type: "save-pages", urls: ["/chats/a"] });
    old.fetchMock.mockClear();
    old.fetchMock.mockResolvedValueOnce(html("<html>new</html>"));
    await send(old, { type: "save-pages", urls: ["/chats/a"] });
    // The page itself, then its data for client-side navigation.
    expect(old.fetchMock).toHaveBeenCalledTimes(2);
  });

  it("also keeps each page's data, so opening it offline needs no reload", async () => {
    const worker = loadWorker();
    worker.fetchMock.mockResolvedValueOnce(html("<html>page</html>")).mockResolvedValueOnce(flight("data"));
    await send(worker, { type: "save-pages", urls: ["/bookmarks"] });

    expect(worker.fetchMock.mock.calls[1][0]).toBe("https://app.test/bookmarks?_rsc");
    expect(worker.store.names("velo-pages-v1")).toContain("https://app.test/bookmarks?__rsc_from=*");
  });

  it("does not keep a redirect (e.g. to login) or an error page", async () => {
    const worker = loadWorker();
    worker.fetchMock
      .mockResolvedValueOnce(withFlag(html("<html>login</html>"), { redirected: true }))
      .mockResolvedValueOnce(new Response("nope", { status: 500, headers: { "content-type": "text/html" } }));

    await send(worker, { type: "save-pages", urls: ["/chats/a", "/chats/b"] });

    expect(worker.store.names("velo-pages-v1")).toEqual([]);
  });

  it("stops quietly when the network is down", async () => {
    const worker = loadWorker();
    worker.fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));

    await send(worker, { type: "save-pages", urls: ["/chats/a", "/chats/b"] });

    expect(worker.fetchMock).toHaveBeenCalledTimes(1);
  });

  it("does nothing without the ?shell=1 flag", async () => {
    const worker = loadWorker("https://app.test/sw.js");
    await send(worker, { type: "save-pages", urls: ["/chats/a"] });
    expect(worker.fetchMock).not.toHaveBeenCalled();
  });
});

describe("page navigations", () => {
  it("shows the live page and keeps a copy", async () => {
    const worker = loadWorker();
    worker.fetchMock.mockResolvedValue(html("<html>live</html>"));

    const result = await dispatchFetch(worker, navigate("/chats"));
    await result.settle();

    expect(await result.response!.text()).toBe("<html>live</html>");
    expect(worker.store.names("velo-pages-v1")).toEqual(["https://app.test/chats"]);
  });

  it("falls back to the saved copy when the network is down", async () => {
    const worker = loadWorker();
    worker.fetchMock.mockResolvedValueOnce(html("<html>saved</html>"));
    await (await dispatchFetch(worker, navigate("/chats"))).settle();

    worker.fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
    const offline = await dispatchFetch(worker, navigate("/chats"));

    expect(await offline.response!.text()).toBe("<html>saved</html>");
  });

  it("shows the offline page for a page that was never saved", async () => {
    const worker = loadWorker();
    worker.fetchMock.mockResolvedValueOnce(html("<html>OFFLINE PAGE</html>"));
    await dispatchLifecycle(worker, "install");
    expect(worker.fetchMock).toHaveBeenCalledWith("/offline", { cache: "reload" });

    worker.fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
    const result = await dispatchFetch(worker, navigate("/chats/never-visited"));

    expect(await result.response!.text()).toBe("<html>OFFLINE PAGE</html>");
  });

  it("still answers (503) if even the offline page was never saved", async () => {
    const worker = loadWorker();
    worker.fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));

    const result = await dispatchFetch(worker, navigate("/chats"));

    expect(result.response!.status).toBe(503);
  });

  it.each([
    ["a redirect to login", () => withFlag(html("", { status: 200 }), { redirected: true })],
    ["an opaque redirect", () => withFlag(html("", { status: 200 }), { type: "opaqueredirect" })],
    ["a 404", () => html("nope", { status: 404 })],
    ["a 500", () => html("boom", { status: 500 })],
    ["non-HTML", () => new Response("{}", { status: 200, headers: { "content-type": "application/json" } })],
  ])("does not save %s, and still shows it", async (_label, make) => {
    const worker = loadWorker();
    const response = make();
    worker.fetchMock.mockResolvedValue(response);

    const result = await dispatchFetch(worker, navigate("/chats"));
    await result.settle();

    expect(result.response).toBe(response);
    expect(worker.store.names("velo-pages-v1")).toEqual([]);
  });

  it("serves the saved page when the network is slower than the timeout", async () => {
    jest.useFakeTimers();
    const worker = loadWorker();
    worker.fetchMock.mockResolvedValueOnce(html("<html>saved</html>"));
    await (await dispatchFetch(worker, navigate("/chats"))).settle();

    let finish!: (r: Response) => void;
    worker.fetchMock.mockReturnValue(new Promise<Response>((resolve) => (finish = resolve)));
    const pending = dispatchFetch(worker, navigate("/chats"));
    await jest.advanceTimersByTimeAsync(4000);
    const result = await pending;

    expect(await result.response!.text()).toBe("<html>saved</html>");

    // The slow request keeps going and refreshes the copy for next time.
    finish(html("<html>fresh</html>"));
    await result.settle();
    worker.fetchMock.mockRejectedValue(new TypeError("offline"));
    const later = await dispatchFetch(worker, navigate("/chats"));
    expect(await later.response!.text()).toBe("<html>fresh</html>");
  });

  it("keeps waiting for a slow network when nothing is saved", async () => {
    jest.useFakeTimers();
    const worker = loadWorker();
    let finish!: (r: Response) => void;
    worker.fetchMock.mockReturnValue(new Promise<Response>((resolve) => (finish = resolve)));

    const pending = dispatchFetch(worker, navigate("/chats"));
    await jest.advanceTimersByTimeAsync(4000);
    finish(html("<html>slow but live</html>"));
    const result = await pending;

    expect(await result.response!.text()).toBe("<html>slow but live</html>");
  });

  it("saves each URL separately, query string included", async () => {
    const worker = loadWorker();
    worker.fetchMock.mockImplementation(async () => html());

    await (await dispatchFetch(worker, navigate("/chats/a"))).settle();
    await (await dispatchFetch(worker, navigate("/chats/b?x=1"))).settle();

    expect(worker.store.names("velo-pages-v1")).toEqual([
      "https://app.test/chats/a",
      "https://app.test/chats/b?x=1",
    ]);
  });

  it("keeps only the 200 most recent pages", async () => {
    const worker = loadWorker();
    worker.fetchMock.mockImplementation(async () => html());

    for (let i = 0; i < 205; i += 1) await (await dispatchFetch(worker, navigate(`/chats/${i}`))).settle();

    const kept = worker.store.names("velo-pages-v1");
    expect(kept).toHaveLength(200);
    expect(kept).not.toContain("https://app.test/chats/0");
    expect(kept).toContain("https://app.test/chats/204");
  });

  it("is not broken by a cache write failing", async () => {
    const worker = loadWorker();
    const cache = await worker.store.api.open("velo-pages-v1");
    worker.store.api.open = async () => ({ ...cache, put: async () => { throw new Error("quota"); } });
    worker.fetchMock.mockResolvedValue(html("<html>live</html>"));

    const result = await dispatchFetch(worker, navigate("/chats"));

    expect(await result.response!.text()).toBe("<html>live</html>");
  });
});

describe("build assets", () => {
  it("serves /_next/static files from the saved copy after the first fetch", async () => {
    const worker = loadWorker();
    worker.fetchMock.mockResolvedValue(new Response("code", { status: 200 }));

    await dispatchFetch(worker, req("/_next/static/chunks/a.js"));
    worker.fetchMock.mockClear();
    const again = await dispatchFetch(worker, req("/_next/static/chunks/a.js"));

    expect(await again.response!.text()).toBe("code");
    expect(worker.fetchMock).not.toHaveBeenCalled();
  });

  it("does not save a failed asset request", async () => {
    const worker = loadWorker();
    worker.fetchMock.mockResolvedValue(new Response("nope", { status: 404 }));

    await dispatchFetch(worker, req("/_next/static/chunks/missing.js"));

    expect(worker.store.names("velo-static-v1")).toEqual([]);
  });
});

describe("images", () => {
  it("fetches an image the first time and saves it", async () => {
    const worker = loadWorker();
    worker.fetchMock.mockResolvedValue(image());

    const result = await dispatchFetch(worker, req("/avatar.png", { destination: "image" }));
    await result.settle();

    expect(result.response!.status).toBe(200);
    expect(worker.store.names("velo-assets-v1")).toEqual(["https://app.test/avatar.png"]);
  });

  it("shows the saved image immediately and refreshes it in the background", async () => {
    const worker = loadWorker();
    worker.fetchMock.mockResolvedValueOnce(new Response("old", { status: 200 }));
    await (await dispatchFetch(worker, req("/avatar.png", { destination: "image" }))).settle();

    worker.fetchMock.mockResolvedValueOnce(new Response("new", { status: 200 }));
    const result = await dispatchFetch(worker, req("/avatar.png", { destination: "image" }));
    expect(await result.response!.text()).toBe("old");
    await result.settle();

    worker.fetchMock.mockRejectedValue(new TypeError("offline"));
    const offline = await dispatchFetch(worker, req("/avatar.png", { destination: "image" }));
    expect(await offline.response!.text()).toBe("new");
  });

  it("shows a network error for an unsaved image when offline", async () => {
    const worker = loadWorker();
    worker.fetchMock.mockRejectedValue(new TypeError("offline"));

    const result = await dispatchFetch(worker, req("/avatar.png", { destination: "image" }));

    expect(result.response!.type).toBe("error");
  });

  it("does not cache scripts or other requests", async () => {
    const worker = loadWorker();
    expect((await dispatchFetch(worker, req("/data.json", { destination: "empty" }))).handled).toBe(false);
  });
});

describe("activate", () => {
  it("removes old shell caches but leaves every other cache alone", async () => {
    const worker = loadWorker();
    for (const name of ["velo-static-v0", "velo-pages-v0", "velo-assets-v0", "velo-static-v1", "velo-chat-media-v1", "other-app"]) {
      await worker.store.api.open(name);
    }

    await dispatchLifecycle(worker, "activate");

    expect([...worker.store.stores.keys()].sort()).toEqual([
      "other-app",
      "velo-chat-media-v1",
      "velo-static-v1",
    ]);
  });
});

describe("notifications while a call is running", () => {
  const ask = { title: "Someone wants to join your call", body: "Zee", url: "/chats/calls", tag: "call-ask:c1" };
  /** A window that says whether it has the call, like useCallWindow does. */
  const client = (url: string, inCall: boolean, visibilityState = "visible") => ({
    url: `https://app.test${url}`,
    visibilityState,
    focus: jest.fn(async () => {}),
    navigate: jest.fn(async () => {}),
    postMessage: jest.fn((data: { type: string }, ports?: MessagePort[]) => {
      if (data.type === "in-call?" && inCall) ports?.[0].postMessage(true);
      ports?.[0].close();
    }),
  });
  type Client = ReturnType<typeof client>;
  const run = async (type: string, clients: Client[], event: object) => {
    const worker = loadWorker();
    worker.self.clients.matchAll.mockResolvedValue(clients as never);
    const waits: Promise<unknown>[] = [];
    worker.listeners[type].forEach((l) => l({ ...event, waitUntil: (p: Promise<unknown>) => waits.push(p) }));
    await Promise.all(waits);
    return worker.self.registration.showNotification;
  };
  const push = (clients: Client[], payload: object) => run("push", clients, { data: { json: () => payload } });
  const tap = (clients: Client[], { url, tag }: { url: string; tag: string }) =>
    run("notificationclick", clients, { notification: { close: jest.fn(), tag, data: { url } } });

  it("shows a join request only when the call is not on screen", async () => {
    expect(await push([client("/home", true)], ask)).not.toHaveBeenCalled();
    expect(await push([client("/home", true, "hidden")], ask)).toHaveBeenCalled();
    expect(await push([client("/home", false)], ask)).toHaveBeenCalled(); // open, but the call is on another device
  });

  it("brings the call to the front for a join request, without moving it", async () => {
    const [other, call] = [client("/chats/calls", false), client("/home", true)];
    await tap([other, call], ask);
    expect(call.focus).toHaveBeenCalled();
    expect(other.focus).not.toHaveBeenCalled();
    expect(call.navigate).not.toHaveBeenCalled();
    expect(call.postMessage).toHaveBeenCalledTimes(1); // only the question
  });

  it("lets the call's window open any other notification by itself instead of reloading", async () => {
    const call = client("/home", true);
    await tap([call], { url: "/chats/c1", tag: "chat:c1" });
    expect(call.navigate).not.toHaveBeenCalled();
    expect(call.postMessage).toHaveBeenLastCalledWith({ type: "open-url", url: "/chats/c1" });
  });

  it("still loads the page when there is no call", async () => {
    const page = client("/home", false);
    await tap([page], { url: "/chats/c1", tag: "chat:c1" });
    expect(page.navigate).toHaveBeenCalledWith("https://app.test/chats/c1");
  });
});

describe("notifications of an organization", () => {
  const link = "/accounts/switch?to=o&next=%2Fchats%2Fc1";
  const win = (url: string, more = {}) => ({ url, visibilityState: "visible", focus: jest.fn(), navigate: jest.fn(), postMessage: jest.fn(), ...more });
  const run = async (type: string, event: object, client: ReturnType<typeof win>) => {
    const worker = loadWorker();
    worker.self.clients.matchAll.mockResolvedValue([client] as never);
    const waits: Promise<unknown>[] = [];
    worker.listeners[type].forEach((l) => l({ ...event, waitUntil: (p: Promise<unknown>) => waits.push(p) }));
    await Promise.all(waits);
    return worker;
  };
  const tap = { notification: { close: jest.fn(), data: { url: link } } };
  const push = (orgPath: string) => ({ data: { json: () => ({ title: "t", url: link, data: { orgPath } }) } });

  it("leaves a note for the switch page when tapped", async () => {
    const client = win("https://app.test/home");
    const { store } = await run("notificationclick", tap, client);
    expect(client.navigate).toHaveBeenCalledWith(`https://app.test${link}`);
    expect(store.names("velo-switch-notes")).toEqual([`https://app.test${link}`]);
  });

  it("never changes the account in the window of a call", async () => {
    const client = win("https://app.test/home", {
      postMessage: jest.fn((message: { type: string }, ports?: MessagePort[]) => {
        if (message.type === "in-call?") ports?.[0].postMessage(true);
      }),
    });
    await run("notificationclick", tap, client);
    expect(client.focus).toHaveBeenCalled();
    expect(client.navigate).not.toHaveBeenCalled();
    expect(client.postMessage).toHaveBeenCalledTimes(1);
  });

  it("shows no banner over the very chat, but does over a page both accounts have", async () => {
    const chat = await run("push", push("/chats/c1"), win("https://app.test/chats/c1"));
    expect(chat.self.registration.showNotification).not.toHaveBeenCalled();
    const list = await run("push", push("/notifications"), win("https://app.test/notifications"));
    expect(list.self.registration.showNotification).toHaveBeenCalled();
  });
});
