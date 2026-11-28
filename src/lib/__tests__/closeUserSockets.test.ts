/** @jest-environment node */
import { closeUserSockets } from "@/lib/socket";

const fetchMock = jest.fn();

beforeEach(() => {
  process.env.NEXT_PUBLIC_SOCKET_URL = "wss://socket.velo.test";
  process.env.SOCKET_SERVER_URL = "wss://socket.velo.test";
  process.env.SOCKET_BROADCAST_SECRET = "shh";
  fetchMock.mockReset().mockResolvedValue({ ok: true });
  global.fetch = fetchMock as never;
  jest.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

it("posts the user id to the socket server over https with the shared secret", async () => {
  expect(await closeUserSockets("u1")).toBe(true);
  const [url, init] = fetchMock.mock.calls[0];
  expect(url).toBe("https://socket.velo.test/api/sessions/revoked");
  expect(init.headers.Authorization).toBe("Bearer shh");
  expect(JSON.parse(init.body)).toEqual({ userId: "u1" });
});

it("reports false, and does not throw, when the socket server is down or refuses", async () => {
  fetchMock.mockRejectedValueOnce(new Error("down"));
  expect(await closeUserSockets("u1")).toBe(false);
  fetchMock.mockResolvedValueOnce({ ok: false, status: 401 });
  expect(await closeUserSockets("u1")).toBe(false);
});

it("does nothing when the shared secret is not configured", async () => {
  delete process.env.SOCKET_BROADCAST_SECRET;
  expect(await closeUserSockets("u1")).toBe(false);
  expect(fetchMock).not.toHaveBeenCalled();
});

it("can ask for one session's connections only, or everyone's but one", async () => {
  const sid = "a".repeat(64);
  await closeUserSockets("u1", { sid });
  expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ userId: "u1", sid });
  await closeUserSockets("u1", { exceptSid: sid });
  expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({ userId: "u1", exceptSid: sid });
  await closeUserSockets("u1");
  expect(JSON.parse(fetchMock.mock.calls[2][1].body)).toEqual({ userId: "u1" });
});
