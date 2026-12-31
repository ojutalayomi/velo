"use client";

import { Loader2 } from "lucide-react";

import { CommentGallery } from "@/components/comments/CommentGallery";
import { PostGif } from "@/components/post/PostGif";
import { renderTextWithLinks } from "@/components/RenderTextWithLinks";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Statuser } from "@/components/VerificationComponent";
import { commentKey } from "@/lib/commentThread";
import type { ClientPostSchema } from "@/lib/types/type";
import { cn } from "@/lib/utils";

import type { CommentThread } from "./useCommentThread";

export function timeAgo(iso: string): string {
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return "";
  const s = Math.max(0, Math.floor((Date.now() - t) / 1000));
  if (s < 60) return "now";
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h`;
  const d = Math.floor(h / 24);
  if (d < 7) return `${d}d`;
  const w = Math.floor(d / 7);
  if (w < 52) return `${w}w`;
  return `${Math.floor(d / 365)}y`;
}

const linkButton =
  "rounded-sm text-xs font-semibold text-muted-foreground outline-hidden hover:text-foreground focus-visible:ring-2 focus-visible:ring-brand/60";

/**
 * One comment: who, when, what (words, photos or videos, a GIF or a sticker), a Reply button, and its replies
 * underneath once opened. Replies stay one step in from their comment however deep they go, so a
 * long conversation does not walk off the edge of a phone; a reply to a reply says who it answers.
 */
export function CommentItem({
  comment,
  depth,
  replyingTo,
  thread,
  onReply,
  canReply,
}: {
  comment: ClientPostSchema;
  depth: number;
  /** The username of the reply this one answers (only for replies to replies). */
  replyingTo?: string;
  thread: CommentThread;
  onReply: (comment: ClientPostSchema) => void;
  canReply: boolean;
}) {
  const key = commentKey(comment);
  const name = comment.Username || comment.NameOfPoster || "user";
  const count = comment.NoOfComment ?? 0;
  const open = thread.state.open.includes(key);
  const branch = thread.state.branches[key];
  const small = depth > 0;

  return (
    <li>
      <div className={cn("flex gap-3 px-4", small ? "py-2" : "py-2.5")}>
        <Avatar className={cn("shrink-0", small ? "size-7" : "size-9")}>
          <AvatarImage src={comment.DisplayPicture || "/default.jpeg"} alt="" />
          <AvatarFallback>{name.slice(0, 2).toUpperCase()}</AvatarFallback>
        </Avatar>
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <span className="flex min-w-0 items-center gap-1 font-semibold text-foreground">
              <span className="truncate">{name}</span>
              {comment.Verified && <Statuser userId={comment.UserId} className="size-3.5 shrink-0" />}
            </span>
            <span className="shrink-0">{timeAgo(comment.TimeOfPost)}</span>
          </p>
          {(comment.Caption || replyingTo) && (
            <p className="mt-0.5 whitespace-pre-wrap wrap-break-word text-sm text-foreground">
              {replyingTo && <span className="mr-1 font-medium text-brand">@{replyingTo}</span>}
              {renderTextWithLinks(comment.Caption)}
            </p>
          )}
          <CommentGallery urls={comment.Image} className="mt-1.5" />
          {comment.Gif && <PostGif gif={comment.Gif} className="mt-1.5" />}
          {canReply && (
            <div className="mt-1.5 flex items-center gap-4">
              <button type="button" onClick={() => onReply(comment)} aria-label={`Reply to ${name}`} className={linkButton}>
                Reply
              </button>
            </div>
          )}
        </div>
      </div>

      {(count > 0 || open) && (
        <div className={cn(depth === 0 ? "pl-16 pr-0" : "pl-0")}>
          <button
            type="button"
            onClick={() => thread.toggleReplies(key)}
            aria-expanded={open}
            className={cn(linkButton, "mb-1 ml-4 flex items-center gap-2 py-1", depth > 0 && "ml-14")}
          >
            <span className="h-px w-6 bg-border" aria-hidden />
            {open ? "Hide replies" : `View ${count} ${count === 1 ? "reply" : "replies"}`}
          </button>

          {open && (
            <ul>
              {branch?.items.map((reply) => (
                <CommentItem
                  key={commentKey(reply)}
                  comment={reply}
                  depth={depth + 1}
                  // Directly under a comment there is nobody to point at; further down, the reply being answered.
                  replyingTo={depth >= 1 ? comment.Username || comment.NameOfPoster : undefined}
                  thread={thread}
                  onReply={onReply}
                  canReply={canReply}
                />
              ))}
              {branch?.loading && (
                <li className="flex justify-center py-2">
                  <Loader2 className="animate-spin text-muted-foreground" size={16} aria-label="Loading replies" />
                </li>
              )}
              {branch?.error && (
                <li className="flex items-center gap-2 px-4 py-2 text-xs text-muted-foreground">
                  {branch.error}
                  <button type="button" onClick={() => void thread.load(key, true)} className={linkButton}>
                    Retry
                  </button>
                </li>
              )}
              {branch && branch.hasMore && !branch.loading && !branch.error && (
                <li className="py-1">
                  <button type="button" onClick={() => void thread.load(key)} className={cn(linkButton, "ml-14")}>
                    View more replies
                  </button>
                </li>
              )}
            </ul>
          )}
        </div>
      )}
    </li>
  );
}
CommentItem.displayName = "CommentItem";
