import type { ClientPostSchema } from "@/lib/types/type";

/**
 * A post that was just tapped, kept so its own page can show it at once instead of a skeleton while
 * it asks the server for the current copy. In memory only.
 */
const LIMIT = 30;
const posts = new Map<string, ClientPostSchema>();

export function handOffPost(post: ClientPostSchema) {
  posts.delete(post.PostID);
  posts.set(post.PostID, post);
  if (posts.size > LIMIT) posts.delete(posts.keys().next().value!);
}

export const handedOffPost = (id: string): ClientPostSchema | undefined => posts.get(id);

export const clearHandedOffPosts = () => posts.clear();
