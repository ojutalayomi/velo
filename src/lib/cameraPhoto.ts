/** `photo-20261225-104530.jpg`, in the person's own time. */
export function photoFileName(now: Date): string {
  const two = (n: number) => String(n).padStart(2, "0");
  const day = `${now.getFullYear()}${two(now.getMonth() + 1)}${two(now.getDate())}`;
  return `photo-${day}-${two(now.getHours())}${two(now.getMinutes())}${two(now.getSeconds())}.jpg`;
}

/** What the camera shows right now, as a JPEG at its full size. Null when there is no picture yet. */
export async function snapPhoto(video: HTMLVideoElement): Promise<File | null> {
  const { videoWidth: width, videoHeight: height } = video;
  if (!width || !height) return null;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  // Not mirrored, unlike the selfie preview: writing in the photo has to be readable.
  canvas.getContext("2d")?.drawImage(video, 0, 0, width, height);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.92));
  if (!blob) return null;
  const now = new Date();
  return new File([blob], photoFileName(now), { type: "image/jpeg", lastModified: now.getTime() });
}
