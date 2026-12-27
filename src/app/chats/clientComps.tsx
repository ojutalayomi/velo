"use client";
import React, { useCallback, useEffect, useRef, useState } from "react";
import SwiperCore from "swiper";
import { Swiper, SwiperSlide } from "swiper/react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import "@/app/fontAwesomeLibrary";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useUser } from "@/app/providers/UserProvider";
import { useSelector } from "react-redux";
import { ConvoType } from "@/redux/chatSlice";
import { RootState } from "@/redux/store";
import "swiper/css";
import "swiper/css/pagination";
import "swiper/css/navigation";
import { Pagination, Navigation } from "swiper/modules";
import {
  MessageSquare,
  Users,
  Archive,
  LockKeyholeOpen,
  LockKeyhole,
  MessageCirclePlus,
  Phone,
  Search,
} from "lucide-react";
import { trackKeyboard } from "@/lib/keyboardViewport";
import StatusTray from "@/components/status/StatusTray";

import ChatListPage from "./ChatListPage";
import ChatSearchScreen from "./ChatSearchScreen";
import { useNavigateWithHistory } from "@/hooks/useNavigateWithHistory";
import ChatPage from "./page";

interface NavigationState {
  chaT: string;
}
interface ConvoTypeProp {
  conversations: ConvoType[];
}

export default function App({ children }: Readonly<{ children: React.ReactNode }>) {
  const { userdata, loading } = useUser();
  useEffect(() => trackKeyboard(), []);
  const router = useRouter();
  const navigate = useNavigateWithHistory();
  const { chaT } = useSelector<RootState, NavigationState>((state) => state.navigation);
  const { conversations } = useSelector<RootState, ConvoTypeProp>((state) => state.chat);
  const [ayo, setAyo] = useState<boolean>(true);
  const [swiper, updateSwiper] = useState<SwiperCore | null>(null);
  const [activeTab, setActiveTab] = useState("All");
  const [createPage, openCreatePage] = useState(false);
  // The search screen is part of the address (`/chats?search=true&q=...`), so Back closes it and a
  // refresh keeps it open. Only on the list itself: a chat's own search also uses `search=true`.
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const searchOpen = pathname === "/chats" && searchParams?.get("search") === "true";
  const searchText = searchParams?.get("q") ?? "";
  const openedSearchHere = useRef(false);

  const openSearch = () => {
    openedSearchHere.current = true;
    router.push("/chats?search=true");
  };
  const closeSearch = useCallback(() => {
    // Went there by tapping the box: step back. Arrived on it (refresh, a shared address): there is
    // no earlier entry of ours to go back to.
    if (openedSearchHere.current) {
      openedSearchHere.current = false;
      router.back();
    } else {
      router.replace("/chats");
    }
  }, [router]);
  const rememberSearchText = useCallback((text: string) => {
    const next = new URLSearchParams({ search: "true" });
    if (text) next.set("q", text);
    // The text is kept in the address without adding a history entry for every keystroke.
    window.history.replaceState(window.history.state, "", `/chats?${next.toString()}`);
  }, []);

  const filterConversations = (type: string) => {
    if (!conversations) return [];
    const filteredConversations = conversations.filter((conv) => {
      if (type !== "all" && type !== "Archived") {
        return conv.type === type && !conv.archived && !conv.deleted;
      } else if (type === "Archived") {
        return conv.archived;
      } else {
        return !conv.archived && !conv.deleted;
      }
    });

    return filteredConversations.sort(
      (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
    );
  };

  const tabs = ["All", "DM", "Group", "Archived"];

  const onSlideChange = () => {
    if (swiper) {
      setActiveTab(tabs[swiper.activeIndex]);
    }
  };

  return (
    <div className={`flex items-center justify-between ${!chaT && "relative"}`}>
      <div className="9f4q9d4a flex flex-col h-screen w-full tablets1:w-2/4 relative">
        <div className="flex gap-4 items-center justify-between w-full my-1 px-3 py-2">
          <FontAwesomeIcon
            onClick={() => router.push("/home")}
            icon={"arrow-left"}
            className="icon-arrow-left text-gray-600 hover:text-gray-800 dark:text-gray-400 dark:hover:text-gray-200 cursor-pointer transition-colors duration-300 ease-in-out max-h-[21px]"
            size="lg"
          />
          <div className="dark:text-slate-200 flex flex-1 items-center justify-between">
            {loading ? (
              <div className="animate-pulse">loading...</div>
            ) : (
              <div>Chats</div>
            )}
          </div>
          <button
            onClick={() => setAyo(!ayo)}
            className={`text-gray-600 ${userdata.username !== "Ojutalayo" && "hidden"} hover:text-gray-800 dark:text-gray-400 dark:hover:text-gray-200 cursor-pointer transition-colors duration-300 ease-in-out`}
          >
            {ayo ? <LockKeyholeOpen size={21} /> : <LockKeyhole size={21} />}
          </button>
          <Link
            href="/chats/calls"
            aria-label="Calls"
            title="Calls"
            className="text-gray-600 hover:text-gray-800 dark:text-gray-400 dark:hover:text-gray-200 transition-colors duration-300 ease-in-out"
          >
            <Phone size={21} />
          </Link>
          {/* Phones have the floating button for this. */}
          <button
            type="button"
            onClick={() => router.push("/chats/compose")}
            aria-label="New chat"
            title="New chat"
            className="hidden tablets:block text-gray-600 hover:text-gray-800 dark:text-gray-400 dark:hover:text-gray-200 cursor-pointer transition-colors duration-300 ease-in-out"
          >
            <MessageCirclePlus size={21} />
          </button>
        </div>
        {/* Search: opens a full-screen search over the list (chats by name, messages by text). */}
        <div className="dark:text-slate-200 flex gap-2 items-center justify-between w-full py-2 px-3">
          <button
            type="button"
            onClick={openSearch}
            aria-label="Search chats and messages"
            className="dark:shadow-slate-200 flex grow gap-3 items-center px-3 py-1 rounded-full shadow-bar dark:shadow-bar-dark text-left text-gray-500"
          >
            <Search className="size-[18px] shrink-0" />
            <span>Search...</span>
          </button>
        </div>
        {/* Statuses: yours (with the + to add one) and the people you follow */}
        <StatusTray />
        {/* Tabs */}
        <div className="dark:text-slate-200 flex gap-2 items-center justify-between w-full border-b py-2 px-3">
          {tabs.map((tab) => (
            <div
              key={tab}
              onClick={() => swiper && swiper.slideTo(tabs.indexOf(tab))}
              className={`cursor-pointer dark:shadow-slate-200 flex items-center justify-center w-1/4 px-1 py-1 rounded-full shadow-bar dark:shadow-bar-dark ${activeTab === tab ? "bg-brand text-white" : ""}`}
            >
              {tab}
            </div>
          ))}
        </div>
        {/* Slider */}
        <Swiper
          onSwiper={updateSwiper}
          onSlideChange={onSlideChange}
          slidesPerView={1}
          spaceBetween={10}
          modules={[Pagination, Navigation]}
          className="dark:text-slate-200 flex! flex-col grow w-full"
          id="vufqnuju"
        >
          <SwiperSlide
            className="flex flex-col grow self-stretch justify-center"
            style={{ height: "auto" }}
          >
            {!ayo ||
            filterConversations("all")?.length === undefined ||
            filterConversations("all")?.length === 0 ? (
              <div className="flex-1 flex flex-col items-center justify-center h-full text-center">
                <MessageSquare className="mx-auto h-12 w-12 text-gray-400" />
                <h3 className="dark:text-slate-200 mt-2 text-sm font-medium text-gray-900">
                  No chats or groups available
                </h3>
                <p className="mt-1 text-sm text-gray-500">
                  Get started by creating any or you can join any.
                </p>
                <div className="mt-6">
                  <button
                    type="button"
                    className="inline-flex items-center px-4 py-2 border border-transparent shadow-xs text-sm font-medium rounded-md text-white bg-brand hover:bg-tomatom focus:outline-hidden focus:ring-2 focus:ring-offset-2 focus:ring-tomatom"
                    onClick={() => router.push("/chats/compose")}
                  >
                    Start Chat
                  </button>
                </div>
              </div>
            ) : (
              <ChatListPage filteredChats={() => filterConversations("all")} />
            )}
          </SwiperSlide>
          <SwiperSlide
            className="flex flex-col grow self-stretch justify-center"
            style={{ height: "auto" }}
          >
            {!ayo ||
            filterConversations("DM")?.length === undefined ||
            filterConversations("DM")?.length === 0 ? (
              <div className="flex-1 flex flex-col items-center justify-center h-full text-center">
                <MessageSquare className="mx-auto h-12 w-12 text-gray-400" />
                <h3 className="dark:text-slate-200 mt-2 text-sm font-medium text-gray-900">
                  No chats available
                </h3>
                <p className="mt-1 text-sm text-gray-500">Get started by creating a new chat.</p>
                <div className="mt-6">
                  <button
                    type="button"
                    className="inline-flex items-center px-4 py-2 border border-transparent shadow-xs text-sm font-medium rounded-md text-white bg-brand hover:bg-tomatom focus:outline-hidden focus:ring-2 focus:ring-offset-2 focus:ring-tomatom"
                    onClick={() => router.push("/chats/compose")}
                  >
                    New Chat
                  </button>
                </div>
              </div>
            ) : (
              <ChatListPage filteredChats={() => filterConversations("DM")} />
            )}
          </SwiperSlide>
          <SwiperSlide
            className="flex flex-col grow self-stretch justify-center"
            style={{ height: "auto" }}
          >
            {!ayo ||
            filterConversations("Group")?.length === undefined ||
            filterConversations("Group")?.length === 0 ? (
              <div className="flex-1 flex flex-col items-center justify-center h-full text-center">
                <Users className="mx-auto h-12 w-12 text-gray-400" />
                <h3 className="dark:text-slate-200 mt-2 text-sm font-medium text-gray-900">
                  No groups available
                </h3>
                <p className="mt-1 text-sm text-gray-500">
                  Get started by creating or joining a new group.
                </p>
                <div className="mt-6">
                  <button
                    type="button"
                    className="inline-flex items-center px-4 py-2 border border-transparent shadow-xs text-sm font-medium rounded-md text-white bg-brand hover:bg-tomatom focus:outline-hidden focus:ring-2 focus:ring-offset-2 focus:ring-tomatom"
                    onClick={() => router.push("/chats/compose?type=group")}
                  >
                    New Group
                  </button>
                </div>
              </div>
            ) : (
              <ChatListPage filteredChats={() => filterConversations("Group")} />
            )}
          </SwiperSlide>
          <SwiperSlide
            className="flex flex-col grow
           self-stretch justify-center"
            style={{ height: "auto" }}
          >
            {!ayo ||
            filterConversations("Archived")?.length === undefined ||
            filterConversations("Archived")?.length === 0 ? (
              <div className="flex-1 flex flex-col items-center justify-center h-full text-center">
                <Archive className="mx-auto h-12 w-12 text-gray-400" />
                <h3 className="dark:text-slate-200 mt-2 text-sm font-medium text-gray-900">
                  No archive available
                </h3>
                <p className="mt-1 text-sm text-gray-500">
                  Get started by adding chats to your archive.
                </p>
              </div>
            ) : (
              <ChatListPage filteredChats={() => filterConversations("Archived")} />
            )}
          </SwiperSlide>
        </Swiper>
        {searchOpen && (
          <ChatSearchScreen
            conversations={conversations ?? []}
            userId={userdata._id}
            initialQuery={searchText}
            onQueryChange={rememberSearchText}
            onClose={closeSearch}
          />
        )}
        {/*  */}
        <div
          className={`${createPage ? "absolute z-1" : "hidden z-1"} bg-gray-100 dark:bg-zinc-950 overflow-auto h-full w-full top-0`}
        >
          {/* add a new page here if needed */}
        </div>
      </div>
      {children ? children : <ChatPage />}
    </div>
  );
}
