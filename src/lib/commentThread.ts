import type { ClientPostSchema } from "@/lib/types/type";

/**
 * The comments under one post, and the replies under each of those comments, as the drawer shows
 * them. A comment is a post whose `ParentId` is the thing it answers, so every list here is the
 * children of one parent: the post itself (`rootId`) or a comment. Pure, so it can be tested
 * without a browser; `useCommentThread` runs it.
 */
export type Branch = {
  items: ClientPostSchema[];
  /** How many rows the server has already handed over for this parent (the next page starts here). */
  skip: number;
  hasMore: boolean;
  loading: boolean;
  error: string | null;
  /** A first page has been asked for. */
  started: boolean;
};

export type ThreadState = {
  rootId: string;
  branches: Record<string, Branch>;
  /** Comments whose replies are showing. */
  open: string[];
  /** Comments added to the post since the drawer opened, to keep its count right. */
  added: number;
};

export type ThreadAction =
  | { type: "reset"; rootId: string }
  | { type: "loading"; parentId: string }
  | { type: "page"; parentId: string; comments: ClientPostSchema[]; hasMore: boolean }
  | { type: "failed"; parentId: string; error: string }
  | { type: "live"; comment: ClientPostSchema }
  | { type: "open"; commentId: string }
  | { type: "toggle"; commentId: string };

export const emptyBranch = (): Branch => ({
  items: [],
  skip: 0,
  hasMore: true,
  loading: false,
  error: null,
  started: false,
});

export const initialThread = (rootId = ""): ThreadState => ({ rootId, branches: {}, open: [], added: 0 });

/** Comments on the post read newest first; replies read like a conversation, oldest first. */
export const orderFor = (parentId: string, rootId: string): "asc" | "desc" => (parentId === rootId ? "desc" : "asc");

export const commentKey = (comment: Pick<ClientPostSchema, "PostID" | "_id">) => String(comment.PostID || comment._id);

const branchOf = (state: ThreadState, parentId: string) => state.branches[parentId] ?? emptyBranch();

const withBranch = (state: ThreadState, parentId: string, branch: Branch): ThreadState => ({
  ...state,
  branches: { ...state.branches, [parentId]: branch },
});

/** The same comments with one's reply count changed, wherever that comment is listed. */
function bumpCount(state: ThreadState, commentId: string, by: number): ThreadState {
  let changed = false;
  const branches: Record<string, Branch> = {};
  for (const [parentId, branch] of Object.entries(state.branches)) {
    if (branch.items.some((c) => commentKey(c) === commentId)) {
      changed = true;
      branches[parentId] = {
        ...branch,
        items: branch.items.map((c) =>
          commentKey(c) === commentId ? { ...c, NoOfComment: Math.max(0, (c.NoOfComment ?? 0) + by) } : c
        ),
      };
    } else {
      branches[parentId] = branch;
    }
  }
  return changed ? { ...state, branches } : state;
}

export function threadReducer(state: ThreadState, action: ThreadAction): ThreadState {
  switch (action.type) {
    case "reset":
      return initialThread(action.rootId);

    case "loading": {
      const branch = branchOf(state, action.parentId);
      return withBranch(state, action.parentId, { ...branch, loading: true, started: true, error: null });
    }

    case "page": {
      const branch = branchOf(state, action.parentId);
      const seen = new Set(branch.items.map(commentKey));
      const fresh = action.comments.filter((c) => !seen.has(commentKey(c)));
      return withBranch(state, action.parentId, {
        ...branch,
        items: [...branch.items, ...fresh],
        skip: branch.skip + action.comments.length,
        hasMore: action.hasMore && action.comments.length > 0,
        loading: false,
        started: true,
        error: null,
      });
    }

    case "failed": {
      const branch = branchOf(state, action.parentId);
      return withBranch(state, action.parentId, {
        ...branch,
        loading: false,
        started: true,
        hasMore: false,
        error: action.error,
      });
    }

    case "live": {
      const comment = action.comment;
      const parentId = comment.ParentId;
      const key = commentKey(comment);
      const branch = state.branches[parentId];
      if (branch?.items.some((c) => commentKey(c) === key)) return state; // already here (your own echo)

      if (parentId === state.rootId) {
        const next = withBranch(state, parentId, { ...branchOf(state, parentId), items: [comment, ...(branch?.items ?? [])] });
        return { ...next, added: state.added + 1 };
      }

      // A reply under a comment: shown when that comment's replies are all here, else it comes with a page.
      const counted = bumpCount(state, parentId, 1);
      if (branch && branch.started && !branch.hasMore) {
        return withBranch(counted, parentId, { ...branch, items: [...branch.items, comment] });
      }
      return counted;
    }

    case "open":
      return state.open.includes(action.commentId) ? state : { ...state, open: [...state.open, action.commentId] };

    case "toggle":
      return state.open.includes(action.commentId)
        ? { ...state, open: state.open.filter((id) => id !== action.commentId) }
        : { ...state, open: [...state.open, action.commentId] };
  }
}
