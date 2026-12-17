"use client";
import { notFound, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { useSelector } from "react-redux";
import { toast } from "@/lib/toast";

import { useSocket } from "@/app/providers/SocketProvider";
import { MediaViewer } from "@/components/chat/MediaViewer";
import { useNavigateWithHistory } from "@/hooks/useNavigateWithHistory";
import type { PaginationMeta } from "@/lib/apiPagination";
import { submitFollowUpdate } from "@/lib/followApi";
import { countsAsPost, onPostRemoved, onPostRestored } from "@/lib/postEvents";
import { Attachment, ClientPostSchema } from "@/lib/types/type";
import { UserData } from "@/lib/types/user";
import { RootState } from "@/redux/store";

import ContentSection from "./ContentTabs";
import ProfileHeader from "./ProfileHeader";
import { useUser } from "../providers/UserProvider";

function postDedupeKey(p: ClientPostSchema) {
  return String(p.PostID ?? p._id);
}

export default function Profile({
  profileData: pd,
  profilePostCards,
  postsPagination: initialPagination,
}: {
  profileData: UserData;
  profilePostCards: ClientPostSchema[];
  postsPagination: PaginationMeta;
}) {
  const router = useRouter();
  const { userdata } = useUser();
  const socket = useSocket();
  const navigate = useNavigateWithHistory();
  const { conversations } = useSelector((state: RootState) => state.chat);
  const [isLoading, setIsLoading] = useState(false);
  const [profileData, setProfileData] = useState(pd);
  const [postCards, setPostCards] = useState(profilePostCards);
  const [postsPagination, setPostsPagination] = useState(initialPagination);
  const [postsLoadingMore, setPostsLoadingMore] = useState(false);
  // The server's total, kept in step as posts are added and removed while the page is open.
  const [postTotal, setPostTotal] = useState(pd.postCount);
  const postCardsRef = useRef(postCards);
  useEffect(() => {
    postCardsRef.current = postCards;
  }, [postCards]);
  const [viewerIndex, setViewerIndex] = useState<number | null>(null);

  const findDm = useCallback(
    (otherId: string) =>
      conversations.find(
        (convo) =>
          convo.type === "DM" && convo.participants.length === 2 && convo.participants.includes(otherId)
      ),
    [conversations]
  );

  const openMessage = useCallback(() => {
    const otherId = String(profileData._id);
    const existingConvo = findDm(otherId);
    if (existingConvo) {
      router.push(`/chats/${existingConvo.id}`);
    } else {
      router.push(`/chats/new?otherId=${otherId}`);
    }
  }, [findDm, profileData._id, router]);

  const viewedProfileKey = `${pd._id}:${pd.username ?? ""}`;

  // A private account's profile and posts depend on whether I follow it. When that changes (a
  // request was approved, or I stopped following) read both again instead of guessing.
  const refreshAccess = useCallback(async () => {
    const uname = pd.username;
    if (!uname) return;
    const name = encodeURIComponent(uname);
    try {
      const [profileRes, postsRes] = await Promise.all([
        fetch(`/api/users/${name}`, { credentials: "include" }),
        fetch(`/api/posts/${name}?skip=0&limit=${initialPagination.limit}`, { credentials: "include" }),
      ]);
      if (profileRes.ok) {
        const fresh = (await profileRes.json()) as UserData;
        setProfileData((prev) => ({
          ...prev,
          bio: fresh.bio,
          coverPhoto: fresh.coverPhoto,
          website: fresh.website,
          location: fresh.location,
          dob: fresh.dob,
          followers: fresh.followers ?? prev.followers,
          isFollowing: fresh.isFollowing === true,
          isRequested: fresh.isRequested === true,
          canViewContent: fresh.canViewContent,
          canMessage: fresh.canMessage,
        }));
        setPostTotal((fresh as { postCount?: number }).postCount);
      }
      if (postsRes.ok) {
        const body = (await postsRes.json()) as { data?: ClientPostSchema[]; pagination?: PaginationMeta };
        setPostCards(body.data ?? []);
        if (body.pagination) setPostsPagination(body.pagination);
      }
    } catch (error) {
      console.error("Could not refresh the profile", error);
    }
  }, [pd.username, initialPagination.limit]);

  // Take a post off this profile and lower the total if it was one the total counts. `type` is
  // used when the post isn't in the loaded list, which is the only way to know what it was.
  const removeCard = useCallback((postId: string, type?: string) => {
    const card = postCardsRef.current.find((p) => p.PostID === postId);
    const kind = card?.Type ?? type;
    if (card) setPostCards((prev) => prev.filter((p) => p.PostID !== postId));
    if (countsAsPost(kind) && (card || type)) {
      setPostTotal((n) => (n === undefined ? n : Math.max(0, n - 1)));
    }
  }, []);
  const onDeleted = useCallback(
    (data: { postId: string; type?: string }) => removeCard(data.postId, data.type),
    [removeCard]
  );

  // Deleting your own post (the server doesn't echo it back to you) and a delete that failed.
  useEffect(() => {
    const offRemoved = onPostRemoved(({ postId, type }) => removeCard(postId, type));
    const offRestored = onPostRestored((post) => {
      if (String(post.UserId) !== String(pd._id)) return;
      if (postCardsRef.current.some((p) => postDedupeKey(p) === postDedupeKey(post))) return;
      setPostCards((prev) =>
        [...prev, post].sort((a, b) => +new Date(b.TimeOfPost) - +new Date(a.TimeOfPost))
      );
      if (countsAsPost(post.Type)) setPostTotal((n) => (n === undefined ? n : n + 1));
    });
    return () => {
      offRemoved();
      offRestored();
    };
  }, [pd._id, removeCard]);

  useEffect(() => {
    if (!socket) return;

    const handleFollowNotification = (data: {
      followedDetails: UserData;
      followerDetails: UserData;
      following?: boolean;
      timestamp?: string;
    }) => {
      const followedId = data.followedDetails._id;
      const followerId = data.followerDetails._id;
      const me = userdata._id;
      const relationshipActive =
        typeof data.following === "boolean"
          ? data.following
          : Boolean(data.followedDetails.isFollowing);

      // Both followed and follower can receive this; only update UI when it matches this page / role.
      setProfileData((prev) => {
        if (prev._id !== followedId) return prev;
        return {
          ...prev,
          ...(data.followedDetails.followers != null
            ? { followers: data.followedDetails.followers }
            : {}),
          // Follow button is “do I follow this profile?” — only the follower cares.
          ...(followerId === me ? { isFollowing: relationshipActive } : {}),
        };
      });

      if (followerId === me && followedId === pd._id && pd.isPrivate) {
        void refreshAccess();
      }

      if (followerId === me) {
        setPostCards((prev) =>
          prev.map((post) =>
            post.UserId === followedId ? { ...post, IsFollowing: relationshipActive } : post
          )
        );
      }

      if (followedId === me) {
        toast(
          relationshipActive
            ? `${data.followerDetails.username} started following you`
            : `${data.followerDetails.username} unfollowed you`
        );
      }
    };

    socket.on("followNotification", handleFollowNotification);
    socket.on("deletePost", onDeleted);
    socket.on(
      "updatePost",
      (data: {
        excludeUserId: string;
        postId: string;
        update: Partial<ClientPostSchema>;
        type: string;
      }) => {
        console.info(data);
        setPostCards((prev) => {
          return prev.map((p) => (p.PostID === data.postId ? { ...p, ...data.update } : p));
        });
      }
    );
    const onNew = (data: { excludeUser: string; blog: ClientPostSchema }) => {
      // Only this profile's own items belong in its list (the event goes to everyone).
      if (String(data.blog?.UserId) !== String(pd._id)) return;
      if (postCardsRef.current.some((p) => postDedupeKey(p) === postDedupeKey(data.blog))) return;
      setPostCards((prev) => [data.blog, ...prev]);
      if (countsAsPost(data.blog.Type)) setPostTotal((n) => (n === undefined ? n : n + 1));
    };
    socket.on("newPost", onNew);

    return () => {
      socket.off("followNotification", handleFollowNotification);
      socket.off("deletePost", onDeleted);
      socket.off("newPost", onNew);
    };
  }, [socket, userdata._id, viewedProfileKey, pd._id, pd.isPrivate, onDeleted, refreshAccess]);

  if (!profileData || !profileData._id) {
    notFound();
  }

  const handleFollow = async (follow: boolean) => {
    // Prevent duplicate requests
    if (isLoading) return;

    // Save state before optimistic update for potential revert
    const profileId = profileData._id;
    const previousState = profileData.isFollowing ?? false;
    const previousRequested = profileData.isRequested ?? false;
    const previousFollowers = profileData.followers;
    // Following a private account is a request, so the page can't claim "Following" before the answer.
    const needsApproval = follow && !!profileData.isPrivate && !previousState;

    const revert = () => {
      setProfileData((prev) => ({
        ...prev,
        isFollowing: previousState,
        isRequested: previousRequested,
        followers: previousFollowers,
      }));
      setPostCards((prev) =>
        prev.map((post) => (post.UserId === profileId ? { ...post, IsFollowing: previousState } : post))
      );
    };

    try {
      setIsLoading(true);

      // Optimistic update
      if (needsApproval) {
        // Wait for the server: it decides whether this was a follow or a request.
      } else if (follow) {
        setProfileData((prev) => ({
          ...prev,
          isFollowing: true,
          followers: typeof prev.followers === "number" ? prev.followers + 1 : prev.followers,
        }));
        setPostCards((prev) =>
          prev.map((post) => (post.UserId === profileId ? { ...post, IsFollowing: true } : post))
        );
      } else if (previousRequested) {
        setProfileData((prev) => ({ ...prev, isRequested: false }));
      } else {
        setProfileData((prev) => ({
          ...prev,
          isFollowing: false,
          followers:
            typeof prev.followers === "number" && prev.followers > 0
              ? prev.followers - 1
              : prev.followers,
        }));
        setPostCards((prev) =>
          prev.map((post) => (post.UserId === profileId ? { ...post, IsFollowing: false } : post))
        );
      }

      const res = await submitFollowUpdate({
        followerId: String(userdata._id),
        followedId: String(profileData._id),
        follow,
      });

      if (!res.ok) {
        // Revert optimistic update on error
        revert();
        const data = await res.json().catch(() => ({ message: "Failed to update follow status" }));
        toast.error(data.message || "Something went wrong");
        return;
      }

      const body = await res.json().catch(() => ({}));
      if (body?.requested) {
        setProfileData((prev) => ({ ...prev, isFollowing: false, isRequested: true }));
        toast.success("Follow request sent", {
          description: `${profileData.username} will need to approve it.`,
        });
      } else if (body?.cancelled) {
        setProfileData((prev) => ({ ...prev, isRequested: false }));
      } else if (!follow && profileData.isPrivate) {
        // No longer following a private account: its posts are no longer mine to see.
        void refreshAccess();
      } else if (needsApproval) {
        // Followed after all (the account went public meanwhile).
        setProfileData((prev) => ({
          ...prev,
          isFollowing: true,
          isRequested: false,
          followers: typeof prev.followers === "number" ? prev.followers + 1 : prev.followers,
        }));
      }
    } catch (error) {
      // Revert on network error
      revert();
      console.error(error);
      toast.error("Error", {
        description: "Failed to follow user",
      });
    } finally {
      setIsLoading(false);
    }
  };

  const loadMoreProfilePosts = useCallback(async () => {
    const uname = profileData.username;
    if (!uname || !postsPagination.hasMore || postsLoadingMore) return;
    setPostsLoadingMore(true);
    try {
      const nextSkip = postsPagination.skip + postsPagination.limit;
      const res = await fetch(
        `/api/posts/${encodeURIComponent(uname)}?skip=${nextSkip}&limit=${postsPagination.limit}`,
        { credentials: "include" }
      );
      if (!res.ok) return;
      const body = (await res.json()) as {
        data?: ClientPostSchema[];
        pagination?: PaginationMeta;
      };
      const chunk = body.data ?? [];
      const nextPage = body.pagination ?? postsPagination;
      setPostCards((prev) => {
        const seen = new Set(prev.map(postDedupeKey));
        const extra = chunk.filter((c) => !seen.has(postDedupeKey(c)));
        return [...prev, ...extra];
      });
      setPostsPagination(nextPage);
    } finally {
      setPostsLoadingMore(false);
    }
  }, [profileData.username, postsLoadingMore, postsPagination]);

  // The server's total; the loaded cards can only raise it (a post made just now).
  const loadedPosts = postCards.filter((post) => countsAsPost(post.Type)).length;
  const postCount = Math.max(postTotal ?? 0, loadedPosts);

  // Profile photo and cover, in one viewer you can swipe between.
  const photos: (Attachment & { label: string })[] = [
    { label: "Profile photo", url: profileData.displayPicture, name: `${profileData.username}-profile` },
    { label: "Cover photo", url: profileData.coverPhoto, name: `${profileData.username}-cover` },
  ]
    .filter((p) => !!p.url)
    .map((p) => ({ ...p, key: p.url as string, type: "image/jpeg" }));
  const openPhoto = (url?: string) => {
    const i = photos.findIndex((p) => p.url === url);
    if (i >= 0) setViewerIndex(i);
  };

  const isOwnProfile = profileData._id === userdata._id;

  return (
    <div className="h-screen max-h-screen w-full overflow-auto">
      <ProfileHeader
        profileData={profileData}
        isOwnProfile={isOwnProfile}
        canMessage={
          !isOwnProfile &&
          // A private account is messaged by the people the server lets in, or in a chat that exists.
          (!profileData.isPrivate ||
            profileData.isFollowing === true ||
            profileData.canMessage === true ||
            !!findDm(String(profileData._id)))
        }
        postCount={postCount}
        followBusy={isLoading}
        onBack={() => navigate()}
        onMessage={openMessage}
        onEdit={() => router.push(`/${profileData.username}/edit`)}
        onFollow={handleFollow}
        onOpenPhoto={openPhoto}
      />
      <ContentSection
        profileData={profileData}
        posts={postCards}
        postsHasMore={postsPagination.hasMore}
        onLoadMorePosts={loadMoreProfilePosts}
        postsLoadingMore={postsLoadingMore}
      />
      {photos.length > 0 && (
        <MediaViewer
          files={photos}
          open={viewerIndex !== null}
          index={viewerIndex ?? 0}
          onOpenChange={(open) => !open && setViewerIndex(null)}
        />
      )}
    </div>
  );
}
