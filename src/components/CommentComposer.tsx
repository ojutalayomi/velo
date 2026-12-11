"use client";

import { TextAreaBox } from "@ojutalayomi/react-textarea-enhanced";
import { Loader2, Send, SmilePlus } from "lucide-react";
import Image from "next/image";
import { useCallback, useState } from "react";

import { useUser } from "@/app/providers/UserProvider";
import { ExpressionPicker } from "@/components/chat/ExpressionPicker";
import { CommentMediaButton, CommentMediaStrip } from "@/components/comments/CommentMedia";
import { useCommentComposer, UseCommentComposerOptions } from "@/hooks/useCommentComposer";
import { klipyEnabled } from "@/lib/klipy";
import { ClientPostSchema } from "@/lib/types/type";
import { cn } from "@/lib/utils";

import { Button } from "./ui/button";

export interface CommentComposerProps extends UseCommentComposerOptions {
  /** The post being replied to. */
  parent: ClientPostSchema | null | undefined;
  /**
   * "card": textarea with a Reply button underneath (sidebars, detail panes).
   * "bar": avatar + pill input with emoji/send icons (pinned footers, drawers).
   */
  variant?: "card" | "bar";
  placeholder?: string;
  className?: string;
  /** Called instead of submitting when the viewer is signed out (e.g. open a sign-in prompt). */
  onRequireSignIn?: () => void;
}

export default function CommentComposer({
  parent,
  variant = "card",
  placeholder,
  className,
  onRequireSignIn,
  ...options
}: CommentComposerProps) {
  const { userdata } = useUser();
  const { text, setText, submit, submitGif, canSubmit, isSignedIn, media } = useCommentComposer(parent, options);
  // Held open by the picker, whose popover takes focus away from the composer.
  const [pickerOpen, setPickerOpen] = useState(false);
  const hasMedia = media.items.length > 0;

  /** Emoji into the text; a GIF or sticker goes out as a comment of its own, once KLIPY is set up. */
  const expressionPicker = (triggerClassName: string, iconClassName: string) => (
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
      onOpenChange={setPickerOpen}
      triggerClassName={triggerClassName}
    >
      <SmilePlus className={iconClassName} aria-label="Emoji, GIFs and stickers" />
    </ExpressionPicker>
  );

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
      if (e.key !== "Enter" || e.shiftKey) return;
      e.preventDefault();
      submit();
    },
    [submit]
  );

  const guard = (e: React.SyntheticEvent) => {
    if (isSignedIn) return;
    e.preventDefault();
    onRequireSignIn?.();
  };

  if (variant === "bar") {
    const expanded = text.length > 0 || hasMedia;
    const iconClass = "size-4 cursor-pointer text-gray-600 hover:text-gray-800 dark:text-gray-400 dark:hover:text-gray-200";
    return (
      <div className={cn("flex flex-col gap-2", className)} onClickCapture={guard}>
        <CommentMediaStrip items={media.items} uploading={media.uploading} onRemove={media.remove} />
        <div className="flex items-center gap-2">
          <Image
            src={userdata.displayPicture || "/velo11.png"}
            className={cn("rounded-full object-cover", expanded && "hidden")}
            width={32}
            height={32}
            alt="Your avatar"
          />
          <div
            className={cn(
              "relative flex flex-1 overflow-hidden",
              expanded ? "rounded-xl" : "rounded-full"
            )}
          >
            <TextAreaBox
              fontFamily="myCustomFont, myCustomFont Fallback"
              className="max-h-28 min-h-[34px] flex-1 resize-none border bg-gray-100 py-2 pl-3 pr-[100px] text-sm outline-hidden placeholder:text-gray-500 dark:bg-zinc-900 dark:placeholder:text-gray-400"
              value={text}
              onChange={setText}
              onKeyDown={handleKeyDown}
              highlightColor="var(--brand)"
              minHeight={20}
              maxHeight={160}
              placeholder={placeholder ?? "Write a comment..."}
              textareaClassName="caret-black! dark:caret-white! placeholder:text-black! dark:placeholder:text-slate-200!"
            />
            <div
              className={cn(
                "absolute right-3 flex -translate-y-1/2 items-center gap-3",
                expanded ? "bottom-0" : "top-1/2"
              )}
            >
              <CommentMediaButton
                onPick={media.add}
                disabled={media.uploading}
                className={iconClass}
              />
              {expressionPicker("", iconClass)}
              <button
                type="button"
                aria-label="Send comment"
                disabled={!canSubmit}
                onClick={() => submit()}
                className="text-brand hover:text-brand/80 disabled:opacity-40"
              >
                {media.uploading ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="group">
      <div
        className={cn(
          "flex items-end gap-2 bg-white p-4 dark:bg-zinc-900 dark:text-white group-focus-within:flex-col",
          // Stay stacked while there is something to send or the picker is open (focus is elsewhere then).
          (text.length > 0 || hasMedia || pickerOpen) && "flex-col",
          className
        )}
        onClickCapture={guard}
      >
        <CommentMediaStrip
          className="w-full"
          items={media.items}
          uploading={media.uploading}
          onRemove={media.remove}
        />
        <TextAreaBox
          charLimit={250}
          minHeight={38}
          maxHeight={300}
          value={text}
          onChange={setText}
          onKeyDown={handleKeyDown}
          placeholder={placeholder ?? "Send your reply"}
          highlightColor="var(--brand)"
          className="max-h-[100px] w-full grow resize-none border-none bg-transparent p-2 text-sm focus:border-b focus:border-brand focus:outline-hidden dark:text-white"
        />
        <div className="flex items-center gap-1">
          <CommentMediaButton
            onPick={media.add}
            disabled={media.uploading}
            className="flex size-8 items-center justify-center rounded-full text-gray-600 hover:bg-gray-100 dark:text-gray-400 dark:hover:bg-zinc-800"
            iconClassName="size-5"
          />
          {expressionPicker(
            "flex size-8 items-center justify-center rounded-full text-gray-600 hover:bg-gray-100 dark:text-gray-400 dark:hover:bg-zinc-800",
            "size-5"
          )}
          <Button
            onClick={() => submit()}
            className="ml-1 rounded-full bg-brand px-2 py-1 text-sm text-white disabled:opacity-50"
            disabled={!canSubmit}
          >
            {media.uploading ? <Loader2 className="size-4 animate-spin" aria-label="Posting" /> : "Reply"}
          </Button>
        </div>
      </div>
    </div>
  );
}
