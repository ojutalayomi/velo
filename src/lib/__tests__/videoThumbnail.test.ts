import { uploadPostMedia } from "@/lib/postMediaUpload";
import { frameTime, thumbnailSize, uploadVideoThumbnail, videoThumbnail } from "@/lib/videoThumbnail";

jest.mock("@/lib/postMediaUpload", () => ({ uploadPostMedia: jest.fn() }));

const upload = uploadPostMedia as jest.Mock;
const clip = () => new File(["x"], "clip.mp4", { type: "video/mp4" });

/** What the pretend browser does with the video it is given. */
let behaviour: "plays" | "errors" | "hangs" | "sound only";
let created: HTMLVideoElement[];
const realCreate = document.createElement.bind(document);

beforeEach(() => {
  behaviour = "plays";
  created = [];
  upload.mockReset().mockResolvedValue(["https://post-s.s3.amazonaws.com/t.jpg"]);
  URL.createObjectURL = jest.fn(() => "blob:clip");
  URL.revokeObjectURL = jest.fn();
  jest.spyOn(document, "createElement").mockImplementation(((tag: string) => {
    const el = realCreate(tag);
    if (tag === "video") {
      const video = el as HTMLVideoElement;
      created.push(video);
      Object.defineProperties(video, {
        videoWidth: { get: () => (behaviour === "sound only" ? 0 : 1920) },
        videoHeight: { get: () => (behaviour === "sound only" ? 0 : 1080) },
        duration: { get: () => 10 },
        currentTime: { set: () => void Promise.resolve().then(() => video.onseeked?.(new Event("seeked"))) },
      });
      video.load = () => {
        if (!video.getAttribute("src") || behaviour === "hangs") return;
        void Promise.resolve().then(() =>
          behaviour === "errors" ? video.dispatchEvent(new Event("error")) : video.dispatchEvent(new Event("loadeddata"))
        );
      };
    }
    if (tag === "canvas") {
      const canvas = el as HTMLCanvasElement;
      canvas.getContext = (() => ({ drawImage: jest.fn() })) as never;
      canvas.toBlob = (cb, type) => cb(new Blob([`${canvas.width}x${canvas.height}`], { type }));
    }
    return el;
  }) as never);
});

afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
});

describe("thumbnailSize", () => {
  it("fits the longest side and keeps the shape", () => {
    expect(thumbnailSize(1920, 1080)).toEqual({ width: 640, height: 360 });
    expect(thumbnailSize(1080, 1920)).toEqual({ width: 360, height: 640 });
  });
  it("never enlarges", () => expect(thumbnailSize(320, 200)).toEqual({ width: 320, height: 200 }));
});

describe("frameTime", () => {
  it("looks a little way in, but stays inside a short clip", () => {
    expect(frameTime(30)).toBe(1);
    expect(frameTime(0.6)).toBe(0.3);
    expect(frameTime(Infinity)).toBe(1);
    expect(frameTime(NaN)).toBe(0);
  });
});

describe("videoThumbnail", () => {
  it("makes a small JPEG and lets the video go", async () => {
    const thumbnail = await videoThumbnail(clip());
    expect(thumbnail).toMatchObject({ name: "thumbnail.jpg", type: "image/jpeg" });
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:clip");
    expect(created[0].hasAttribute("src")).toBe(false);
  });

  it("does the work once per file", async () => {
    const file = clip();
    await Promise.all([videoThumbnail(file), videoThumbnail(file)]);
    expect(created).toHaveLength(1);
  });

  it("ignores photos, audio and nothing at all", async () => {
    expect(await videoThumbnail(new File(["x"], "a.jpg", { type: "image/jpeg" }))).toBeNull();
    expect(await videoThumbnail(new File(["x"], "a.mp3", { type: "audio/mpeg" }))).toBeNull();
    expect(await videoThumbnail(undefined)).toBeNull();
    expect(created).toHaveLength(0);
  });

  it.each(["errors", "sound only"] as const)("gives none when the video %s", async (how) => {
    behaviour = how;
    expect(await videoThumbnail(clip())).toBeNull();
  });

  it("gives up on a video that never loads", async () => {
    jest.useFakeTimers();
    behaviour = "hangs";
    const result = videoThumbnail(clip());
    await jest.advanceTimersByTimeAsync(8_000);
    expect(await result).toBeNull();
    expect(URL.revokeObjectURL).toHaveBeenCalled();
  });
});

describe("uploadVideoThumbnail", () => {
  it("uploads the picture and gives its link", async () => {
    expect(await uploadVideoThumbnail(clip())).toBe("https://post-s.s3.amazonaws.com/t.jpg");
    expect(upload.mock.calls[0][0][0].type).toBe("image/jpeg");
  });

  it("uploads nothing when there is no picture", async () => {
    behaviour = "errors";
    expect(await uploadVideoThumbnail(clip())).toBeUndefined();
    expect(upload).not.toHaveBeenCalled();
  });

  it("swallows a failed upload", async () => {
    upload.mockRejectedValue(new Error("no"));
    expect(await uploadVideoThumbnail(clip())).toBeUndefined();
  });

  it("doesn't hold the post up for an upload that hangs", async () => {
    jest.useFakeTimers();
    upload.mockReturnValue(new Promise(() => {}));
    const result = uploadVideoThumbnail(clip());
    await jest.advanceTimersByTimeAsync(15_000);
    expect(await result).toBeUndefined();
  });
});
