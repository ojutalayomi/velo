/** A tiny in-memory `Users` collection: equality filters, `$gt`, and `$set`/`$unset`/`$inc` updates. */

export type FakeUser = Record<string, unknown> & { _id: unknown };

const matches = (doc: Record<string, unknown>, filter: Record<string, unknown>, caseless = false) =>
  Object.entries(filter).every(([key, want]) => {
    const have = doc[key];
    if (want && typeof want === "object" && "$gt" in (want as object)) {
      return typeof have === "number" && have > (want as { $gt: number }).$gt;
    }
    if (want && typeof want === "object" && !("equals" in (want as object)) && !(want as { _bsontype?: string })._bsontype) {
      return false; // an operator we do not model must never match by accident
    }
    if (caseless && typeof have === "string" && typeof want === "string") return have.toLowerCase() === want.toLowerCase();
    return String(have) === String(want) && have !== undefined;
  });

function apply(doc: Record<string, unknown>, update: Record<string, Record<string, unknown>>) {
  Object.assign(doc, update.$set ?? {});
  for (const key of Object.keys(update.$unset ?? {})) delete doc[key];
  for (const [key, by] of Object.entries(update.$inc ?? {})) doc[key] = ((doc[key] as number) ?? 0) + (by as number);
}

export function createFakeUsers(initial: FakeUser[] = []) {
  const docs: FakeUser[] = initial.map((u) => ({ ...u }));
  const queries: Record<string, unknown>[] = [];
  const collection = {
    findOne: jest.fn(async (filter: Record<string, unknown>, options?: { collation?: unknown }) => {
      queries.push(filter);
      return docs.find((d) => matches(d, filter, !!options?.collation)) ?? null;
    }),
    updateOne: jest.fn(async (filter: Record<string, unknown>, update: Record<string, Record<string, unknown>>) => {
      const doc = docs.find((d) => matches(d, filter));
      if (doc) apply(doc, update);
      return { matchedCount: doc ? 1 : 0, modifiedCount: doc ? 1 : 0 };
    }),
    deleteOne: jest.fn(async (filter: Record<string, unknown>) => {
      const i = docs.findIndex((d) => matches(d, filter));
      if (i >= 0) docs.splice(i, 1);
      return { deletedCount: i >= 0 ? 1 : 0 };
    }),
    findOneAndUpdate: jest.fn(async (filter: Record<string, unknown>, update: Record<string, Record<string, unknown>>) => {
      const doc = docs.find((d) => matches(d, filter));
      if (!doc) return null;
      apply(doc, update);
      return doc;
    }),
  };
  return { docs, collection, queries };
}
