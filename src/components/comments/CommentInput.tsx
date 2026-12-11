"use client";

import { Loader2, Send, SmilePlus, X } from "lucide-react";
import { useCallback, useEffect, useRef } from "react";

import { useUser } from "@/app/providers/UserProvider";
import { ExpressionPicker } from "@/components/chat/ExpressionPicker";
import { CommentMediaButton, CommentMediaStrip } from "@/components/comments/CommentMedia";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { useAutoGrow } from "@/hooks/useAutoGrow";
import { useCommentComposer } from "@/hooks/useCommentComposer";
import { klipyEnabled } from "@/lib/klipy";
import type { ClientPostSchema } from "@/lib/types/type";

/**
 * Where a comment is written: words and emoji, photos and videos, and GIFs and stickers when KLIPY is
 * set up. It answers the post, or the comment chosen with Reply (the chip above says which). Photos and
 * videos are uploaded when the comment is sent; a GIF or sticker is sent as soon as it is picked.
 */
export function CommentInput({
  post,
  replyTo,
  onCancelReply,
  onSent,
  onRequireSignIn,
}: {
  post: ClientPostSchema;
  replyTo: ClientPostSchema | null;
  onCancelReply: () => void;
  /** Called after a comment or reply has been sent, with what it answered. */
  onSent: (parent: ClientPostSchema) => void;
  onRequireSignIn?: () => void;
}) {
  const { userdata } = useUser();
  const target = replyTo ?? post;
  const ref = useRef<HTMLTextAreaElement>(null);
  const { text, setText, submit, submitGif, canSubmit, isSignedIn, media } = useCommentComposer(
    target,
    {
      // The post's count is bumped for a comment on it; a reply's count is kept by the drawer.
      optimistic: !replyTo,
      onSubmitted: () => onSent(target),
    }
  );
  useAutoGrow(ref, text);

  // Choosing Reply on a comment puts the cursor in the box.
  useEffect(() => {
    if (replyTo) ref.current?.focus();
  }, [replyTo]);

  const replyName = replyTo ? replyTo.Username || replyTo.NameOfPoster || "user" : "";

  // A signed-out visitor is sent to sign in instead of typing into a box that would go nowhere.
  const guard = (event: React.SyntheticEvent) => {
    if (isSignedIn) return;
    event.preventDefault();
    onRequireSignIn?.();
  };

  const onKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
      if (event.key !== "Enter" || event.shiftKey) return;
      event.preventDefault();
      submit();
    },
    [submit]
  );

  return (
    <div
      className="shrink-0 border-t px-3 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-2 dark:border-zinc-800"
      onClickCapture={guard}
    >
      {replyTo && (
        <div className="mb-2 flex items-center justify-between gap-2 rounded-lg bg-muted px-3 py-1.5 text-xs text-muted-foreground">
          <span className="min-w-0 truncate">
            Replying to <span className="font-semibold text-foreground">@{replyName}</span>
          </span>
          <button
            type="button"
            onClick={onCancelReply}
            aria-label="Cancel reply"
            className="shrink-0 rounded-full p-0.5 outline-hidden hover:text-foreground focus-visible:ring-2 focus-visible:ring-brand/60"
          >
            <X className="size-4" />
          </button>
        </div>
      )}
      <CommentMediaStrip
        className="mb-2"
        items={media.items}
        uploading={media.uploading}
        onRemove={media.remove}
      />
      <div className="flex items-end gap-2">
        <Avatar className="mb-0.5 size-8 shrink-0">
          <AvatarImage src={userdata.displayPicture || "/velo11.png"} alt="Your avatar" />
          <AvatarFallback>Me</AvatarFallback>
        </Avatar>
        <div className="flex min-h-10 min-w-0 flex-1 items-end rounded-3xl border bg-muted/40 pl-4 pr-1 focus-within:border-brand/60 dark:border-zinc-800">
          <textarea
            ref={ref}
            value={text}
            onChange={(event) => setText(event.target.value)}
            onKeyDown={onKeyDown}
            rows={1}
            aria-label={replyTo ? `Reply to ${replyName}` : "Write a comment"}
            placeholder={replyTo ? `Reply to @${replyName}…` : "Add a comment…"}
            className="max-h-28 min-h-10 min-w-0 flex-1 resize-none bg-transparent py-2.5 text-base text-foreground outline-hidden placeholder:text-muted-foreground sm:text-sm"
          />
          <CommentMediaButton
            onPick={media.add}
            disabled={media.uploading}
            className="mb-0.5 flex size-9 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
            iconClassName="size-5"
          />
          <ExpressionPicker
            userId={String(userdata._id ?? "")}
            onEmoji={(emoji) => setText(text + emoji)}
            onGif={
              klipyEnabled()
                ? (pick) => {
                    submitGif(pick);
                  }
                : undefined
            }
            triggerClassName="mb-0.5 flex size-9 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <SmilePlus className="size-5" aria-label="Emoji, GIFs and stickers" />
          </ExpressionPicker>
        </div>
        <button
          type="button"
          aria-label="Send comment"
          disabled={!canSubmit}
          onClick={() => submit()}
          className="mb-0.5 flex size-9 shrink-0 items-center justify-center rounded-full bg-brand text-white outline-hidden transition-opacity focus-visible:ring-2 focus-visible:ring-brand/60 disabled:opacity-40"
        >
          {media.uploading ? (
            <Loader2 className="size-4 animate-spin" aria-label="Posting" />
          ) : (
            <Send className="size-4" />
          )}
        </button>
      </div>
    </div>
  );
}
CommentInput.displayName = "CommentInput";
