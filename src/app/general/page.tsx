"use client";
import { BadgeCheck, Bell, Building2, Clapperboard, PanelBottom, HelpCircle, LockKeyhole, LogIn, LogOut, Moon, ShieldBan, UserCheck, UserRound, Users } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import React, { useEffect, useState, useSyncExternalStore } from "react";

import { useTheme } from "@/app/providers/ThemeProvider";
import { useUser } from "@/app/providers/UserProvider";
import { AccountSwitcher } from "@/components/AccountSwitcher";
import BottomBarPicker from "@/components/settings/BottomBarPicker";
import { SettingsGroup, SettingsHeader, SettingsRow, Switch } from "@/components/settings/SettingsUI";
import { handleThemeChange1 } from "@/components/ThemeToggle";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { BOTTOM_BAR_STYLES } from "@/lib/bottomBarStore";
import { useBottomBarPrefs } from "@/hooks/useBottomBarPrefs";
import {
  DEFAULT_VIDEO_AUTOPLAY,
  getVideoAutoplay,
  parseVideoAutoplay,
  setVideoAutoplay,
  subscribeVideoAutoplay,
  VIDEO_AUTOPLAY_OPTIONS,
} from "@/lib/videoAutoplay";

const SettingsPage = () => {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const router = useRouter();
  const tab = searchParams?.get("tab");
  const isProfile = tab === "profile";
  const { userdata, loading } = useUser();
  const { resolvedTheme, setTheme } = useTheme();
  const [isOpen, setOpen] = useState<boolean>(false);
  const [isDark, setIsDark] = useState(false);
  const [barOpen, setBarOpen] = useState(false);
  const { prefs: barPrefs } = useBottomBarPrefs();
  const team = userdata.team;
  const signedIn = !loading && Boolean(userdata.username);
  const loginPath = pathname ? `/accounts/login?backto=${pathname}` : "/accounts/login";

  useEffect(() => {
    const t = setTimeout(() => setIsDark(resolvedTheme === "dark"), 0);
    return () => clearTimeout(t);
  }, [resolvedTheme]);

  useEffect(() => {
    if (isProfile && userdata.username) {
      router.push(`/${userdata.username}?utm_source=general`);
    }
  }, [isProfile, router, userdata.username]);

  const toggleDark = () => {
    const next = !isDark;
    setIsDark(next);
    handleThemeChange1(next ? "dark" : "light", isOpen, setTheme, setOpen);
  };

  return (
    <div className="max-h-screen w-full overflow-auto">
      <SettingsHeader title="Settings" backTo="/home" />

      <main className="mx-auto mb-20 max-w-2xl space-y-6 p-4 tablets:mb-6">
        {signedIn && (
          <Link
            href={`/${userdata.username}`}
            className="flex items-center gap-4 rounded-2xl border bg-white p-4 transition-colors hover:bg-gray-50 dark:border-zinc-800 dark:bg-zinc-950 dark:hover:bg-zinc-800/60"
          >
            <Avatar className="size-14">
              <AvatarImage src={userdata.displayPicture} />
              <AvatarFallback>{userdata.firstname?.charAt(0).toUpperCase()}</AvatarFallback>
            </Avatar>
            <div className="min-w-0">
              <p className="truncate text-lg font-bold">
                {userdata.name || `${userdata.firstname} ${userdata.lastname}`}
              </p>
              <p className="truncate text-sm text-gray-500 dark:text-gray-400">
                @{userdata.username}
              </p>
            </div>
          </Link>
        )}
        {signedIn && <AccountSwitcher className="rounded-2xl border bg-white p-2 dark:border-zinc-800 dark:bg-zinc-950" />}

        <SettingsGroup title="Account">
          {team?.role !== "editor" && (
            <SettingsRow
              icon={<UserRound size={20} />}
              label="Personal information"
              description="Your name, bio and profile details"
              href="/account/personal-info"
            />
          )}
          {/* The owner's alone: a team member is refused there. */}
          {!team && (
            <>
              <SettingsRow
                icon={<Bell size={20} />}
                label="Notifications"
                description="Choose what you get notified about"
                href="/notifications/settings"
              />
              <SettingsRow
                icon={<LockKeyhole size={20} />}
                label="Privacy and security"
                description="Visibility, passkeys and signed-in devices"
                href="/account/privacy-security"
              />
              <SettingsRow
                icon={<BadgeCheck size={20} />}
                label="Verification"
                description={userdata.verified ? "Your badge and when it ends" : "Apply for a verified badge"}
                href="/account/verification"
              />
            </>
          )}
          <SettingsRow
            icon={<Users size={20} />}
            label="Team"
            description={team || userdata.verifiedKind === "organization" ? "The people who run this account" : "Organizations you help run"}
            href="/account/team"
          />
          <SettingsRow
            icon={<Building2 size={20} />}
            label="Affiliation"
            description={userdata.verifiedKind === "organization" ? "The people listed on your profile" : "Invitations and the organization you belong to"}
            href="/account/affiliation"
          />
          {userdata.isPrivate && (
            <SettingsRow
              icon={<UserCheck size={20} />}
              label="Follow requests"
              description="Approve the people who asked to follow you"
              href="/account/follow-requests"
            />
          )}
          <SettingsRow
            icon={<ShieldBan size={20} />}
            label="Muted and blocked"
            description="See and undo the accounts you've muted or blocked"
            href="/account/blocked-muted"
          />
        </SettingsGroup>

        <SettingsGroup title="Preferences">
          <SettingsRow
            icon={<Moon size={20} />}
            label="Dark mode"
            description="Use a darker theme"
            trailing={<Switch checked={isDark} onChange={toggleDark} label="Dark mode" />}
          />
          <SettingsRow
            icon={<Clapperboard size={20} />}
            label="Autoplay videos"
            description="Videos in posts start muted as you scroll. Saved on this device."
            trailing={<AutoplaySelect />}
          />
          <SettingsRow
            icon={<PanelBottom size={20} />}
            label="Bottom bar"
            description={`${BOTTOM_BAR_STYLES.find((o) => o.value === barPrefs.style)?.label ?? "Classic"}${
              barPrefs.labels && barPrefs.style !== "pill" ? ", with labels" : ""
            }. The navigation bar on phones.`}
            onClick={() => setBarOpen(true)}
          />
          <SettingsRow
            icon={<HelpCircle size={20} />}
            label="Help and support"
            description="Get help or contact us"
            href="/help-support"
          />
        </SettingsGroup>

        <SettingsGroup>
          {signedIn ? (
            <SettingsRow
              icon={<LogOut size={20} />}
              label="Sign out"
              href="/accounts/logout"
              destructive
            />
          ) : (
            <SettingsRow
              icon={<LogIn size={20} />}
              label="Sign in"
              description="Log in to manage your account"
              href={loginPath}
            />
          )}
        </SettingsGroup>
      </main>
      <BottomBarPicker open={barOpen} onOpenChange={setBarOpen} />
    </div>
  );
};

function AutoplaySelect() {
  const value = useSyncExternalStore(subscribeVideoAutoplay, getVideoAutoplay, () => DEFAULT_VIDEO_AUTOPLAY);
  return (
    <select
      aria-label="Autoplay videos"
      value={value}
      onChange={(event) => setVideoAutoplay(parseVideoAutoplay(event.target.value))}
      className="shrink-0 rounded-lg border border-gray-200 bg-white px-2 py-1.5 text-sm dark:border-zinc-700 dark:bg-zinc-900 dark:text-gray-100"
    >
      {VIDEO_AUTOPLAY_OPTIONS.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  );
}

export default SettingsPage;
