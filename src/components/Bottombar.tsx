"use client";
import {
  Bell,
  User,
  LogIn,
  SquarePen,
  MessageCircle,
  Settings2,
  House,
  Compass,
  Bookmark,
  TrendingUp,
  MessageCirclePlus,
} from "lucide-react";
import Link from "next/link";
import { useRouter, usePathname } from "next/navigation";
import React, { useEffect, useRef, useState } from "react";
import { useSelector } from "react-redux";

import { useUser } from "@/app/providers/UserProvider";
import { Avatar, AvatarImage, AvatarFallback } from "@/components/ui/avatar";
import {
  Drawer,
  DrawerTitle,
  DrawerContent,
  DrawerTrigger,
  DrawerHeader,
  DrawerDescription,
} from "@/components/ui/drawer";
import { useBottomBarAccountSync, useBottomBarPrefs } from "@/hooks/useBottomBarPrefs";
import { activeTabIndex } from "@/lib/bottomBarStore";
import { cn } from "@/lib/utils";
import { RootState } from "@/redux/store";

import { AccountSwitcher } from "./AccountSwitcher";
import { Statuser } from "./VerificationComponent";

interface BottombarProps {
  activeRoute: string;
  isMoreShown: boolean;
  setActiveRoute: (status: string) => void;
  setLoad: (status: boolean) => void;
  setMoreStatus: (status: boolean) => void;
}

const PILL_WEIGHT = 2.3;

const Bottombar: React.FC<BottombarProps> = ({
  setLoad,
  activeRoute,
  isMoreShown,
  setActiveRoute,
  setMoreStatus,
}) => {
  const { userdata, loading } = useUser();
  const chatUnread = useSelector((state: RootState) =>
    state.chat.conversations.reduce((total, convo) => total + convo.unread, 0)
  );
  const notificationUnread = useSelector((state: RootState) => state.notifications.unreadCount);
  const [isPopUp, setPopUp] = useState<boolean>(false);
  const [open, setOpen] = useState<boolean>(false);
  const router = useRouter();
  const pathname = usePathname();
  const ref = useRef<HTMLDivElement>(null);
  const ref1 = useRef<HTMLDivElement>(null);
  const routes = [
    "accounts/login",
    "accounts/signup",
    "accounts/forgot-password",
    "accounts/reset-password",
    "explore/reel",
  ];

  useEffect(() => {
    const handleClickOutside = (event: any) => {
      if (ref.current && !ref.current.contains(event.target as Node)) {
        setPopUp(false);
      }
      if (ref1.current && !ref1.current.contains(event.target as Node)) {
        setMoreStatus(false);
      }
    };
    document.addEventListener("click", handleClickOutside);
    return () => {
      document.removeEventListener("click", handleClickOutside);
    };
  }, [setMoreStatus]);

  // Scrolling down hides the bar, on that page only: the next one always starts with it showing.
  const [hiddenOn, setHiddenOn] = useState<string | null>(null);
  const hideBar = hiddenOn !== null && hiddenOn === pathname;
  useEffect(() => {
    const last = new WeakMap<object, number>();
    const onScroll = (e: Event) => {
      const t = e.target as any;
      const el = t === document ? document.scrollingElement : t;
      if (!el || typeof el.scrollTop !== "number") return;
      const prev = last.get(el) ?? 0;
      const cur = el.scrollTop;
      if (Math.abs(cur - prev) < 10) return;
      setHiddenOn(cur > prev && cur > 80 ? pathname : null);
      last.set(el, cur);
    };
    document.addEventListener("scroll", onScroll, true);
    return () => document.removeEventListener("scroll", onScroll, true);
  }, [pathname]);

  useEffect(() => {
    // console.log(location)
    pathname === "/" ? router.push("/home") : null;
    // setPreviousLocation(location.pathname);
    setActiveRoute(pathname?.slice(1) || "");
  }, [pathname, setActiveRoute, router]);

  const { prefs } = useBottomBarPrefs();
  useBottomBarAccountSync();
  const { style } = prefs;
  const pill = style === "pill";
  const floating = style === "floating";
  const showLabels = prefs.labels && !pill;
  const tabs = [
    { route: "home", label: "Home", Icon: House, filled: true, badge: 0 },
    { route: "explore", label: "Explore", Icon: Compass, filled: false, badge: 0 },
    {
      route: "notifications",
      label: "Alerts",
      Icon: Bell,
      filled: true,
      badge: notificationUnread,
    },
    // A team member whose role has no chats gets something they can open there.
    userdata.team?.chats === false
      ? { route: "bookmarks", label: "Saved", Icon: Bookmark, filled: true, badge: 0 }
      : { route: "chats", label: "Chats", Icon: MessageCircle, filled: true, badge: chatUnread },
  ];
  // The fifth slot is the avatar (menu). Its route is the user's own profile.
  const activeIdx = activeTabIndex(
    [...tabs.map((t) => t.route), userdata.username || "\u0000me"],
    activeRoute
  );
  // Every slot has a weight; the pill's slot is wider. One highlight element follows the weights, so
  // changing tab slides it (and the widths) instead of redrawing it.
  const weights = [0, 1, 2, 3, 4].map((n) => (pill && n === activeIdx ? PILL_WEIGHT : 1));
  const totalWeight = weights.reduce((a, b) => a + b, 0);
  const highlightLeft = weights.slice(0, Math.max(activeIdx, 0)).reduce((a, b) => a + b, 0);
  const slotStyle = (n: number): React.CSSProperties => ({ flexGrow: weights[n], flexBasis: 0 });
  const slotClass =
    "relative z-1 flex min-w-0 items-center justify-center transition-[flex-grow] duration-300 ease-out motion-reduce:transition-none dark:text-slate-200";

  /** Marks a tab at once; the link itself does the navigating (and loads its page ahead). */
  const handleSelect = (route: string) => {
    setLoad(true);
    setOpen(false);
    setActiveRoute(route);
    setMoreStatus(false);
  };
  const handleClick = (route: string) => {
    router.push("/" + route);
    handleSelect(route);
  };

  const isChatPage = pathname === '/chats';

  return (
    <>
      {/* Floating compose button, like X */}
      <button
        aria-label={isChatPage ? "Start a new chat" : "Compose post"}
        onClick={() => handleClick(isChatPage ? "chats/compose" : "compose/post")}
        className={`fixed bottom-20 right-4 z-50 flex size-14 items-center justify-center rounded-full bg-brand text-white shadow-lg tablets:hidden ${hideBar ? "translate-y-16" : ""} transition-transform duration-200 ${(routes.includes(activeRoute) || pathname?.includes("/accounts") || pathname?.includes("/compose") || pathname?.includes("/chats/")) && "hidden"}`}
      >
        {isChatPage ? <MessageCirclePlus size={24} /> : <SquarePen size={24} />}
      </button>
      <div
        className={cn(
          "fixed z-50 transition-transform duration-200 tablets:hidden",
          floating
            ? "inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] rounded-full border bg-white/80 shadow-lg backdrop-blur-xl dark:border-zinc-800 dark:bg-zinc-950/80"
            : "inset-x-0 -bottom-1 border-t bg-white/95 pb-1 dark:bg-zinc-950/95",
          hideBar && (floating ? "translate-y-[200%]" : "translate-y-full"),
          (routes.includes(activeRoute) || pathname?.includes("/accounts")) && "hidden"
        )}
      >
        <div
          data-bottombar-style={style}
          className={cn(
            "relative flex w-full items-center shadow-none!",
            floating ? "px-1 py-2" : "py-[10px]"
          )}
        >
          {/* The one highlight: it slides to the tapped tab. */}
          {style !== "classic" && (
            <div
              aria-hidden
              data-bottombar-highlight
              className={cn(
                "pointer-events-none absolute transition-[left,width,opacity] duration-300 ease-out motion-reduce:transition-none",
                activeIdx < 0 && "opacity-0",
                style === "indicator" ? "top-0 h-0.5" : "inset-y-1"
              )}
              style={{
                left: `${(highlightLeft / totalWeight) * 100}%`,
                width: `${(weights[Math.max(activeIdx, 0)] / totalWeight) * 100}%`,
              }}
            >
              {style === "indicator" ? (
                <div className="mx-auto h-0.5 w-8 rounded-full bg-brand" />
              ) : (
                <div
                  className={cn(
                    "size-full rounded-full",
                    pill ? "bg-brand/15" : "mx-auto bg-black/5 dark:bg-white/10"
                  )}
                  style={floating ? { width: "calc(100% - 0.75rem)" } : undefined}
                />
              )}
            </div>
          )}
          {tabs.map(({ route, label, Icon, filled, badge }, n) => {
            const active = activeIdx === n;
            return (
              <Link
                key={route}
                href={"/" + route}
                aria-label={label}
                aria-current={active ? "page" : undefined}
                onClick={() => handleSelect(route)}
                className={cn(slotClass, "cursor-pointer")}
                style={slotStyle(n)}
              >
                <div
                  className={cn(
                    "relative flex items-center p-1",
                    pill && active ? "flex-row gap-1.5 text-brand" : "flex-col gap-0.5"
                  )}
                >
                  <Icon
                    size={26}
                    strokeWidth={active ? 2.75 : 1.75}
                    fill={active && filled ? "currentColor" : "none"}
                  />
                  {pill
                    ? active && <span className="text-sm font-semibold">{label}</span>
                    : showLabels && (
                        <span
                          className={cn(
                            "text-[11px] leading-none",
                            active
                              ? "font-semibold"
                              : "font-medium text-gray-600 dark:text-gray-400"
                          )}
                        >
                          {label}
                        </span>
                      )}
                  {badge ? (
                    <div className="absolute right-0 top-0 flex h-4 min-w-4 translate-x-1/3 items-center justify-center rounded-full bg-brand px-1 text-[10px] font-bold text-white">
                      {badge > 99 ? "99+" : badge}
                    </div>
                  ) : null}
                </div>
              </Link>
            );
          })}
          {!loading ? (
            <div className={slotClass} style={slotStyle(4)}>
              <Drawer open={open} onOpenChange={setOpen}>
                <DrawerTrigger
                  aria-label="Menu"
                  className={cn(
                    "flex items-center p-1",
                    pill && activeIdx === 4 ? "flex-row gap-1.5 text-brand" : "flex-col gap-0.5"
                  )}
                >
                  <Avatar
                    className={cn(
                      style !== "classic" || showLabels ? "size-7" : undefined,
                      style !== "classic" && activeIdx === 4 && "ring-2 ring-brand"
                    )}
                  >
                    <AvatarImage src={userdata.displayPicture} />
                    <AvatarFallback className="size-10">
                      {userdata.firstname.charAt(0).toUpperCase() || "V"}
                    </AvatarFallback>
                  </Avatar>
                  {pill
                    ? activeIdx === 4 && <span className="text-sm font-semibold">Me</span>
                    : showLabels && (
                        <span
                          className={cn(
                            "text-[11px] leading-none",
                            activeIdx === 4
                              ? "font-semibold"
                              : "font-medium text-gray-600 dark:text-gray-400"
                          )}
                        >
                          Me
                        </span>
                      )}
                </DrawerTrigger>
                <DrawerContent className="tablets1:hidden">
                  <DrawerHeader className="sr-only">
                    <DrawerTitle>OyaGist Menu</DrawerTitle>
                    <DrawerDescription>Explore your profile and settings</DrawerDescription>
                  </DrawerHeader>
                  {!userdata._id ? (
                    <div className="flex flex-col gap-3 px-6 pb-8 pt-4">
                      <Link
                        href="/trending"
                        onClick={() => setOpen(false)}
                        className="flex items-center gap-4 py-2 text-xl font-medium dark:text-slate-200"
                      >
                        <TrendingUp size={26} strokeWidth={1.75} /> Trending
                      </Link>
                      <div className="border-t" />
                      <p className="text-lg font-bold dark:text-slate-200">Join OyaGist</p>
                      <Link
                        href="/accounts/login"
                        className="flex items-center justify-center gap-2 rounded-full bg-brand py-3 font-semibold text-white"
                      >
                        <LogIn size={20} /> Log in
                      </Link>
                      <Link
                        href="/accounts/signup"
                        className="flex items-center justify-center gap-2 rounded-full border py-3 font-semibold dark:text-slate-200"
                      >
                        <User size={20} /> Sign up
                      </Link>
                    </div>
                  ) : (
                    <div className="flex flex-col pb-6 dark:text-slate-200">
                      {/* Profile header */}
                      <Link
                        href={"/" + userdata.username}
                        className="flex cursor-pointer items-center gap-3 px-6 pb-4 pt-2"
                        onClick={() => handleSelect(userdata.username)}
                      >
                        <Avatar className="size-14">
                          <AvatarImage src={userdata.displayPicture} />
                          <AvatarFallback>
                            {userdata.firstname.charAt(0).toUpperCase()}
                          </AvatarFallback>
                        </Avatar>
                        <div className="min-w-0">
                          <div className="flex items-center">
                            <p className="truncate text-lg font-bold leading-tight">
                              {`${userdata.firstname} ${userdata.lastname}`.trim() || "John Doe"}
                            </p>
                            {userdata.verified ? <Statuser userId={userdata._id} className="ml-1 size-4" /> : null}
                          </div>
                          <p className="truncate text-sm text-gray-500">
                            @{userdata.username || "johndoe"}
                          </p>
                        </div>
                      </Link>
                      <div className="mx-6 border-t" />
                      {/* Menu items */}
                      <div id="more" className="flex flex-col py-2">
                        {[
                          { route: userdata.username, label: "Profile", Icon: User },
                          { route: "trending", label: "Trending", Icon: TrendingUp },
                          { route: "bookmarks", label: "Bookmarks", Icon: Bookmark },
                          { route: "general", label: "Settings", Icon: Settings2 },
                        ].map(({ route, label, Icon }) => (
                          <Link
                            key={label}
                            href={"/" + route}
                            data-route={route}
                            onClick={() => handleSelect(route)}
                            className={`flex cursor-pointer items-center gap-5 px-6 py-3.5 text-xl active:bg-gray-100 dark:active:bg-zinc-800 ${activeRoute === route ? "font-bold" : "font-medium"}`}
                          >
                            <Icon size={26} strokeWidth={activeRoute === route ? 2.75 : 1.75} />
                            {label}
                          </Link>
                        ))}
                      </div>
                      <div className="mx-6 border-t" />
                      {/* Account actions */}
                      <AccountSwitcher className="px-4 pt-2" />
                      <div className="flex flex-col py-2 text-base">
                        <Link
                          href={
                            pathname !== ""
                              ? "/accounts/login?backto=" + pathname
                              : "/accounts/login"
                          }
                          className="px-6 py-3 active:bg-gray-100 dark:active:bg-zinc-800"
                        >
                          Add an existing account
                        </Link>
                        <Link
                          href="/accounts/logout"
                          className="px-6 py-3 active:bg-gray-100 dark:active:bg-zinc-800"
                        >
                          Log out @{userdata.username || "johndoe"}
                        </Link>
                      </div>
                    </div>
                  )}
                </DrawerContent>
              </Drawer>
            </div>
          ) : (
            <div className={slotClass} style={slotStyle(4)}>
              <div style={{ height: "40px", width: "40px" }} className="loader load" />
            </div>
          )}
        </div>
      </div>
    </>
  );
};

export default Bottombar;
