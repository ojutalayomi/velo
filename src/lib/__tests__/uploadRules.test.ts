import { BUCKETNAME } from "@/lib/types/s3";
import {
  MAX_ANONYMOUS_UPLOAD_BYTES,
  MAX_UPLOAD_BYTES,
  normalizeContentType,
  planUpload,
  safeFileStem,
} from "@/lib/uploadRules";

const opts = { authenticated: true, datePrefix: "2026/11/28", random: "ab12cd34" };
const anon = { ...opts, authenticated: false };
const body = (over: Record<string, unknown> = {}) => ({
  filename: "photo.png",
  contentType: "image/png",
  bucketName: BUCKETNAME.ARTICLE,
  ...over,
});

describe("planUpload", () => {
  it("builds a key the app's extension checks recognise", () => {
    const plan = planUpload(body(), opts);
    expect(plan).toMatchObject({ ok: true, bucket: "post-s", contentType: "image/png", maxBytes: MAX_UPLOAD_BYTES });
    expect(plan.ok && plan.key).toBe("2026/11/28/photo-ab12cd34.png");
  });

  it("puts the signed-in uploader's id in the key, and never an invented one", () => {
    const id = "64b7f0c2a1b2c3d4e5f60718";
    const plan = planUpload(body(), { ...opts, userId: id });
    expect(plan.ok && plan.key).toBe(`2026/11/28/${id}/photo-ab12cd34.png`);
    // not an object id (or no session): no owner segment, so nothing can later claim the file
    for (const userId of ["user1", "../../x", "", undefined]) {
      const other = planUpload(body(), { ...opts, userId });
      expect(other.ok && other.key).toBe("2026/11/28/photo-ab12cd34.png");
    }
    const anonymous = planUpload(body({ bucketName: BUCKETNAME.PROFILE }), { ...anon, userId: id });
    expect(anonymous.ok && anonymous.key).toBe("2026/11/28/photo-ab12cd34.png");
  });

  it("rejects a bucket that is not one of ours", () => {
    for (const bucketName of ["someone-elses-bucket", "", undefined, 5, ["post-s"], "POST-S"]) {
      expect(planUpload(body({ bucketName }), opts)).toMatchObject({ ok: false, status: 400 });
    }
  });

  it("rejects types that can run script or are not media", () => {
    for (const contentType of ["text/html", "image/svg+xml", "application/pdf", "application/javascript", "", undefined, 7]) {
      expect(planUpload(body({ contentType }), opts)).toMatchObject({ ok: false, status: 415 });
    }
  });

  it("only allows images in the profile and banner buckets", () => {
    for (const bucketName of [BUCKETNAME.PROFILE, BUCKETNAME.BANNER]) {
      expect(planUpload(body({ bucketName, contentType: "video/mp4", filename: "a.mp4" }), opts)).toMatchObject({ ok: false, status: 415 });
      expect(planUpload(body({ bucketName }), opts)).toMatchObject({ ok: true });
    }
  });

  it("allows video and audio for posts", () => {
    expect(planUpload(body({ contentType: "video/mp4", filename: "clip.mp4" }), opts)).toMatchObject({ ok: true });
    const audio = planUpload(body({ contentType: "audio/mpeg", filename: "song.mp3" }), opts);
    expect(audio.ok && audio.key.endsWith(".mp3")).toBe(true);
  });

  it("accepts a content type with parameters and normalises it", () => {
    const plan = planUpload(body({ contentType: "Audio/WebM;codecs=opus", filename: "voice.webm" }), opts);
    expect(plan).toMatchObject({ ok: true, contentType: "audio/webm" });
    expect(normalizeContentType(" IMAGE/PNG ")).toBe("image/png");
  });

  it("never lets the filename shape the key", () => {
    for (const filename of ["../../admin/evil.html", "..\\..\\x.png", "a/b/c.png", "x\u0000.png", "<script>.png", "  .png"]) {
      const plan = planUpload(body({ filename }), opts);
      expect(plan.ok).toBe(true);
      if (plan.ok) {
        expect(plan.key).toMatch(/^2026\/11\/28\/[A-Za-z0-9_-]+-ab12cd34\.png$/);
        expect(plan.key).not.toContain("..");
      }
    }
  });

  it("takes the extension from the approved type, not from the file name", () => {
    const plan = planUpload(body({ filename: "innocent.html" }), opts);
    expect(plan.ok && plan.key).toBe("2026/11/28/innocent-ab12cd34.png");
    const jpeg = planUpload(body({ contentType: "image/jpeg", filename: "IMG.JPEG" }), opts);
    expect(jpeg.ok && jpeg.key.endsWith(".jpeg")).toBe(true);
  });

  it("rejects missing, oversized or non-string filenames and non-object bodies", () => {
    for (const bad of [null, undefined, "x", 3, [], body({ filename: "" }), body({ filename: 9 }), body({ filename: "a".repeat(300) + ".png" })]) {
      expect(planUpload(bad, opts)).toMatchObject({ ok: false, status: 400 });
    }
  });

  describe("without a session", () => {
    it("allows only a small profile picture", () => {
      const plan = planUpload(body({ bucketName: BUCKETNAME.PROFILE }), anon);
      expect(plan).toMatchObject({ ok: true, maxBytes: MAX_ANONYMOUS_UPLOAD_BYTES });
    });

    it("refuses every other bucket", () => {
      for (const bucketName of [BUCKETNAME.ARTICLE, BUCKETNAME.BANNER]) {
        expect(planUpload(body({ bucketName }), anon)).toMatchObject({ ok: false, status: 401 });
      }
    });

    it("still refuses bad types", () => {
      expect(planUpload(body({ bucketName: BUCKETNAME.PROFILE, contentType: "text/html" }), anon)).toMatchObject({ ok: false, status: 415 });
    });
  });
});

describe("safeFileStem", () => {
  it("keeps readable names and strips the rest", () => {
    expect(safeFileStem("My Holiday (1).png")).toBe("My-Holiday-1");
    expect(safeFileStem("naïve café.jpg")).toBe("nai-ve-cafe");
    expect(safeFileStem("....")).toBe("file");
    expect(safeFileStem("a".repeat(100) + ".png")).toHaveLength(40);
  });
});
