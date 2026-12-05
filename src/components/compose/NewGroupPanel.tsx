"use client";

import { Camera, Users, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { useSelector } from "react-redux";

import { useUser } from "@/app/providers/UserProvider";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { useGlobalFileStorage } from "@/hooks/useFileStorage";
import { usePeopleSearch } from "@/hooks/usePeopleSearch";
import {
  GROUP_DESCRIPTION_MAX,
  GROUP_NAME_MAX,
  groupComposeUrl,
  groupProblem,
  MIN_GROUP_MEMBERS,
  recentPeople,
} from "@/lib/composeChat";
import { toast } from "@/lib/toast";
import { setNewGroupMembers } from "@/redux/chatSlice";
import { useAppDispatch } from "@/redux/hooks";
import { showChat } from "@/redux/navigationSlice";
import { RootState } from "@/redux/store";
import type { UserDataPartial } from "@/redux/userSlice";

import { PanelHeader, PersonRow, personInitials, personName, SearchField, SectionLabel } from "./parts";
import SearchResults from "./SearchResults";

const asMember = (p: {
  _id?: unknown;
  name?: string;
  username?: string;
  displayPicture?: string;
  verified?: boolean;
}) => p as unknown as UserDataPartial;

/**
 * Make a group in two steps: pick the people, then name it. The group itself is finished on the
 * chat screen, where the first message is sent.
 */
export default function NewGroupPanel({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const dispatch = useAppDispatch();
  const { userdata } = useUser();
  const conversations = useSelector((state: RootState) => state.chat.conversations);
  const { setGroupDisplayPicture } = useGlobalFileStorage();
  const search = usePeopleSearch(userdata.username);

  const [step, setStep] = useState<"people" | "details">("people");
  /** The others in the group, in the order they were added; you are always in it too. */
  const [others, setOthers] = useState<UserDataPartial[]>([]);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [previewUrl, setPreviewUrl] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  const previewRef = useRef("");

  const selfId = String(userdata._id ?? "");
  const recent = useMemo(() => recentPeople(conversations, selfId), [conversations, selfId]);
  const chosen = useMemo(() => new Set(others.map((u) => String(u._id))), [others]);
  const members = others.length + 1;

  useEffect(
    () => () => {
      if (previewRef.current) URL.revokeObjectURL(previewRef.current);
    },
    []
  );

  const toggle = (person: UserDataPartial) => {
    const id = String(person._id);
    setOthers((prev) =>
      prev.some((u) => String(u._id) === id) ? prev.filter((u) => String(u._id) !== id) : [...prev, person]
    );
  };

  const cancel = () => {
    setGroupDisplayPicture(null);
    onClose();
  };

  const pickPicture = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      toast.error("Choose an image", { description: "A group picture has to be a photo or image." });
      return;
    }
    setGroupDisplayPicture(file);
    if (previewRef.current) URL.revokeObjectURL(previewRef.current);
    previewRef.current = URL.createObjectURL(file);
    setPreviewUrl(previewRef.current);
  };

  const create = () => {
    const problem = groupProblem(members, name);
    if (problem) {
      toast.error("Can't create the group yet", { description: problem });
      return;
    }
    dispatch(setNewGroupMembers([asMember(userdata), ...others]));
    router.replace(groupComposeUrl(name, description));
    dispatch(showChat(""));
  };

  if (step === "details") {
    const ready = groupProblem(members, name) === null;
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        <PanelHeader title="New group" subtitle="Group details" onBack={() => setStep("people")} />
        <div className="min-h-0 flex-1 space-y-6 overflow-y-auto overscroll-contain px-4 py-6">
          <div className="flex justify-center">
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              aria-label={previewUrl ? "Change group picture" : "Add a group picture"}
              className="group relative size-28 overflow-hidden rounded-full bg-muted ring-2 ring-border transition-shadow hover:ring-brand"
            >
              {previewUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={previewUrl} alt="" className="size-full object-cover" />
              ) : (
                <span className="flex size-full items-center justify-center text-muted-foreground">
                  <Users className="size-10" />
                </span>
              )}
              <span className="absolute inset-x-0 bottom-0 flex items-center justify-center bg-black/55 py-1.5 text-white">
                <Camera className="size-4" />
              </span>
            </button>
            <input ref={fileRef} type="file" accept="image/*" onChange={pickPicture} className="hidden" />
          </div>

          <label className="block">
            <span className="mb-1.5 block text-sm font-medium text-foreground">Group name</span>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={GROUP_NAME_MAX}
              placeholder="What is this group about?"
              autoFocus
              className="h-11 w-full rounded-xl border bg-transparent px-3 text-base text-foreground outline-hidden placeholder:text-muted-foreground focus:border-brand focus:ring-2 focus:ring-brand/30 dark:border-zinc-700"
            />
          </label>

          <label className="block">
            <span className="mb-1.5 flex items-baseline justify-between text-sm font-medium text-foreground">
              Description <span className="text-xs font-normal text-muted-foreground">Optional</span>
            </span>
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              maxLength={GROUP_DESCRIPTION_MAX}
              rows={3}
              placeholder="Tell people what to expect"
              className="w-full resize-none rounded-xl border bg-transparent px-3 py-2.5 text-base text-foreground outline-hidden placeholder:text-muted-foreground focus:border-brand focus:ring-2 focus:ring-brand/30 dark:border-zinc-700"
            />
          </label>

          <div>
            <div className="mb-2 flex items-center justify-between">
              <span className="text-sm font-medium text-foreground">
                {members} {members === 1 ? "member" : "members"}
              </span>
              <button
                type="button"
                onClick={() => setStep("people")}
                className="text-sm font-medium text-brand hover:underline"
              >
                Edit
              </button>
            </div>
            <div className="flex flex-wrap gap-x-4 gap-y-3">
              {[asMember(userdata), ...others].map((person) => (
                <div key={String(person._id)} className="flex w-14 flex-col items-center gap-1">
                  <Avatar className="size-12">
                    <AvatarImage src={person.displayPicture || ""} alt="" />
                    <AvatarFallback className="capitalize">{personInitials(person)}</AvatarFallback>
                  </Avatar>
                  <span className="w-full truncate text-center text-xs text-muted-foreground">
                    {String(person._id) === selfId ? "You" : personName(person).split(" ")[0]}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
        <footer className="shrink-0 border-t px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 dark:border-zinc-800">
          <Button
            onClick={create}
            disabled={!ready}
            className="h-11 w-full rounded-full bg-brand text-base font-semibold text-white hover:bg-brand/90"
          >
            Create group
          </Button>
        </footer>
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PanelHeader
        title="New group"
        subtitle={others.length === 0 ? "Add people" : `${others.length} selected`}
        onBack={cancel}
        backLabel="Close"
      />
      <div className="shrink-0 space-y-3 px-4 py-3">
        <SearchField value={search.input} onChange={search.onInput} placeholder="Search people to add" autoFocus />
        {others.length > 0 && (
          <ul className="no-scrollbar -mx-4 flex gap-3 overflow-x-auto px-4" aria-label="Added people">
            {others.map((person) => (
              <li key={String(person._id)} className="relative flex w-14 shrink-0 flex-col items-center gap-1">
                <Avatar className="size-12">
                  <AvatarImage src={person.displayPicture || ""} alt="" />
                  <AvatarFallback className="capitalize">{personInitials(person)}</AvatarFallback>
                </Avatar>
                <button
                  type="button"
                  onClick={() => toggle(person)}
                  aria-label={`Remove ${personName(person)}`}
                  className="absolute -right-0.5 top-0 flex size-5 items-center justify-center rounded-full bg-foreground text-background shadow"
                >
                  <X className="size-3" strokeWidth={3} />
                </button>
                <span className="w-full truncate text-center text-xs text-foreground">
                  {personName(person).split(" ")[0]}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        {search.active ? (
          <SearchResults
            search={search}
            query={search.input}
            renderPerson={(person) => (
              <PersonRow
                key={String(person._id)}
                person={person}
                selected={chosen.has(String(person._id))}
                onSelect={() => toggle(asMember(person))}
              />
            )}
          />
        ) : recent.length > 0 ? (
          <>
            <SectionLabel>Recent</SectionLabel>
            {recent.map((person) => (
              <PersonRow
                key={person.userId}
                person={person}
                selected={chosen.has(person.userId)}
                onSelect={() => toggle(asMember({ ...person, _id: person.userId }))}
              />
            ))}
          </>
        ) : (
          <p className="px-6 py-12 text-center text-sm text-muted-foreground">
            Search by name or username to add people to your group.
          </p>
        )}
      </div>

      <footer className="shrink-0 border-t px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 dark:border-zinc-800">
        <Button
          onClick={() => setStep("details")}
          disabled={members < MIN_GROUP_MEMBERS}
          className="h-11 w-full rounded-full bg-brand text-base font-semibold text-white hover:bg-brand/90"
        >
          {others.length > 0 ? `Next · ${others.length} selected` : "Next"}
        </Button>
      </footer>
    </div>
  );
}
NewGroupPanel.displayName = "NewGroupPanel";
