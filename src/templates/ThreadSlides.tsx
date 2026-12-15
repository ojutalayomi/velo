"use client";
import Image from "next/image";
import Link from "next/link";
import { useParams } from "next/navigation";
import { type HTMLAttributes, useCallback, useEffect, useRef, useState } from "react";

import {
  Carousel,
  CarouselContent,
  CarouselItem,
  CarouselNext,
  CarouselPrevious,
  type CarouselApi,
} from "@/components/ui/carousel";
import { AudioPlayer, audioNameFromUrl, isAudioUrl } from "@/components/audio/AudioPlayer";
import { PostVideoPlayer } from "@/components/media/PostVideoPlayer";
import { ClientPostSchema } from "@/lib/types/type";
import { cn } from "@/lib/utils";

const IMAGE_EXTENSIONS = /\.(png|jpe?g|gif|webp|bmp|svg|tiff?|avif)([-_]\w+)?$/i;
const IMAGE_HOSTS =
  /^https?:\/\/(images\.unsplash\.com|i\.imgur\.com|cdn\.pixabay\.com|lh[0-9]+\.googleusercontent\.com|pbs\.twimg\.com)/i;
const HOSTNAME = "https://s3.amazonaws.com/post-s/";

type ThreadsSlideProps = HTMLAttributes<HTMLDivElement> & {
  postData: ClientPostSchema;
  isLink?: boolean;
  /** Fill the parent box (e.g. grid tiles) instead of using the media's own aspect ratio. */
  fill?: boolean;
};

function isImageMedia(media: string) {
  const mediaPath = media.split("?")[0].split("#")[0];
  return IMAGE_EXTENSIONS.test(mediaPath) || IMAGE_HOSTS.test(media);
}

function isHostedMedia(media: string) {
  return !media.includes("https") && !media.startsWith("/");
}

function getMediaSrc(media: string, host: boolean) {
  return host ? HOSTNAME + media : media;
}

function clampRatio(ratio: number) {
  return Math.min(1.91, Math.max(0.8, ratio));
}

// Embla 8 offers no clickAllowed(); a swipe that ends over the media still
// fires a click, so block interactions when the pointer moved.
function useTapGuard() {
  const startRef = useRef<{ x: number; y: number } | null>(null);
  const movedRef = useRef(false);

  const isTap = useCallback(() => !movedRef.current, []);

  const onPointerDown = useCallback((e: React.PointerEvent) => {
    startRef.current = { x: e.clientX, y: e.clientY };
    movedRef.current = false;
  }, []);

  const onPointerMove = useCallback((e: React.PointerEvent) => {
    const start = startRef.current;
    if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 10) {
      movedRef.current = true;
    }
  }, []);

  const onPointerUp = useCallback(() => {
    startRef.current = null;
  }, []);

  const pointerProps = { onPointerDown, onPointerMove, onPointerUp };

  return { isTap, pointerProps };
}

// h-full resolves to auto against an unconstrained parent, so the aspect
// classes govern in feeds; in height-constrained grids (e.g. profile media
// tiles) the frame fills the cell and the aspect is ignored.
const frameClass =
  "relative aspect-video size-full select-none overflow-hidden rounded-2xl border border-neutral-200 bg-zinc-100 dark:border-neutral-800 dark:bg-zinc-950";

function MediaFrame({
  media,
  index,
  postData,
  isLink,
  hasDots,
  fill,
}: {
  media: string;
  index: number;
  postData: ClientPostSchema;
  isLink: boolean;
  hasDots: boolean;
  fill: boolean;
}) {
  const isImage = isImageMedia(media);
  const src = getMediaSrc(media, isHostedMedia(media));
  const link = `/${postData.Username}/posts/${postData.PostID}/photo/${index}`;
  const [ratio, setRatio] = useState<number | undefined>(undefined);
  const { isTap, pointerProps } = useTapGuard();

  // Audio is a player, not a picture: it keeps its own height and never starts a swipe or a link.
  if (isAudioUrl(media)) {
    // In a grid tile the player fills the square, like a photo or video would.
    if (fill) {
      return (
        <div className={frameClass} onClick={(e) => e.stopPropagation()}>
          <AudioPlayer variant="tile" url={src} name={audioNameFromUrl(media)} />
        </div>
      );
    }
    return (
      <div
        className="w-full px-1 py-1"
        onClick={(e) => e.stopPropagation()}
        onPointerDown={(e) => e.stopPropagation()}
      >
        <AudioPlayer variant="post" url={src} name={audioNameFromUrl(media)} />
      </div>
    );
  }

  const image = (
    <Image
      src={src}
      height={1200}
      width={1200}
      alt=""
      draggable={false}
      className="size-full object-cover"
      loading="lazy"
      priority={false}
      sizes="(max-width: 768px) 100vw, 600px"
      onLoad={(e) => {
        const { naturalWidth, naturalHeight } = e.currentTarget;
        if (naturalWidth && naturalHeight) setRatio(clampRatio(naturalWidth / naturalHeight));
      }}
    />
  );

  return (
    <div
      className={frameClass}
      style={ratio && !fill ? { aspectRatio: `${ratio}` } : undefined}
      {...pointerProps}
    >
      {isImage ? (
        isLink ? (
          <Link
            href={link}
            className="block size-full"
            onClick={(e) => {
              if (!isTap()) e.preventDefault();
            }}
          >
            {image}
          </Link>
        ) : (
          image
        )
      ) : (
        <PostVideoPlayer
          src={src}
          inlinePlayback={!isLink}
          compact={fill}
          hasDots={hasDots}
          isTap={isTap}
          onRatio={setRatio}
        />
      )}
    </div>
  );
}

const ThreadsSlide = ({ className, postData, isLink = false, fill = false, ...props }: ThreadsSlideProps) => {
  const [api, setApi] = useState<CarouselApi>();
  const { index } = useParams() as { index: string };
  const [current, setCurrent] = useState(0);
  const [count, setCount] = useState(0);
  const mediaItems = postData.Image ?? [];
  const showControls = mediaItems.length > 1;

  useEffect(() => {
    if (!api || !index) return;
    api.scrollTo(parseInt(index, 10), true);
  }, [api, index]);

  useEffect(() => {
    if (!api) {
      return;
    }

    const handleSelect = () => {
      setCount(api.scrollSnapList().length);
      setCurrent(api.selectedScrollSnap() + 1);
    };

    handleSelect();

    api.on("select", handleSelect);
    api.on("reInit", handleSelect);

    return () => {
      api.off("select", handleSelect);
      api.off("reInit", handleSelect);
    };
  }, [api]);

  if (mediaItems.length === 0) {
    return null;
  }

  return (
    <div
      className={cn(
        "group/media relative flex w-full flex-1 items-center justify-center",
        fill && "overflow-hidden",
        className
      )}
      {...props}
    >
      <Carousel setApi={setApi} className="size-full">
        <CarouselContent className={cn("ml-0", fill && "h-full")}>
          {mediaItems.map((media, index) => (
            <CarouselItem key={`${media}-${index}`} className="pl-0">
              <MediaFrame
                media={media}
                index={index}
                postData={postData}
                isLink={isLink}
                hasDots={showControls}
                fill={fill}
              />
            </CarouselItem>
          ))}
        </CarouselContent>

        {showControls && (
          <>
            <CarouselPrevious className="left-2 hidden size-8 border-white/20 bg-black/45 text-white opacity-0 shadow-none backdrop-blur-md transition-[background-color,opacity,transform] duration-150 ease-out-expo hover:bg-black/60 hover:text-white disabled:pointer-events-none disabled:opacity-0 group-hover/media:opacity-100 motion-safe:active:scale-90 sm:flex" />
            <CarouselNext className="right-2 hidden size-8 border-white/20 bg-black/45 text-white opacity-0 shadow-none backdrop-blur-md transition-[background-color,opacity,transform] duration-150 ease-out-expo hover:bg-black/60 hover:text-white disabled:pointer-events-none disabled:opacity-0 group-hover/media:opacity-100 motion-safe:active:scale-90 sm:flex" />
          </>
        )}
      </Carousel>

      {showControls && (
        <div className="pointer-events-none absolute inset-x-0 bottom-1.5 z-10 flex justify-center gap-1.5">
          {mediaItems.map((_, index) => (
            <button
              key={index}
              onClick={() => api?.scrollTo(index)}
              className={cn(
                "pointer-events-auto h-1.5 rounded-full bg-white/50 shadow-[0_0_2px_rgba(0,0,0,0.6)] motion-safe:transition-[width,background-color] motion-safe:duration-200 motion-safe:ease-out-expo",
                index === current - 1 ? "w-4 bg-white" : "w-1.5 hover:bg-white/75"
              )}
              aria-label={`Go to slide ${index + 1} of ${count || mediaItems.length}`}
              aria-current={index === current - 1 || undefined}
            >
              <span className="sr-only">Go to slide {index + 1}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

export default ThreadsSlide;
