"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { useSocket } from "@/app/providers/SocketProvider";
import { useUser } from "@/app/providers/UserProvider";
import { pickCommentMedia } from "@/lib/commentMedia";
import { postGifFrom, reportKlipyShare } from "@/lib/klipy";
import { uploadPostMedia } from "@/lib/postMediaUpload";
import { toast } from "@/lib/toast";
import { ClientPostSchema } from "@/lib/types/type";
import type { ExpressionPick } from "@/components/chat/ExpressionPicker";
import { useAppDispatch } from "@/redux/hooks";
import { updatePost } from "@/redux/postsSlice";

/**
 * Builds the payload the socket server expects for `post`. The server fills in
 * the author fields, so everything identity-related is left blank.
 */
export function buildPostPayload(
  type: ClientPostSchema["Type"],
  fields: Partial<ClientPostSchema> & { parentId?: string }
): ClientPostSchema {
  const { parentId, ...rest } = fields;
  return {
    _id: "",
    UserId: "",
    DisplayPicture: "",
    NameOfPoster: "",
    Verified: false,
    TimeOfPost: new Date().toISOString(),
    Visibility: "everyone",
    Caption: "",
    Image: [],
    IsFollowing: false,
    NoOfLikes: 0,
    Liked: false,
    NoOfComment: 0,
    NoOfShares: 0,
    NoOfBookmarks: 0,
    Bookmarked: false,
    Username: "",
    PostID: "",
    Code: "",
    WhoCanComment: "everyone",
    Shared: false,
    Type: type,
    ParentId: parentId ?? "",
    ...rest,
  } as ClientPostSchema;
}

/** A photo or video chosen for the comment, with a local URL for its preview until it is sent. */
export interface StagedMedia {
  id: string;
  file: File;
  url: string;
}

export interface UseCommentComposerOptions {
  /** Called after the comment has been emitted. */
  onSubmitted?: (comment: ClientPostSchema) => void;
  /** Bump the parent's NoOfComment in Redux right away. Defaults to true. */
  optimistic?: boolean;
  /** Optional controlled text, e.g. to share one draft between two inputs. */
  text?: string;
  onTextChange?: (text: string) => void;
}

/**
 * Headless comment composer: owns the text, the photos and videos waiting to be sent, validation,
 * the upload, the socket emit and the optimistic comment-count bump. Layout is up to the caller
 * (see CommentComposer).
 */
export function useCommentComposer(
  parent: ClientPostSchema | null | undefined,
  { onSubmitted, optimistic = true, text: controlledText, onTextChange }: UseCommentComposerOptions = {}
) {
  const socket = useSocket();
  const dispatch = useAppDispatch();
  const { userdata } = useUser();
  const [innerText, setInnerText] = useState("");
  const text = controlledText ?? innerText;
  const setText = useCallback(
    (next: string) => {
      setInnerText(next);
      onTextChange?.(next);
    },
    [onTextChange]
  );

  const [staged, setStaged] = useState<StagedMedia[]>([]);
  const [uploading, setUploading] = useState(false);
  // The handlers below read these so they keep one identity while the lists change.
  const stagedRef = useRef(staged);
  const uploadingRef = useRef(false);
  const counter = useRef(0);
  useEffect(() => {
    stagedRef.current = staged;
  });
  // Preview URLs hold the file in memory until they are released.
  useEffect(
    () => () => {
      stagedRef.current.forEach((item) => URL.revokeObjectURL(item.url));
    },
    []
  );

  const addMedia = useCallback((incoming: File[]) => {
    const { accepted, problems } = pickCommentMedia(
      stagedRef.current.map((item) => item.file),
      incoming
    );
    problems.forEach((problem) => toast.warning(problem));
    if (!accepted.length) return;
    const items = accepted.map((file) => ({
      id: `${counter.current++}-${file.name}`,
      file,
      url: URL.createObjectURL(file),
    }));
    setStaged((current) => [...current, ...items]);
  }, []);

  const removeMedia = useCallback((id: string) => {
    const gone = stagedRef.current.find((item) => item.id === id);
    if (gone) URL.revokeObjectURL(gone.url);
    setStaged((current) => current.filter((item) => item.id !== id));
  }, []);

  const clearMedia = useCallback(() => {
    stagedRef.current.forEach((item) => URL.revokeObjectURL(item.url));
    setStaged([]);
  }, []);

  const isSignedIn = Boolean(userdata._id);
  const hasContent = text.trim().length > 0 || staged.length > 0;
  const canSubmit = Boolean(parent?.PostID) && isSignedIn && Boolean(socket) && hasContent && !uploading;

  /** Emits the comment and bumps the parent's count. */
  const send = useCallback(
    (fields: Partial<ClientPostSchema>) => {
      if (!parent?.PostID || !socket) return null;
      const comment = buildPostPayload("comment", {
        WhoCanComment: "everyone",
        parentId: parent.PostID,
        ...fields,
      });
      socket.emit("post", comment);
      if (optimistic) {
        dispatch(updatePost({ id: parent.PostID, updates: { NoOfComment: (parent.NoOfComment ?? 0) + 1 } }));
      }
      onSubmitted?.(comment);
      return comment;
    },
    [parent, socket, optimistic, dispatch, onSubmitted]
  );

  /**
   * Sends the text and any chosen photos or videos. With media it uploads first and the box keeps
   * its contents until that succeeds, so a failed upload loses nothing. Returns whether it was accepted.
   */
  const submit = useCallback(
    (override?: string): boolean => {
      const caption = (override ?? text).trim();
      const files = stagedRef.current.map((item) => item.file);
      if (!parent?.PostID || !isSignedIn || !socket || uploadingRef.current) return false;
      if (!caption && files.length === 0) return false;

      if (files.length === 0) {
        send({ Caption: caption });
        setText("");
        return true;
      }

      uploadingRef.current = true;
      setUploading(true);
      uploadPostMedia(files)
        .then((urls) => {
          send({ Caption: caption, Image: urls });
          setText("");
          clearMedia();
        })
        .catch((error: unknown) => {
          toast.error(error instanceof Error ? error.message : "Couldn't upload your media. Try again.");
        })
        .finally(() => {
          uploadingRef.current = false;
          setUploading(false);
        });
      return true;
    },
    [parent, isSignedIn, socket, text, send, setText, clearMedia]
  );

  /** A GIF or sticker is a comment of its own: no words, just the KLIPY link. */
  const submitGif = useCallback(
    (pick: ExpressionPick): boolean => {
      if (!parent?.PostID || !isSignedIn || !socket) return false;
      send({ Caption: "", Gif: postGifFrom(pick.kind, pick.item) });
      reportKlipyShare(pick.kind, pick.item.slug, pick.customerId, pick.query);
      return true;
    },
    [parent, isSignedIn, socket, send]
  );

  return {
    text,
    setText,
    submit,
    submitGif,
    canSubmit,
    isSignedIn,
    /** Photos and videos waiting to be sent with the comment. */
    media: { items: staged, add: addMedia, remove: removeMedia, uploading },
  };
}
