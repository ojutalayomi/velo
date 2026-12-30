"use client";
import { TextAreaBox } from "@ojutalayomi/react-textarea-enhanced";
import { useEffect, useRef, useState } from "react";

import { useSocket } from "@/app/providers/SocketProvider";
import { useUser } from "@/app/providers/UserProvider";
import { Button } from "@/components/ui/button";
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogFooter,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from "@/components/ui/responsive-dialog";
import { useCaptionLimit } from "@/hooks/useCaptionLimit";
import { canHaveEmptyCaption, type EditablePost } from "@/lib/postEdit";
import { toast } from "@/lib/toast";
import type { ClientPostSchema } from "@/lib/types/type";

const ANSWER_TIMEOUT_MS = 10_000;

type EditAnswer = { postId: string; message: string; success: boolean; update?: Partial<ClientPostSchema> };

/** Writing goes on after the last word. A ref, because the dialog puts its content on the page after it mounts. */
const cursorAtEnd = (area: HTMLTextAreaElement | null) => area?.setSelectionRange(area.value.length, area.value.length);

/** Changes the caption of a post. It stays open, with the words kept, until the server has saved them. */
export function EditPostDialog({
  post,
  onClose,
  onSaved,
}: {
  post: ClientPostSchema;
  onClose: () => void;
  onSaved: (update: Partial<ClientPostSchema>) => void;
}) {
  const socket = useSocket();
  const { userdata } = useUser();
  const limit = useCaptionLimit(userdata.verified);
  const [text, setText] = useState(post.Caption ?? "");
  const [saving, setSaving] = useState(false);
  const stopWaiting = useRef<(() => void) | null>(null);
  useEffect(() => () => stopWaiting.current?.(), []);

  const isEmpty = !text.trim() && !canHaveEmptyCaption(post as EditablePost);
  const canSave = !saving && !isEmpty && text.length <= limit && text !== (post.Caption ?? "");

  const save = () => {
    if (!canSave) return;
    // Sent while disconnected it would wait in a queue and save later, after we had said it failed.
    if (!socket?.connected) {
      toast.error("You're not connected right now. Try again in a moment.");
      return;
    }
    setSaving(true);
    const finish = () => {
      clearTimeout(timer);
      socket.off("edit_post_response", onAnswer);
      stopWaiting.current = null;
    };
    const onAnswer = (answer: EditAnswer) => {
      if (answer.postId !== post.PostID) return;
      finish();
      setSaving(false);
      if (!answer.success) {
        toast.error(answer.message);
        return;
      }
      toast.success(answer.message);
      onSaved(answer.update ?? { Caption: text });
      onClose();
    };
    const timer = setTimeout(() => {
      finish();
      setSaving(false);
      toast.error("Could not save your changes. Try again.");
    }, ANSWER_TIMEOUT_MS);
    stopWaiting.current = finish;
    socket.on("edit_post_response", onAnswer);
    socket.emit("editPost", { postId: post.PostID, caption: text });
  };

  return (
    <ResponsiveDialog open mobile="fullscreen" onOpenChange={(open) => !open && onClose()}>
      <ResponsiveDialogContent className="max-w-lg" onClick={(e) => e.stopPropagation()}>
        <ResponsiveDialogHeader>
          <ResponsiveDialogTitle>Edit post</ResponsiveDialogTitle>
          <ResponsiveDialogDescription>
            You can change the text for 24 hours after posting. People will see that it was edited.
          </ResponsiveDialogDescription>
        </ResponsiveDialogHeader>
        <TextAreaBox
          ref={cursorAtEnd}
          value={text}
          onChange={setText}
          highlightColor="var(--brand)"
          minHeight={140}
          maxHeight={360}
          charLimit={limit}
          spellCheck
          placeholder="What's on your mind?"
          fontFamily="myCustomFont, myCustomFont Fallback"
          className="w-full resize-none border-none bg-transparent px-0 py-1 text-base text-black! focus:outline-hidden dark:text-white! dark:caret-white!"
          textareaClassName="caret-black! dark:caret-white! placeholder:text-slate-500! dark:placeholder:text-slate-400!"
        />
        <ResponsiveDialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={save} disabled={!canSave}>
            {saving ? "Saving..." : "Save"}
          </Button>
        </ResponsiveDialogFooter>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}
