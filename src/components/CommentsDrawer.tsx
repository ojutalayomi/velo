"use client";

import { Loader2, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useMediaQuery } from "usehooks-ts";

import { useUser } from "@/app/providers/UserProvider";
import { CaptionBlock } from "@/components/comments/CaptionBlock";
import { CommentInput } from "@/components/comments/CommentInput";
import { CommentItem } from "@/components/comments/CommentItem";
import { useCommentThread } from "@/components/comments/useCommentThread";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Drawer, DrawerContent, DrawerTitle } from "@/components/ui/drawer";
import { MOBILE_QUERY } from "@/components/ui/responsive-dialog";
import { commentKey } from "@/lib/commentThread";
import { replyPolicy } from "@/lib/postVisibility";
import type { ClientPostSchema } from "@/lib/types/type";

type TitleComponent = React.ComponentType<{ className?: string; children?: React.ReactNode }>;

function CommentsPanel({
  post,
  expandCaption,
  onClose,
  onToggleFollow,
  onRequireSignIn,
  Title,
}: {
  post: ClientPostSchema;
  expandCaption: boolean;
  onClose: () => void;
  onToggleFollow: () => void;
  onRequireSignIn?: () => void;
  Title: TitleComponent;
}) {
  const { userdata } = useUser();
  const thread = useCommentThread(post.PostID);
  const [replyTo, setReplyTo] = useState<ClientPostSchema | null>(null);
  const sentinelRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  const root = thread.state.branches[post.PostID];
  const comments = root?.items ?? [];
  const { hasMore = true, loading = false, error = null } = root ?? {};

  // Infinite scroll for the comments on the post.
  const { load } = thread;
  useEffect(() => {
    const node = sentinelRef.current;
    const scroller = scrollRef.current;
    if (!node || !scroller || !hasMore || loading || error) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) void load(post.PostID);
      },
      { root: scroller, rootMargin: "200px" }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [hasMore, loading, error, load, post.PostID, comments.length]);

  // The server decides; this only avoids showing a box that would be refused.
  const isAuthor = !!userdata._id && String(post.UserId) === String(userdata._id);
  const commentsDisabled = replyPolicy(post) === "none" && !isAuthor;
  const total = (post.NoOfComment ?? 0) + thread.state.added;

  const afterSent = useCallback(
    (parent: ClientPostSchema) => {
      setReplyTo(null);
      // Let the person see their reply under the comment they answered.
      if (parent.PostID !== post.PostID) thread.openReplies(commentKey(parent));
      else scrollRef.current?.scrollTo({ top: 0, behavior: "smooth" });
    },
    [post.PostID, thread]
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="comments-panel">
      <div className="relative flex shrink-0 items-center justify-center border-b px-12 py-3 dark:border-zinc-800">
        <Title className="text-sm font-semibold text-foreground">
          Comments{total > 0 ? ` · ${total}` : ""}
        </Title>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close comments"
          className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full p-1.5 text-muted-foreground outline-hidden hover:bg-muted focus-visible:ring-2 focus-visible:ring-brand/60"
        >
          <X size={20} />
        </button>
      </div>

      <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        {post.Caption && (
          <CaptionBlock post={post} startExpanded={expandCaption} isOwn={isAuthor} onToggleFollow={onToggleFollow} />
        )}

        {commentsDisabled ? (
          <p className="px-4 py-10 text-center text-sm text-muted-foreground">
            {post.Visibility === "me"
              ? "Only the author can see and reply to this post."
              : "Comments are turned off for this post."}
          </p>
        ) : (
          <>
            {comments.length === 0 && !loading && !error && !hasMore && (
              <p className="px-4 py-10 text-center text-sm text-muted-foreground">
                No comments yet. Start the conversation.
              </p>
            )}

            <ul>
              {comments.map((comment) => (
                <CommentItem
                  key={commentKey(comment)}
                  comment={comment}
                  depth={0}
                  thread={thread}
                  onReply={setReplyTo}
                  canReply
                />
              ))}
            </ul>

            {hasMore && !error && <div ref={sentinelRef} className="h-1" />}

            {loading && (
              <div className="flex justify-center py-4">
                <Loader2 className="animate-spin text-muted-foreground" size={20} aria-label="Loading comments" />
              </div>
            )}

            {error && (
              <div className="flex flex-col items-center gap-2 px-4 py-6 text-sm text-muted-foreground">
                <p>{error}</p>
                <button
                  type="button"
                  onClick={() => void thread.load(post.PostID, true)}
                  className="rounded-full border px-3 py-1 text-foreground hover:bg-muted dark:border-zinc-700"
                >
                  Retry
                </button>
              </div>
            )}
          </>
        )}
      </div>

      {!commentsDisabled && (
        <CommentInput
          post={post}
          replyTo={replyTo}
          onCancelReply={() => setReplyTo(null)}
          onSent={afterSent}
          onRequireSignIn={onRequireSignIn}
        />
      )}
    </div>
  );
}

/**
 * The comments on a post (a reel, here), in a bottom drawer on phones and a dialog on larger screens:
 * the caption first, then the comments with their replies, and the box to write one. `post` stays set
 * while the drawer slides away, so its content does not vanish mid-animation; `open` decides if it shows.
 */
export default function CommentsDrawer({
  post,
  open,
  expandCaption = false,
  onClose,
  onToggleFollow,
  onRequireSignIn,
}: {
  post: ClientPostSchema | null;
  open: boolean;
  /** Show the whole caption from the start: the drawer was opened by tapping it. */
  expandCaption?: boolean;
  onClose: () => void;
  onToggleFollow: () => void;
  onRequireSignIn?: () => void;
}) {
  const isMobile = useMediaQuery(MOBILE_QUERY);
  const onOpenChange = (next: boolean) => {
    if (!next) onClose();
  };

  const panel = (Title: TitleComponent) =>
    post && (
      <CommentsPanel
        key={post.PostID}
        post={post}
        expandCaption={expandCaption}
        onClose={onClose}
        onToggleFollow={onToggleFollow}
        onRequireSignIn={onRequireSignIn}
        Title={Title}
      />
    );

  return isMobile ? (
    <Drawer open={open} onOpenChange={onOpenChange}>
      <DrawerContent className="h-[85dvh]">{panel(DrawerTitle)}</DrawerContent>
    </Drawer>
  ) : (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        closeBtn={false}
        className="flex h-[min(44rem,88vh)] max-w-lg flex-col gap-0 overflow-hidden rounded-2xl p-0"
      >
        {panel(DialogTitle)}
      </DialogContent>
    </Dialog>
  );
}
