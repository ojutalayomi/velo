/* eslint-disable @next/next/no-img-element */
"use client";

import {
  ArrowLeft,
  Cake,
  Check,
  Clock,
  Link as LinkIcon,
  Loader2,
  MapPin,
  MessageCircle,
  Plus,
  Users,
} from "lucide-react";
import NextLink from "next/link";
import { useEffect, useRef, useState } from "react";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Statuser } from "@/components/VerificationComponent";
import { VerifiedBadge } from "@/components/VerifiedBadge";
import { UserData } from "@/lib/types/user";
import { cn } from "@/lib/utils";
import { verifiedLabel } from "@/lib/verificationRules";
import { formatNo, timeFormatter } from "@/templates/PostProps";

import ProfileMenu from "./ProfileMenu";

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

type ActionsProps = Pick<
  Props,
  "profileData" | "isOwnProfile" | "canMessage" | "followBusy" | "onMessage" | "onEdit" | "onFollow"
> & {
  /** The smaller set shown in the sticky bar: Message becomes an icon so the name keeps some room. */
  compact?: boolean;
};

/** Menu, Message, and Edit profile or Follow: shown beside the avatar and again in the sticky bar. */
function ProfileActions({
  profileData,
  isOwnProfile,
  canMessage,
  followBusy,
  onMessage,
  onEdit,
  onFollow,
  compact = false,
}: ActionsProps) {
  const height = compact ? "h-8" : "h-9";
  return (
    <div className="flex items-center gap-2">
      <ProfileMenu username={profileData.username} profileId={profileData._id as unknown as string} />
      {canMessage &&
        (compact ? (
          <Button
            variant="outline"
            aria-label="Message"
            onClick={onMessage}
            className="size-8 rounded-full p-0"
          >
            <MessageCircle />
          </Button>
        ) : (
          <Button variant="outline" onClick={onMessage} className="h-9 rounded-full px-4">
            Message
          </Button>
        ))}
      {isOwnProfile ? (
        <Button variant="outline" onClick={onEdit} className={cn(height, "rounded-full px-4")}>
          Edit profile
        </Button>
      ) : (
        <Button
          onClick={() => onFollow(!(profileData.isFollowing || profileData.isRequested))}
          disabled={followBusy}
          variant={profileData.isFollowing || profileData.isRequested ? "outline" : "default"}
          className={cn(
            height,
            "rounded-full px-4",
            !(profileData.isFollowing || profileData.isRequested) && "bg-brand text-white hover:bg-brand/90"
          )}
        >
          {followBusy ? <Loader2 className="animate-spin" /> : profileData.isFollowing ? <Check /> : profileData.isRequested ? <Clock /> : <Plus />}
          {followBusy ? "Loading..." : profileData.isFollowing ? "Following" : profileData.isRequested ? "Requested" : "Follow"}
        </Button>
      )}
    </div>
  );
}

type Props = {
  profileData: UserData;
  isOwnProfile: boolean;
  /** Messaging is offered on other people's public profiles. */
  canMessage: boolean;
  postCount: number;
  followBusy: boolean;
  onBack: () => void;
  onMessage: () => void;
  onEdit: () => void;
  onFollow: (follow: boolean) => void;
  onOpenPhoto: (url?: string) => void;
};

/**
 * The top of a profile: a bar that floats over the cover and turns into a solid title bar once the
 * name has scrolled away, the cover, the avatar and actions, the name and bio, and the counts.
 * Renders as siblings (no wrapper) so the bar can stick to the page's scroll container.
 */
export default function ProfileHeader({
  profileData,
  isOwnProfile,
  canMessage,
  postCount,
  followBusy,
  onBack,
  onMessage,
  onEdit,
  onFollow,
  onOpenPhoto,
}: Props) {
  const [showTitle, setShowTitle] = useState(false);
  const nameRef = useRef<HTMLDivElement>(null);

  // The bar shows the name and post count once the name in the profile has scrolled away.
  useEffect(() => {
    const el = nameRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      ([entry]) => setShowTitle(!entry.isIntersecting && entry.boundingClientRect.top < 0),
      { threshold: 0 }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [profileData._id]);

  const displayName =
    profileData.name ||
    (profileData.firstname && profileData.lastname
      ? `${profileData.firstname} ${profileData.lastname}`
      : "OyaGist");
  const initials =
    profileData.firstname && profileData.lastname
      ? profileData.firstname[0] + profileData.lastname[0]
      : displayName.slice(0, 2);
  const label = verifiedLabel(profileData);
  const followers = profileData.followers ?? 0;
  const following = profileData.following ?? 0;
  const postsLabel = `${postCount} ${plural(postCount, "post", "posts")}`;

  return (
    <>
      <div
        className={cn(
          "sticky top-0 z-2 -mb-14 flex h-14 w-full items-center gap-3 px-3 transition-colors duration-200",
          showTitle && "border-b bg-white/80 backdrop-blur-lg dark:border-zinc-800 dark:bg-black/70"
        )}
      >
        <button
          type="button"
          aria-label="Back"
          onClick={onBack}
          className={cn(
            "flex size-9 items-center justify-center rounded-full transition-colors",
            showTitle
              ? "text-gray-700 hover:bg-gray-100 dark:text-gray-100 dark:hover:bg-zinc-800"
              : "bg-black/45 text-white backdrop-blur-sm hover:bg-black/60"
          )}
        >
          <ArrowLeft className="size-5" />
        </button>
        <div
          aria-hidden={!showTitle}
          className={cn(
            "min-w-0 flex-1 transition-opacity duration-200",
            showTitle ? "opacity-100" : "pointer-events-none opacity-0"
          )}
        >
          <p className="flex items-center gap-1 font-semibold">
            <span className="truncate">{displayName}</span>
            {profileData.verified && <Statuser userId={profileData._id} className="size-4 shrink-0" />}
          </p>
          <p className="text-xs text-gray-600 dark:text-gray-400">{postsLabel}</p>
        </div>
        {/* The same actions follow you down the page, so Follow is always in reach. */}
        {showTitle && (
          <ProfileActions
            compact
            profileData={profileData}
            isOwnProfile={isOwnProfile}
            canMessage={canMessage}
            followBusy={followBusy}
            onMessage={onMessage}
            onEdit={onEdit}
            onFollow={onFollow}
          />
        )}
      </div>

      {/* Cover: shorter than before, and a brand-tinted gradient when there is no photo. */}
      <div className="relative h-36 w-full overflow-hidden bg-linear-to-br from-brand/35 via-brand/15 to-transparent sm:h-44">
      {!profileData.coverPhoto && (
        <div className="flex items-center justify-center h-full w-full">
          <img src="/logo.svg" alt="Cover placeholder" className="max-h-28" />
        </div>
      )}
        {profileData.coverPhoto && (
          <>
            <img src={profileData.coverPhoto} alt="" className="size-full object-cover" />
            <button
              type="button"
              aria-label="View cover photo"
              onClick={() => onOpenPhoto(profileData.coverPhoto)}
              className="absolute inset-0 block size-full cursor-zoom-in"
            />
          </>
        )}
      </div>

      <div className="px-4">
        {/* The avatar overlaps the cover; the actions sit beside it, under the cover. */}
        <div className="flex items-end justify-between gap-3">
          <button
            type="button"
            aria-label="View profile photo"
            disabled={!profileData.displayPicture}
            onClick={() => onOpenPhoto(profileData.displayPicture)}
            className="-mt-12 block size-24 shrink-0 overflow-hidden rounded-full border-4 border-white bg-white enabled:cursor-zoom-in dark:border-black dark:bg-black"
          >
            <Avatar className="size-full">
              <AvatarImage className="size-full" src={profileData.displayPicture} />
              <AvatarFallback className="size-full text-2xl capitalize">{initials}</AvatarFallback>
            </Avatar>
          </button>

          <div className="pt-3">
            <ProfileActions
              profileData={profileData}
              isOwnProfile={isOwnProfile}
              canMessage={canMessage}
              followBusy={followBusy}
              onMessage={onMessage}
              onEdit={onEdit}
              onFollow={onFollow}
            />
          </div>
        </div>

        <div className="pt-3">
          <div ref={nameRef}>
            <div className="flex items-center gap-1">
              <h1 className="truncate text-xl font-bold dark:text-white">{profileData.name}</h1>
              {profileData.verified && <VerifiedBadge userId={String(profileData._id)} name={displayName} className="size-4 shrink-0" />}
              {label && (
                <span className="ml-1 shrink-0 rounded-full bg-brand/10 px-2 py-0.5 text-xs font-medium text-brand">
                  {label}
                </span>
              )}
            </div>
            <p className="text-sm text-gray-600 dark:text-gray-400">@{profileData.username}</p>
          </div>

          {profileData.affiliation && (
            <NextLink
              href={`/${profileData.affiliation.username}`}
              className="mt-1.5 flex w-fit max-w-full items-center gap-1.5 text-sm hover:underline dark:text-gray-200"
            >
              <Avatar className="size-5 rounded-md">
                <AvatarImage src={profileData.affiliation.displayPicture} alt="" />
                <AvatarFallback className="rounded-md text-[10px]">{profileData.affiliation.name.charAt(0)}</AvatarFallback>
              </Avatar>
              <span className="truncate">
                Affiliated with <span className="font-medium">{profileData.affiliation.name}</span>
              </span>
            </NextLink>
          )}
          {!!profileData.affiliateCount && (
            <NextLink
              href={`/${profileData.username}/affiliates`}
              className="mt-1.5 flex w-fit items-center gap-1.5 text-sm hover:underline dark:text-gray-200"
            >
              <Users className="size-4" />
              {formatNo(profileData.affiliateCount)} {plural(profileData.affiliateCount, "affiliate", "affiliates")}
            </NextLink>
          )}

          {profileData.bio && (
            <p className="mt-2 whitespace-pre-wrap text-[15px] leading-relaxed text-gray-800 dark:text-gray-200">
              {profileData.bio}
            </p>
          )}

          {(profileData.location || profileData.dob || profileData.website) && (
            <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-gray-600 dark:text-gray-400">
              {profileData.location && (
                <span className="flex items-center gap-1">
                  <MapPin className="size-4" /> {profileData.location}
                </span>
              )}
              {profileData.dob && (
                <span className="flex items-center gap-1">
                  <Cake className="size-4" />
                  {timeFormatter(new Date(profileData.dob).toISOString(), isOwnProfile, false)}
                </span>
              )}
              {profileData.website && (
                <span className="flex min-w-0 items-center gap-1">
                  <LinkIcon className="size-4 shrink-0" />
                  <a
                    href={profileData.website}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="truncate text-brand hover:underline"
                  >
                    {profileData.website.replace(/^https?:\/\//, "")}
                  </a>
                </span>
              )}
            </div>
          )}
        </div>

        {/* Counts, in the same pill style as the tabs below. */}
        <div className="mt-4 grid grid-cols-3 gap-2 text-center">
          <NextLink
            href={`/${profileData.username}/connections?tab=followers`}
            aria-label={`${followers} ${plural(followers, "follower", "followers")}`}
            className="rounded-xl py-1.5 shadow-bar transition-colors hover:bg-gray-100 dark:shadow-bar-dark dark:hover:bg-zinc-900"
          >
            <span className="block font-semibold tabular-nums dark:text-white">{formatNo(followers)}</span>
            <span className="block text-xs text-gray-600 dark:text-gray-400">
              {plural(followers, "Follower", "Followers")}
            </span>
          </NextLink>
          <NextLink
            href={`/${profileData.username}/connections?tab=following`}
            aria-label={`${following} following`}
            className="rounded-xl py-1.5 shadow-bar transition-colors hover:bg-gray-100 dark:shadow-bar-dark dark:hover:bg-zinc-900"
          >
            <span className="block font-semibold tabular-nums dark:text-white">{formatNo(following)}</span>
            <span className="block text-xs text-gray-600 dark:text-gray-400">Following</span>
          </NextLink>
          <div
            aria-label={postsLabel}
            className="rounded-xl py-1.5 shadow-bar dark:shadow-bar-dark"
          >
            <span className="block font-semibold tabular-nums dark:text-white">{formatNo(postCount)}</span>
            <span className="block text-xs text-gray-600 dark:text-gray-400">
              {plural(postCount, "Post", "Posts")}
            </span>
          </div>
        </div>
      </div>
    </>
  );
}
