import type { Document, Filter, ObjectId } from "mongodb";

import { type MediaKind, mediaKindOf } from "@/lib/mediaType";

/** Every post that carries no kind yet. */
export const UNTAGGED: Filter<Document> = { MediaKind: { $exists: false } };

/** Untagged posts that have media: each needs its first link read. */
export const UNTAGGED_MEDIA: Filter<Document> = { ...UNTAGGED, "Image.0": { $exists: true } };

/** Untagged posts with no media at all: all of them are "none", settled in one server-side update. */
export const UNTAGGED_TEXT_ONLY: Filter<Document> = { ...UNTAGGED, "Image.0": { $exists: false } };

export interface KindUpdate {
  _id: ObjectId;
  MediaKind: MediaKind;
}

/**
 * The updates a page of untagged documents needs. A document whose first link is not text (so no
 * kind can be worked out) is skipped, not guessed at.
 */
export function planMediaKindUpdates(docs: readonly { _id: ObjectId; Image?: unknown }[]): {
  updates: KindUpdate[];
  skipped: number;
} {
  const updates: KindUpdate[] = [];
  let skipped = 0;
  for (const doc of docs) {
    const kind = mediaKindOf(Array.isArray(doc.Image) ? doc.Image : undefined);
    if (kind) updates.push({ _id: doc._id, MediaKind: kind });
    else skipped++;
  }
  return { updates, skipped };
}

/** One bulk operation per update, guarded so a post tagged meanwhile is never overwritten. */
export function toBulkOps(updates: readonly KindUpdate[]) {
  return updates.map((u) => ({
    updateOne: {
      filter: { _id: u._id, MediaKind: { $exists: false } },
      update: { $set: { MediaKind: u.MediaKind } },
    },
  }));
}
