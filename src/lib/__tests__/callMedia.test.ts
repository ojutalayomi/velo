import { acquireLocalMedia, describeMediaError } from "@/lib/call/callPeer";

const err = (name: string, message = "") => Object.assign(new Error(message), { name });

describe("describeMediaError", () => {
  it("separates a system-level block from a site-level one", () => {
    const system = describeMediaError(err("NotAllowedError", "Permission denied by system"), "camera");
    expect(system.permission).toBe(true);
    expect(system.message).toMatch(/system privacy settings/);
    expect(describeMediaError(err("NotAllowedError", "Permission denied"), "camera").message).toMatch(/site settings/);
  });

  it("names the device and explains a busy or missing one", () => {
    expect(describeMediaError(err("NotReadableError"), "camera")).toEqual({
      permission: false,
      message: "The camera is in use by another app or tab. Close it and try again.",
    });
    expect(describeMediaError(err("NotFoundError"), "microphone").message).toBe("No microphone was found on this device.");
  });
});

describe("acquireLocalMedia", () => {
  const media = (get: (c: MediaStreamConstraints) => Promise<unknown>) =>
    Object.defineProperty(navigator, "mediaDevices", { value: { getUserMedia: jest.fn(get) }, configurable: true });
  beforeEach(() => void jest.spyOn(console, "warn").mockImplementation(() => {}));
  afterEach(() => jest.restoreAllMocks());

  it("joins a video call with the microphone alone when there is no camera", async () => {
    media(async (c) => (c.video ? Promise.reject(err("NotFoundError")) : "mic"));
    const why = jest.fn();
    await expect(acquireLocalMedia("video", why)).resolves.toBe("mic");
    expect(why).toHaveBeenCalledWith("No camera was found on this device.");
  });

  it("still refuses without a microphone, and blames that", async () => {
    media(async (c) => Promise.reject(err(c.video ? "NotFoundError" : "NotAllowedError")));
    const why = jest.fn();
    await expect(acquireLocalMedia("video", why)).rejects.toThrow(/microphone/);
    expect(why).not.toHaveBeenCalled();
  });
});
