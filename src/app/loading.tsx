/* eslint-disable @next/next/no-img-element -- an SVG that animates itself; next/image would not run its CSS */
/** Shown while a route loads: the OyaGist mark with its eye splitting into three bouncing dots. */
export default function Loading() {
  return (
    <div role="status" className="flex size-full items-center justify-center">
      <img
        src="/oyagist-animated/oyagist-loading.svg"
        alt=""
        draggable={false}
        className="size-14 select-none"
      />
      <span className="sr-only">Loading</span>
    </div>
  );
}
