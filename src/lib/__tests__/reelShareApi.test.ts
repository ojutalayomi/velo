import { addReelToStatus, sendReelToChats } from "@/lib/reelShareApi";

const respond = (ok: boolean, body: unknown) =>
  (global.fetch = jest.fn().mockResolvedValue({ ok, json: async () => body }) as unknown as typeof fetch);

describe("sendReelToChats", () => {
  it("posts the reel and the chats, and counts what went through", async () => {
    respond(true, { data: { results: [{ chatId: "a", ok: true }, { chatId: "b", ok: false, error: "Only admins" }] } });
    const result = await sendReelToChats("p1", ["a", "b"]);
    expect(result).toEqual({ ok: true, sent: 1, failed: [{ chatId: "b", ok: false, error: "Only admins" }] });
    const [url, init] = (global.fetch as jest.Mock).mock.calls[0];
    expect(url).toBe("/api/post-share/chat");
    expect(JSON.parse(init.body)).toEqual({ postId: "p1", chatIds: ["a", "b"] });
  });

  it("hands back the server's reason when it refuses", async () => {
    respond(false, { message: "Only public posts can be shared" });
    expect(await sendReelToChats("p1", ["a"])).toEqual({ ok: false, message: "Only public posts can be shared" });
  });

  it("has a plain message when the answer can't be read, or the network is down", async () => {
    global.fetch = jest.fn().mockResolvedValue({ ok: false, json: async () => Promise.reject(new Error("bad json")) }) as unknown as typeof fetch;
    expect(await sendReelToChats("p1", ["a"])).toEqual({ ok: false, message: "Could not send the reel" });
    global.fetch = jest.fn().mockRejectedValue(new Error("offline")) as unknown as typeof fetch;
    expect(await sendReelToChats("p1", ["a"])).toEqual({ ok: false, message: "Could not send the reel" });
  });
});

describe("addReelToStatus", () => {
  it("returns the status group that was made", async () => {
    respond(true, { data: [{ user: { _id: "me" }, statuses: [] }] });
    expect(await addReelToStatus("p1")).toEqual({ ok: true, group: { user: { _id: "me" }, statuses: [] } });
    const [url, init] = (global.fetch as jest.Mock).mock.calls[0];
    expect(url).toBe("/api/statuses/share-post");
    expect(JSON.parse(init.body)).toEqual({ postId: "p1" });
  });

  it("hands back why it was refused", async () => {
    respond(false, { message: "The author has turned off sharing to status" });
    expect(await addReelToStatus("p1")).toEqual({ ok: false, message: "The author has turned off sharing to status" });
  });

  it("copes with a network failure", async () => {
    global.fetch = jest.fn().mockRejectedValue(new Error("offline")) as unknown as typeof fetch;
    expect(await addReelToStatus("p1")).toEqual({ ok: false, message: "Could not add the reel to your status" });
  });
});
