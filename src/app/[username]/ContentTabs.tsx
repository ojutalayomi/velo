import {
  MessageSquare,
  Share2,
  BookmarkPlus,
  Image,
  FileText,
  LockKeyhole,
  Users,
  type LucideIcon,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { JSX, useEffect, useMemo, useRef, useState } from "react";
import { useSelector } from "react-redux";
import type SwiperCore from "swiper";
import { Swiper, SwiperSlide } from "swiper/react";
import "swiper/css";

import { AffiliateList } from "@/components/AffiliateList";
import PostCard from "@/components/PostCard";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ClientPostSchema } from "@/lib/types/type";
import { UserData } from "@/lib/types/user";
import { RootState } from "@/redux/store";
import { cn } from "@/lib/utils";
import ThreadsSlide from "@/templates/ThreadSlides";

type ID = "comment" | "post" | "share" | "media" | "bookmark" | "affiliate";
// Tab sections
const tabs: { id: ID; label: string; icon: LucideIcon }[] = [
  { id: "post", label: "Posts", icon: FileText },
  // Verified organizations only.
  { id: "affiliate", label: "Affiliates", icon: Users },
  { id: "share", label: "Shares", icon: Share2 },
  { id: "comment", label: "Comments", icon: MessageSquare },
  { id: "bookmark", label: "Bookmarks", icon: BookmarkPlus },
  { id: "media", label: "Media", icon: Image },
];

export default function ContentSection({
  profileData,
  posts,
  postsHasMore,
  onLoadMorePosts,
  postsLoadingMore,
}: {
  profileData: UserData;
  posts: ClientPostSchema[];
  postsHasMore?: boolean;
  onLoadMorePosts?: () => void | Promise<void>;
  postsLoadingMore?: boolean;
}) {
  const userdata = useSelector((state: RootState) => state.user.userdata);
  const [swiper, setSwiper] = useState<SwiperCore | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  // The list is fetched the first time its tab is opened.
  const [affiliatesOpened, setAffiliatesOpened] = useState(false);
  const router = useRouter();

  // Swiper measures a page when it is opened. The affiliates arrive (and are searched) after that, so
  // it has to measure again or the end of the list is cut off.
  const affiliatesRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = affiliatesRef.current;
    if (!affiliatesOpened || !swiper || !el || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      if (!swiper.destroyed) swiper.updateAutoHeight();
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [affiliatesOpened, swiper]);

  // Private tabs are removed on other users' profiles.
  const isOwnProfile = userdata._id === profileData._id?.toString();
  const isOrganization = profileData.verified === true && profileData.verifiedKind === "organization";
  const visibleTabs = useMemo(
    () =>
      tabs.filter((tab) =>
        tab.id === "affiliate" ? isOrganization : isOwnProfile || !["bookmark", "share", "comment"].includes(tab.id)
      ),
    [isOwnProfile, isOrganization]
  );

  const filterPosts = (type: ID) => {
    switch (type) {
      case "media":
        return posts.filter((post) => post.Image && post.Image.length > 0);
      case "bookmark":
        return posts.filter((post) => post.Bookmarked === true);
      case "share":
        return posts.filter((post) => post.Type === "quote" || post.Type === "repost");
      default:
        return posts.filter((post) => post.Type === type);
    }
  };

  // A private account shows its posts only to the people it approved.
  if (profileData.canViewContent === false) {
    return (
      <div className="mt-3 flex w-full flex-col items-center gap-2 border-t px-6 py-14 text-center dark:text-slate-200">
        <LockKeyhole className="size-8 text-gray-500" aria-hidden />
        <p className="text-base font-semibold">This account is private</p>
        <p className="max-w-xs text-sm text-gray-600 dark:text-gray-400">
          Follow this account to see their posts. They will need to approve your request.
        </p>
      </div>
    );
  }

  return (
    <div className="mt-3 w-full">
      {/* Tabs: same pill style as the chat list */}
      <div role="tablist" className="flex items-center gap-2 border-y px-3 py-2 sticky top-[52.5px] z-2 bg-white/80 dark:bg-black/70 dark:text-slate-200">
        {visibleTabs.map((tab, index) => {
          const active = index === activeIndex;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              aria-label={tab.label}
              onClick={() => swiper?.slideTo(index)}
              className={cn(
                "flex h-8 min-w-0 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-full px-1 shadow-bar dark:shadow-bar-dark",
                // With five tabs the active one needs room for its label; the others are icon-only.
                active && "bg-brand text-white",
                active && visibleTabs.length > 3 && "flex-[3]"
              )}
            >
              <tab.icon className="size-4 shrink-0" />
              {/* Named even when closed, where there is room: it is how people check who belongs. */}
              {(active || (tab.id === "affiliate" && visibleTabs.length <= 3)) && <span className="truncate text-sm">{tab.label}</span>}
            </button>
          );
        })}
      </div>

      {/* Every tab's page is rendered, so a partial swipe shows the next one instead of a blank. */}
      <Swiper
        onSwiper={setSwiper}
        onSlideChange={(s) => {
          setActiveIndex(s.activeIndex);
          if (visibleTabs[s.activeIndex]?.id === "affiliate") setAffiliatesOpened(true);
        }}
        slidesPerView={1}
        spaceBetween={10}
        autoHeight
        observer
        observeParents
        observeSlideChildren
        className="w-full"
      >
        {visibleTabs.map((tab) => {
          if (tab.id === "affiliate") {
            return (
              <SwiperSlide key={tab.id} data-label={tab.label}>
                <div role="tabpanel" ref={affiliatesRef}>
                  {affiliatesOpened && <AffiliateList username={profileData.username} name={profileData.name} />}
                  {affiliatesOpened && isOwnProfile && (
                    <div className="flex justify-center pb-8">
                      <Button type="button" variant="outline" onClick={() => router.push("/account/affiliation")}>
                        Manage affiliates
                      </Button>
                    </div>
                  )}
                </div>
              </SwiperSlide>
            );
          }
          const filteredPosts = filterPosts(tab.id);
          const isMediaGrid = tab.id === "media" && filteredPosts.length > 0;
          return (
            <SwiperSlide key={tab.id} data-label={tab.label}>
              <div
                role="tabpanel"
                className={cn(isMediaGrid && "grid grid-cols-3 gap-1 p-1 lg:grid-cols-4")}
              >
                {filteredPosts.length === 0 && (
                  <EmptyStateCard
                    postType={tab.id}
                    {...(isOwnProfile ? { onAction: () => router.push("/compose/post") } : {})}
                  />
                )}
                {filteredPosts.map((post, index) =>
                  tab.id === "media" ? (
                    <ThreadsSlide
                      className="aspect-square"
                      postData={post}
                      isLink
                      fill
                      key={`${post._id}-${index}`}
                    />
                  ) : (
                    <PostCard postData={post} key={`${post._id}-${index}`} />
                  )
                )}
              </div>
            </SwiperSlide>
          );
        })}
      </Swiper>
      {postsHasMore && onLoadMorePosts && visibleTabs[activeIndex]?.id !== "affiliate" ? (
        <div className="flex justify-center pb-8 pt-2">
          <Button
            type="button"
            variant="outline"
            disabled={postsLoadingMore}
            onClick={() => void onLoadMorePosts()}
          >
            {postsLoadingMore ? "Loading…" : "Load more posts"}
          </Button>
        </div>
      ) : null}
    </div>
  );
}

type EmptyStateProps = {
  postType: string;
  onAction?: () => void;
};

export const EmptyStateCard = ({ postType, onAction }: EmptyStateProps) => {
  const icons: Record<string, JSX.Element> = {
    comment: <MessageSquare className="size-8 text-muted-foreground" />,
    post: <FileText className="size-8 text-muted-foreground" />,
    share: <Share2 className="size-8 text-muted-foreground" />,
    bookmark: <BookmarkPlus className="size-8 text-muted-foreground" />,
    media: <Image className="size-8 text-muted-foreground" />,
  };

  return (
    <Card className="flex flex-col items-center justify-center rounded-none border-0 bg-transparent p-6 text-center">
      <CardHeader className="items-center">
        {icons[postType] || <FileText className="size-8 text-muted-foreground" />}
        <CardTitle className="mt-4 text-lg font-semibold">
          No{" "}
          {postType === "share"
            ? "posts"
            : postType === "media"
              ? "media"
              : postType === "bookmark"
                ? "bookmarks"
                : postType === "comment"
                  ? "comments"
                  : "posts"}{" "}
          available
        </CardTitle>
      </CardHeader>
      <CardContent>
        {onAction && (
          <p className="text-sm text-muted-foreground">
            You can{" "}
            {postType === "media"
              ? "upload a media"
              : postType === "share"
                ? "share a post"
                : postType === "bookmark"
                  ? "bookmark a post"
                  : "create a post"}{" "}
            now to get started.
          </p>
        )}
        {onAction && (postType === "post" || postType === "media") && (
          <Button className="mt-4" onClick={onAction}>
            {postType === "media" ? "Upload a media" : "Create a post"}
          </Button>
        )}
      </CardContent>
    </Card>
  );
};
