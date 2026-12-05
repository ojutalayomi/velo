"use client";

import { useCallback, useEffect, useReducer, useRef } from "react";

import { useSocket } from "@/app/providers/SocketProvider";
import { initialThread, orderFor, threadReducer } from "@/lib/commentThread";
import { fetchCommentsPage } from "@/lib/getStatus";
import type { ClientPostSchema } from "@/lib/types/type";

const COMMENT_PAGE = 20;
const REPLY_PAGE = 10;

/**
 * Loads and keeps up to date the comments under a post and the replies under each comment (see
 * `lib/commentThread.ts` for the state). A new reply or comment arrives over the socket, so one
 * you write yourself shows up the same way as everyone else's. Remount with a `key` for another post.
 */
export function useCommentThread(rootId: string) {
  const socket = useSocket();
  const [state, dispatch] = useReducer(threadReducer, rootId, initialThread);
  const inFlight = useRef(new Set<string>());
  const branches = useRef(state.branches);
  useEffect(() => {
    branches.current = state.branches;
  });

  /** The next page of what is under `parentId`. `force` retries after a failure. */
  const load = useCallback(
    async (parentId: string, force = false) => {
      const branch = branches.current[parentId];
      if (inFlight.current.has(parentId)) return;
      if (branch?.started && !branch.hasMore && !force) return;
      inFlight.current.add(parentId);
      dispatch({ type: "loading", parentId });
      try {
        const res = await fetchCommentsPage(
          parentId,
          branch?.skip ?? 0,
          parentId === rootId ? COMMENT_PAGE : REPLY_PAGE,
          orderFor(parentId, rootId)
        );
        dispatch({ type: "page", parentId, comments: res.data, hasMore: res.pagination.hasMore });
      } catch (error) {
        dispatch({
          type: "failed",
          parentId,
          error: error instanceof Error ? error.message : "Could not load comments",
        });
      } finally {
        inFlight.current.delete(parentId);
      }
    },
    [rootId]
  );

  useEffect(() => {
    void load(rootId);
  }, [load, rootId]);

  // Comments and replies written by anyone, you included (the server echoes yours back).
  useEffect(() => {
    if (!socket) return;
    const onNewComment = (data: { blog?: ClientPostSchema }) => {
      if (data?.blog) dispatch({ type: "live", comment: data.blog });
    };
    socket.on("newComment", onNewComment);
    return () => {
      socket.off("newComment", onNewComment);
    };
  }, [socket]);

  /** Shows or hides a comment's replies, fetching the first ones the first time. */
  const toggleReplies = useCallback(
    (commentId: string) => {
      dispatch({ type: "toggle", commentId });
      if (!branches.current[commentId]?.started) void load(commentId);
    },
    [load]
  );

  /** Makes sure a comment's replies are showing (after you answer it). */
  const openReplies = useCallback(
    (commentId: string) => {
      dispatch({ type: "open", commentId });
      if (!branches.current[commentId]?.started) void load(commentId);
    },
    [load]
  );

  return { state, load, toggleReplies, openReplies };
}

export type CommentThread = ReturnType<typeof useCommentThread>;
