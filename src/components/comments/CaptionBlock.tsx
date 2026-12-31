"use client";

import { useState } from "react";

import { renderTextWithLinks } from "@/components/RenderTextWithLinks";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Statuser } from "@/components/VerificationComponent";
import type { ClientPostSchema } from "@/lib/types/type";
import { cn } from "@/lib/utils";

import { timeAgo } from "./CommentItem";

/** A caption this short needs no "more" button. */
const SHORT_CAPTION = 120;

/**
 * The post the comments are about, as the first thing in the list: who wrote it, the follow button,
 * and the caption in full once tapped (or from the start, when the drawer was opened from the caption).
 */
export function CaptionBlock({
  post,
  startExpanded,
  isOwn,
  onToggleFollow,
}: {
  post: ClientPostSchema;
  startExpanded: boolean;
  isOwn: boolean;
  onToggleFollow: () => void;
}) {
  const [expanded, setExpanded] = useState(startExpanded);
  const caption = post.Caption ?? "";
  const long = caption.length > SHORT_CAPTION || caption.split("\n").length > 2;

  return (
    <section aria-label="Caption" className="border-b px-4 py-3 dark:border-zinc-800">
      <div className="flex items-center gap-3">
        <Avatar className="size-9 shrink-0">
          <AvatarImage src={post.DisplayPicture || "/default.jpeg"} alt="" />
          <AvatarFallback>{(post.NameOfPoster || post.Username || "?").slice(0, 2).toUpperCase()}</AvatarFallback>
        </Avatar>
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-1 text-sm font-semibold text-foreground">
            <span className="truncate">{post.NameOfPoster || post.Username}</span>
            {post.Verified && <Statuser userId={post.UserId} className="size-4 shrink-0" />}
          </p>
          <p className="truncate text-xs text-muted-foreground">
            @{post.Username || "username"} · {timeAgo(post.TimeOfPost)}
          </p>
        </div>
        {!isOwn && (
          <button
            type="button"
            onClick={onToggleFollow}
            className={cn(
              "shrink-0 rounded-full border px-3 py-1 text-sm font-medium outline-hidden transition-colors focus-visible:ring-2 focus-visible:ring-brand/60",
              post.IsFollowing ? "text-muted-foreground hover:bg-muted" : "border-brand text-brand hover:bg-brand/10"
            )}
          >
            {post.IsFollowing ? "Following" : "Follow"}
          </button>
        )}
      </div>

      {caption && (
        <>
          <p
            data-testid="caption-text"
            className={cn(
              "mt-2 whitespace-pre-wrap wrap-break-word text-sm leading-snug text-foreground",
              !expanded && "line-clamp-3"
            )}
          >
            {renderTextWithLinks(caption)}
          </p>
          {long && (
            <button
              type="button"
              onClick={() => setExpanded((value) => !value)}
              aria-expanded={expanded}
              className="mt-1 rounded-sm text-xs font-semibold text-muted-foreground outline-hidden hover:text-foreground focus-visible:ring-2 focus-visible:ring-brand/60"
            >
              {expanded ? "Show less" : "more"}
            </button>
          )}
        </>
      )}
    </section>
  );
}
CaptionBlock.displayName = "CaptionBlock";
