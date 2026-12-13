"use client";

import { ChevronRight, Users } from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { useSelector } from "react-redux";

import { useUser } from "@/app/providers/UserProvider";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { usePeopleSearch } from "@/hooks/usePeopleSearch";
import { existingDirectChat, recentPeople } from "@/lib/composeChat";
import { useAppDispatch } from "@/redux/hooks";
import { showChat } from "@/redux/navigationSlice";
import { RootState } from "@/redux/store";

import { PanelHeader, PersonRow, personName, SearchField, SectionLabel } from "./parts";
import SearchResults from "./SearchResults";

/** Start a one-to-one chat: search for someone, pick from recent chats, or open your own space. */
export default function NewChatPanel({
  onClose,
  onNewGroup,
}: {
  onClose: () => void;
  onNewGroup: () => void;
}) {
  const router = useRouter();
  const dispatch = useAppDispatch();
  const { userdata } = useUser();
  const conversations = useSelector((state: RootState) => state.chat.conversations);
  const search = usePeopleSearch(userdata.username);
  // Once a person is picked the panel is on its way out; a second tap must not start a second chat.
  const [opening, setOpening] = useState(false);

  const selfId = String(userdata._id ?? "");
  const recent = useMemo(() => recentPeople(conversations, selfId), [conversations, selfId]);

  const openChat = (otherId: string) => {
    if (opening) return;
    setOpening(true);
    const existing = existingDirectChat(conversations, selfId, otherId);
    if (existing) router.replace(`/chats/${existing}`);
    else if (otherId === selfId) router.replace("/chats/me");
    else router.replace(`/chats/new?otherId=${encodeURIComponent(otherId)}`);
    dispatch(showChat(""));
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PanelHeader title="New chat" onBack={onClose} backLabel="Close" />
      <div className="shrink-0 px-4 py-3">
        <SearchField value={search.input} onChange={search.onInput} autoFocus />
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain pb-[max(1rem,env(safe-area-inset-bottom))]">
        {search.active ? (
          <SearchResults
            search={search}
            query={search.input}
            renderPerson={(person) => (
              <PersonRow
                key={String(person._id)}
                person={person}
                disabled={opening}
                onSelect={() => openChat(String(person._id))}
              />
            )}
          />
        ) : (
          <>
            <button
              type="button"
              onClick={onNewGroup}
              className="flex w-full items-center gap-3 px-4 py-2.5 text-left transition-colors hover:bg-muted/60 active:bg-muted"
            >
              <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-brand text-white">
                <Users className="size-5" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block font-semibold text-foreground">New group</span>
                <span className="block text-sm text-muted-foreground">Chat with several people</span>
              </span>
              <ChevronRight className="size-5 text-muted-foreground" aria-hidden />
            </button>

            {/* Until your profile has loaded there is no name to show. */}
            {selfId && (
              <button
                type="button"
                disabled={opening}
                onClick={() => openChat(selfId)}
                className="flex w-full items-center gap-3 px-4 py-2.5 text-left transition-colors hover:bg-muted/60 active:bg-muted disabled:opacity-60"
              >
                <Avatar className="size-11 shrink-0">
                  <AvatarImage src={userdata.displayPicture || ""} alt="" />
                  <AvatarFallback className="capitalize">{personName(userdata).slice(0, 2)}</AvatarFallback>
                </Avatar>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold text-foreground">
                    {personName(userdata)} <span className="font-normal text-muted-foreground">(You)</span>
                  </span>
                  <span className="block text-sm text-muted-foreground">Message yourself</span>
                </span>
              </button>
            )}

            {recent.length > 0 && (
              <>
                <SectionLabel>Recent</SectionLabel>
                {recent.map((person) => (
                  <PersonRow
                    key={person.userId}
                    person={person}
                    disabled={opening}
                    onSelect={() => openChat(person.userId)}
                  />
                ))}
              </>
            )}

            <p className="px-4 pt-6 text-center text-sm text-muted-foreground">
              Search by name or username to message anyone on OyaGist.
            </p>
          </>
        )}
      </div>
    </div>
  );
}
NewChatPanel.displayName = "NewChatPanel";
