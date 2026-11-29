export type CountRow = { _id: string; count: number };
export type UserCounts = { _id: unknown; followers?: unknown; following?: unknown };
export type CountFix = { _id: unknown; followers: number; following: number; was: { followers: unknown; following: unknown } };

/**
 * Compares the counters stored on each user with what the `Followers` collection says. `followedBy`
 * and `followingOf` are the real counts per user id (users with none are absent).
 */
export function planFollowCounts(users: UserCounts[], followedBy: CountRow[], followingOf: CountRow[]): CountFix[] {
  const followers = new Map(followedBy.map((r) => [r._id, r.count]));
  const following = new Map(followingOf.map((r) => [r._id, r.count]));
  const fixes: CountFix[] = [];
  for (const user of users) {
    const id = String(user._id);
    const actual = { followers: followers.get(id) ?? 0, following: following.get(id) ?? 0 };
    if (user.followers !== actual.followers || user.following !== actual.following) {
      fixes.push({ _id: user._id, ...actual, was: { followers: user.followers, following: user.following } });
    }
  }
  return fixes;
}
