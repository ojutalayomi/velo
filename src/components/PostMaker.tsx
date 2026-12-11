/* eslint-disable react/jsx-handler-names */
/* eslint-disable @next/next/no-img-element */
import { LocationPicker } from "@/components/LocationPicker";
import { ExpressionPicker, type ExpressionPick } from "@/components/chat/ExpressionPicker";
import { GifMessage } from "@/components/chat/GifMessage";
import { klipyEnabled, reportKlipyShare } from "@/lib/klipy";
import { LocalAudioPreview } from "@/components/audio/LocalAudioPreview";
import { ScheduledPostsDialog, ScheduledTrigger } from "@/components/post/ScheduledPostsDialog";
import { SchedulePostDialog } from "@/components/post/SchedulePostDialog";
import { formatScheduled } from "@/lib/scheduleInput";
import { PollCreator } from "@/components/PollCreator";
import type { PollData } from "@/lib/polls";
import { TextAreaBox } from "@ojutalayomi/react-textarea-enhanced";
import {
  X,
  Paintbrush,
  CircleAlert,
  ImagePlus,
  AudioLines,
  Sticker,
  ChartBar,
  Smile,
  CalendarClock,
  Clock4,
  MapPin,
  Loader2,
} from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  useCallback,
  useState,
  useRef,
  useEffect,
  ChangeEvent,
  Dispatch,
  SetStateAction,
  ReactNode,
  Suspense,
} from "react";
import { toast } from "@/lib/toast";

import { useSocket } from "@/app/providers/SocketProvider";
import { useUser } from "@/app/providers/UserProvider";
import { renderTextWithLinks } from "@/components/RenderTextWithLinks";
import { useGlobalFileStorage } from "@/hooks/useFileStorage";
import { useNavigateWithHistory } from "@/hooks/useNavigateWithHistory";
import { BUCKETNAME, S3UploadBody, s3ObjectUrl } from "@/lib/types/s3";
import { PostLocation, ClientPostSchema } from "@/lib/types/type";
import { FILE_VALIDATION_CONFIG, formatFileSize, generateObjectId, validateFile } from "@/lib/utils";
import { updateLiveTime } from "@/templates/PostProps";
import ThreadsSlide from "@/templates/ThreadSlides";

import CropMediaInterface from "./CropMediaInterface";
import { Button } from "./ui/button";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
  DialogClose,
  DialogHeader,
  DialogFooter,
  DialogTrigger,
} from "./ui/dialog";
import { EmojiPicker } from "./ui/emoji-picker";
import { Input } from "./ui/input";
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from "./ui/select";
import { Skeleton } from "./ui/skeleton";
import { usePostDrafts } from "@/hooks/usePostDrafts";
import { PostDraftsDialog, DraftsTrigger } from "@/components/PostDraftsDialog";
import { draftChanged, isDraftEmpty, type PostDraft } from "@/lib/postDrafts";
import { normalizeVisibility, resolveAudience, type PostVisibility } from "@/lib/postVisibility";
import { Tooltip, TooltipContent, TooltipTrigger } from "./ui/tooltip";

const VISIBILITY_NOTE: Record<PostVisibility, string> = {
  everyone: "Everyone can see and reply",
  friends: "Only friends (people you follow who follow you back) can see and reply",
  me: "Only you can see this post",
};

interface PostMakerClientProps {
  children?: ReactNode;
  open: boolean;
  type?: ClientPostSchema["Type"];
  post?: ClientPostSchema;
  onOpenChange: Dispatch<SetStateAction<boolean>>;
  /** Called after a post/comment/quote is emitted, so hosts can update counts optimistically. */
  onPosted?: (type: ClientPostSchema["Type"]) => void;
}

function PostMakerClient({
  children,
  open,
  type = "post",
  post,
  onOpenChange,
  onPosted,
}: PostMakerClientProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const navigate = useNavigateWithHistory();
  const { userdata } = useUser();
  const socket = useSocket();
  const { files, clearFiles, setFiles } = useGlobalFileStorage();
  const [visibility, setVisibility] = useState<PostVisibility>("everyone");
  // const [errors, setErrors] = useState([""]);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const textAreaRef = useRef<HTMLTextAreaElement>(null);
  const [text, setText] = useState("");
  const draftScope = type === "post" ? "post" : `${type}:${post?.PostID ?? ""}`;
  const { drafts, save: saveDraft, remove: removeSavedDraft, clearScope } = usePostDrafts(draftScope);
  const [draftId, setDraftId] = useState<string | null>(null);
  const [draftsOpen, setDraftsOpen] = useState(false);
  const [isPosting, setIsPosting] = useState(false);
  const [poll, setPoll] = useState<PollData | null>(null);
  const [pollDialogOpen, setPollDialogOpen] = useState(false);
  const [location, setLocation] = useState<PostLocation | null>(null);
  const [locationDialogOpen, setLocationDialogOpen] = useState(false);
  const [gif, setGif] = useState<ExpressionPick | null>(null);
  const [scheduledFor, setScheduledFor] = useState<string | null>(null);
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [scheduledListOpen, setScheduledListOpen] = useState(false);
  const textLimit = userdata.verified ? 10000 : 1000; // 10000 for verified users, 1000 for others
  const isButtonDisabled = text.length > textLimit || (!files.length && !text.length && !poll && !gif);
  const [fullscreenImage, setFullscreenImage] = useState<string | null>(null);

  // A GIF or sticker stands alone: it can't share a post with photos, video, audio or a poll.
  const buttons = [
    {
      id: "media",
      icon: ImagePlus,
      label: "Add photos or videos",
      action: () => document.getElementById("mediaInput")?.click(),
      disable: !!gif,
    },
    {
      id: "audio",
      icon: AudioLines,
      label: "Add audio",
      action: () => document.getElementById("audioInput")?.click(),
      disable: !!gif,
    },
    {
      id: "gif",
      icon: Sticker,
      label: "Add a GIF or sticker",
      action: () => {},
      disable: !klipyEnabled(),
    },
    { id: "emoji", icon: Smile, label: "Add emoji", action: () => {}, disable: false },
    {
      id: "poll",
      icon: ChartBar,
      label: "Add poll",
      action: () => setPollDialogOpen(true),
      disable: type !== "post" || !!gif,
    },
    {
      id: "schedule",
      icon: CalendarClock,
      label: "Schedule post",
      action: () => setScheduleOpen(true),
      disable: type !== "post",
    },
    {
      id: "location",
      icon: MapPin,
      label: "Add location",
      action: () => setLocationDialogOpen(true),
      disable: type === "comment",
    },
  ];

  const pickGif = (pick: ExpressionPick) => {
    if (files.length > 0 || poll) {
      toast.warning("Warning", {
        description: "A GIF or sticker can't be combined with photos, videos, audio or a poll.",
      });
      return;
    }
    setGif(pick);
  };

  const handleImageClick = (file: File) => {
    setFullscreenImage(URL.createObjectURL(file));
  };

  const closeFullscreen = () => {
    setFullscreenImage(null);
  };

  function handleFiles(e: ChangeEvent<HTMLInputElement>): void {
    if (!imageInputRef.current) return;

    const mediaFiles = e.target.files;
    if (!mediaFiles) return;

    if (gif) {
      toast.warning("Warning", { description: "Remove the GIF or sticker to add photos, videos or audio." });
      e.target.value = "";
      return;
    }

    const newFiles = Array.from(mediaFiles);
    const validationErrors: string[] = [];
    const validFiles: File[] = [];

    // Check total number of files
    if (files.length > FILE_VALIDATION_CONFIG.maxFiles) {
      toast.error("Warning", {
        description: `Maximum ${FILE_VALIDATION_CONFIG.maxFiles} files allowed`,
      });
      clearFiles();
      return;
    }

    // Calculate total size including existing files
    const existingSize = files.reduce((acc, file) => acc + file.size, 0);
    const newTotalSize = newFiles.reduce((acc, file) => acc + file.size, existingSize);

    if (newTotalSize > FILE_VALIDATION_CONFIG.maxTotalSize) {
      toast.error("Warning", {
        description: `Total size exceeds ${formatFileSize(FILE_VALIDATION_CONFIG.maxTotalSize)}`,
      });
      return;
    }

    // Validate each file
    newFiles.forEach((file) => {
      try {
        validateFile(file, FILE_VALIDATION_CONFIG);
        validFiles.push(file);
      } catch (error) {
        if (error instanceof Error) {
          validationErrors.push(error.message);
        }
      }
    });

    // Update state
    if (validationErrors.length > 0) {
      // setErrors(validationErrors);
      validationErrors.forEach((error) =>
        toast.warning("Warning", {
          description: error,
        })
      );
    }

    if (validFiles.length > 0) {
      setFiles(validFiles);
    }

    // Reset input
    e.target.value = "";
  }

  // Autosave the composition as a draft (a new draft per fresh composition), debounced.
  const latest = useRef({ draftId, text, visibility, poll, location, drafts });
  useEffect(() => {
    latest.current = { draftId, text, visibility, poll, location, drafts };
  });
  const flushDraft = useCallback(() => {
    const { draftId: id, text: t, visibility: v, poll: p, location: l, drafts: list } = latest.current;
    const content = { text: t, visibility: v, poll: p, location: l };
    if (isDraftEmpty(content)) {
      // Clearing the composer discards its draft.
      if (id && list.some((d) => d.id === id)) removeSavedDraft(id);
      return;
    }
    const existing = id ? list.find((d) => d.id === id) : undefined;
    if (!draftChanged(existing, content)) return;
    const nextId = id ?? generateObjectId();
    if (!id) setDraftId(nextId);
    saveDraft(nextId, content);
  }, [saveDraft, removeSavedDraft]);

  useEffect(() => {
    if (!open) return;
    const timer = setTimeout(flushDraft, 500);
    return () => clearTimeout(timer);
  }, [open, text, visibility, poll, location, flushDraft]);

  // Don't lose the last keystrokes when the composer closes or unmounts.
  useEffect(() => flushDraft, [flushDraft]);

  const openDraft = (draft: PostDraft) => {
    flushDraft(); // keep what is currently being written
    setDraftId(draft.id);
    setText(draft.text);
    setVisibility(normalizeVisibility(draft.visibility));
    setPoll(draft.poll);
    setLocation(draft.location);
    setDraftsOpen(false);
  };

  const deleteDraft = (id: string) => {
    removeSavedDraft(id);
    if (id === draftId) {
      setDraftId(null);
      setText("");
      setPoll(null);
      setLocation(null);
    }
  };

  const handlePost = async () => {
    if (!socket) return;
    if (scheduledFor && poll?.expiresAt && new Date(poll.expiresAt).getTime() <= new Date(scheduledFor).getTime()) {
      toast.error("The poll closes before the post is published.");
      return;
    }
    setIsPosting(true);

    try {
      // Replies take the audience of the post they answer; the server decides, this is only the default.
      const audience = resolveAudience({ Visibility: type === "comment" ? "everyone" : visibility });
      const gifPayload = gif
        ? {
            provider: "klipy" as const,
            kind: gif.kind,
            slug: gif.item.slug,
            url: gif.item.url,
            title: gif.item.title,
            width: gif.item.width,
            height: gif.item.height,
          }
        : undefined;
      let media: string[] = [];
      if (files.length > 0) {
        media = await Promise.all(
          files.map(async (file) => {
            const response = await fetch("/api/upload", {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
              },
              body: S3UploadBody({
                filename: file!.name,
                contentType: file!.type,
                bucketName: BUCKETNAME.ARTICLE,
              }),
            });

            if (!response.ok) {
              throw new Error("Failed to upload image");
            }

            const { url, fields } = await response.json();
            const formData1 = new FormData();

            for (const key in fields) {
              formData1.append(key, fields[key]);
            }

            formData1.append("file", file);

            const uploadResponse = await fetch(url, {
              method: "POST",
              body: formData1,
            });

            if (!uploadResponse.ok) {
              throw new Error("Failed to upload image");
            }
            return s3ObjectUrl(url, fields.key);
          })
        );
      }

      if (type === "quote") {
        if (!post) return;
        const quote: Partial<ClientPostSchema> = {
          ...audience,
          Caption: text,
          Image: media,
          Code: "",
          ...(gifPayload ? { Gif: gifPayload } : {}),
          OriginalPostId: post.PostID,
        };

        socket.emit("reactToPost(share)", {
          action: "share",
          type: "quote",
          post: quote,
        });
      } else {
        if (!post && type === "comment") return;
        const Post: ClientPostSchema = {
          _id: "",
          UserId: "",
          DisplayPicture: "",
          NameOfPoster: "",
          Verified: false,
          TimeOfPost: new Date().toISOString(),
          Visibility: audience.Visibility,
          Caption: text,
          Image: media,
          IsFollowing: false,
          NoOfLikes: 0,
          Liked: false,
          NoOfComment: 0,
          NoOfShares: 0,
          NoOfBookmarks: 0,
          Bookmarked: false,
          Username: "",
          PostID: "",
          Code: "",
          WhoCanComment: audience.WhoCanComment,
          Shared: false,
          Type: type,
          ParentId: post ? post.PostID : "",
          ...(poll ? { Poll: poll } : {}),
          ...(location ? { Location: location } : {}),
          ...(scheduledFor && type === "post" ? { scheduledFor } : {}),
          ...(gifPayload ? { Gif: gifPayload } : {}),
        };
        socket.emit("post", Post);
      }
      if (draftId) removeSavedDraft(draftId);
      // The composer may unmount before the next render, so reset what the draft flush reads too.
      latest.current = { ...latest.current, draftId: null, text: "", poll: null, location: null };
      setDraftId(null);
      setText("");
      setPoll(null);
      setLocation(null);
      setScheduledFor(null);
      // KLIPY asks to be told when one of its GIFs is shared.
      if (gif) reportKlipyShare(gif.kind, gif.item.slug, gif.customerId, gif.query);
      setGif(null);
      onPosted?.(type);
    } catch (error: any) {
      console.log(error);
    } finally {
      setFiles([]);
      if (type === "post") navigate();
      else onOpenChange(false);
      setIsPosting(false);
    }
  };

  useEffect(() => {
    if (!open && (pathname?.includes("/compose/post") || searchParams?.get("composeComment"))) {
      router.back();
    }
  }, [open]);

  if (!userdata._id) {
    if (children) {
      return (
        <>
          {children}
          <SignInPrompt open={open} onClose={() => onOpenChange(false)} />
        </>
      );
    }
    return <SignInPrompt open={open} onClose={() => onOpenChange(false)} />;
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {children ? <DialogTrigger asChild>{children}</DialogTrigger> : null}
      <DialogContent className="dialogCloseBtnHide flex flex-col overflow-auto bg-white mb:h-full mb:w-screen mb:max-w-none dark:bg-zinc-900">
        <DialogHeader className="dark:text-white">
          <DialogTitle className="text-center" />
          <DialogDescription>
            <span className="flex items-center justify-between">
              <DialogClose className="transform rounded-full p-2 transition-all duration-200 hover:scale-110 hover:bg-gray-800 dark:text-white">
                <X size={16} />
              </DialogClose>
              <span className="flex items-center gap-1">
                {type === "post" && <ScheduledTrigger onClick={() => setScheduledListOpen(true)} />}
                <DraftsTrigger count={drafts.length} onClick={() => setDraftsOpen(true)} />
              </span>
            </span>
          </DialogDescription>
        </DialogHeader>
        <div className="max-h-80 overflow-auto p-1 mb:max-h-none">
          {post && type === "comment" && (
            <>
              <MiniPostCard type={type} post={post} />
              <div className="my-2 text-sm text-gray-500">
                Replying to <span className="font-bold text-brand">@{post.Username}</span>
              </div>
            </>
          )}

          {/* User Info and Dropdown */}
          <div className="flex items-center space-x-3">
            <div className="size-10 overflow-hidden rounded-full">
              {userdata.displayPicture ? (
                <img
                  src={userdata.displayPicture}
                  alt="Profile"
                  className="size-full object-cover"
                />
              ) : (
                <Skeleton className="size-full object-cover" />
              )}
            </div>
            {type !== "comment" && (
              <Select
                onValueChange={(v) => v && setVisibility(normalizeVisibility(v))}
                value={visibility}
                items={{ everyone: "Everyone", friends: "Friends", me: "Only me" }}
              >
                <SelectTrigger aria-label="Who can see this post" className="h-8 max-w-[140px] rounded-2xl">
                  <SelectValue placeholder="Everyone" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="everyone">Everyone</SelectItem>
                  <SelectItem value="friends">Friends</SelectItem>
                  <SelectItem value="me">Only me</SelectItem>
                </SelectContent>
              </Select>
            )}
          </div>

          <Input
            accept=".jpg, .jpeg, .png, .gif, .mp4, .mov, .webm, .mp3, .wav, .ogg"
            id="mediaInput"
            ref={imageInputRef}
            type="file"
            multiple
            onChange={handleFiles}
            className="hidden"
          />

          <Input
            accept="audio/*,.mp3,.m4a,.aac,.wav,.ogg,.flac"
            id="audioInput"
            type="file"
            multiple
            onChange={handleFiles}
            className="hidden"
          />

          {/* Comment Input */}
          <TextAreaBox
            ref={textAreaRef}
            value={text}
            onChange={setText}
            highlightColor="var(--brand)"
            minHeight={60}
            maxHeight={400}
            charLimit={textLimit}
            spellCheck
            placeholder="What's on your mind?"
            fontFamily="myCustomFont, myCustomFont Fallback"
            className="mt-2 w-full grow resize-none border-none bg-transparent px-4 py-2 text-sm text-black! focus:border-b focus:border-brand focus:outline-hidden dark:text-white! dark:caret-white!"
            textareaClassName="caret-black! dark:caret-white! placeholder:text-black! dark:placeholder:text-slate-200!"
          />

          {/* Fullscreen Image Modal */}
          {fullscreenImage && (
            <Dialog open={!!fullscreenImage} onOpenChange={closeFullscreen}>
              <DialogContent className="dialogCloseBtnHide flex h-screen max-w-none items-center justify-center gap-0 border-0 bg-transparent">
                <DialogTitle className="text-center" />
                <DialogClose className="absolute right-4 top-4 text-white">
                  <X size={24} />
                </DialogClose>
                <img
                  src={fullscreenImage}
                  alt="Fullscreen"
                  className="max-h-full max-w-full object-contain"
                />
              </DialogContent>
            </Dialog>
          )}

          {poll && (
            <div className="relative mt-2 rounded-xl border border-border/70 p-3 text-sm">
              <button
                type="button"
                aria-label="Remove poll"
                onClick={() => setPoll(null)}
                className="absolute right-2 top-2 rounded-full p-1 hover:bg-gray-100 dark:hover:bg-zinc-800"
              >
                <X size={14} />
              </button>
              <p className="pr-6 font-semibold">{poll.question}</p>
              <ul className="mt-2 space-y-1">
                {poll.options.map((option, i) => (
                  <li key={i} className="rounded-lg border px-3 py-1.5 dark:border-zinc-600">
                    {option}
                  </li>
                ))}
              </ul>
              <p className="mt-1 text-xs text-gray-500">
                {poll.multiple ? "Multiple answers" : "Single answer"}
                {poll.expiresAt ? ` · closes ${new Date(poll.expiresAt).toLocaleDateString()}` : ""}
              </p>
            </div>
          )}
          {gif && (
            <div className="relative mt-2 inline-block">
              <GifMessage item={gif.item} sticker={gif.kind === "stickers"} />
              <button
                type="button"
                aria-label="Remove GIF or sticker"
                onClick={() => setGif(null)}
                className="absolute right-1 top-1 rounded-full bg-black/55 p-1 text-white hover:bg-black/70"
              >
                <X size={14} />
              </button>
            </div>
          )}
          {location && (
            <div className="mt-2 inline-flex items-center gap-1 rounded-full bg-brand/10 py-1 pl-2 pr-1 text-sm text-brand">
              <MapPin size={14} />
              <span className="max-w-[240px] truncate">{location.name}</span>
              <button
                type="button"
                aria-label="Remove location"
                onClick={() => setLocation(null)}
                className="rounded-full p-0.5 hover:bg-brand/20"
              >
                <X size={14} />
              </button>
            </div>
          )}
          {scheduledFor && (
            <div className="mt-2 inline-flex items-center gap-1 rounded-full bg-brand/10 py-1 pl-2 pr-1 text-sm text-brand">
              <Clock4 size={14} />
              <span>Goes live {formatScheduled(scheduledFor)}</span>
              <button
                type="button"
                aria-label="Remove schedule"
                onClick={() => setScheduledFor(null)}
                className="rounded-full p-0.5 hover:bg-brand/20"
              >
                <X size={14} />
              </button>
            </div>
          )}
          <SchedulePostDialog
            open={scheduleOpen}
            onOpenChange={setScheduleOpen}
            value={scheduledFor}
            onSave={(iso) => setScheduledFor(iso)}
          />
          <ScheduledPostsDialog open={scheduledListOpen} onOpenChange={setScheduledListOpen} />
          <LocationPicker
            key={locationDialogOpen ? "location-open" : "location-closed"}
            open={locationDialogOpen}
            onOpenChange={setLocationDialogOpen}
            onSelect={setLocation}
            initial={location}
          />
          <PostDraftsDialog
            open={draftsOpen}
            onOpenChange={setDraftsOpen}
            drafts={drafts}
            activeId={draftId}
            onOpen={openDraft}
            onDelete={deleteDraft}
            onDeleteAll={() => {
              clearScope();
              setDraftId(null);
              setDraftsOpen(false);
            }}
          />
          <PollCreator
            key={pollDialogOpen ? "poll-open" : "poll-closed"}
            open={pollDialogOpen}
            onOpenChange={setPollDialogOpen}
            onCreate={setPoll}
            initial={poll}
          />

          {/** Media */}
          {files.length > 0 && (
            <div className="overflow-x-auto">
              <div className="status flex w-fit items-center justify-center gap-4 p-2">
                {files.map((file, index) => (
                  <div key={index} className={`group relative ${file.type.startsWith("audio/") ? "w-72" : "w-52"}`}>
                    {file.type.startsWith("image/") ? (
                      <>
                        <img
                          src={URL.createObjectURL(file)}
                          alt={file.name}
                          className="h-40 w-full rounded-lg object-cover"
                          onClick={() => handleImageClick(file)}
                        />
                        <CropMediaInterface files={files} setFiles={setFiles} imageIndex={index}>
                          <button className="absolute left-2 top-2 rounded-full bg-black/50 p-1 text-white opacity-0 transition-opacity group-hover:opacity-100 mb:opacity-100">
                            <Paintbrush size={16} />
                          </button>
                        </CropMediaInterface>
                      </>
                    ) : file.type.startsWith("video/") ? (
                      <video
                        src={URL.createObjectURL(file)}
                        className="h-40 w-full rounded-lg object-cover"
                        controls
                      />
                    ) : file.type.startsWith("audio/") ? (
                      <LocalAudioPreview file={file} />
                    ) : null}
                    <button
                      onClick={() => {
                        const newFiles = files.filter((_, i) => i !== index);
                        setFiles(newFiles);
                      }}
                      className="absolute right-2 top-2 rounded-full bg-black/50 p-1 text-white opacity-0 transition-opacity group-hover:opacity-100 mb:opacity-100"
                    >
                      <X size={16} />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Post Card */}
          {post && type !== "comment" && <MiniPostCard post={post} />}
        </div>

        <div className="sticky bottom-0 space-y-2">
          {/* Who sees and replies */}
          {type !== "comment" && (
            <div className="flex items-center space-x-2 bg-white text-brand dark:bg-zinc-900">
              <CircleAlert size={16} />
              <span>{VISIBILITY_NOTE[visibility]}</span>
            </div>
          )}

          {/* Character Counter */}
          <div
            className={`mb-2 flex justify-end text-sm text-gray-500 ${text.length > textLimit ? "text-red-500" : ""}`}
          >
            <span>
              {text.length > textLimit ? "You have reached the text characters limit! • " : ""}
              {text.length}/{textLimit}
            </span>
          </div>

          <DialogFooter className="bg-white dark:bg-zinc-900">
            {/* Bottom Toolbar */}
            <div className="flex-1 border-t border-gray-800 py-3">
              <div className="grid grid-cols-2 gap-8 mb:grid-cols-1">
                <div className="flex items-center justify-between">
                  {buttons.map((button, index) => (
                    <Tooltip key={button.label + index}>
                      <TooltipTrigger asChild>
                        {button.id === "gif" && !button.disable ? (
                          <span className="inline-flex">
                            <ExpressionPicker
                              only="gif"
                              userId={String(userdata._id)}
                              triggerClassName="text-brand hover:bg-brand/90 group p-2 rounded-full transition-all duration-200"
                              onEmoji={() => {}}
                              onGif={pickGif}
                            >
                              <button.icon size={16} className="group-hover:text-white" />
                            </ExpressionPicker>
                          </span>
                        ) : button.id === "emoji" ? (
                          <EmojiPicker
                            triggerClassName="text-brand hover:bg-brand/90 group p-2 rounded-full transition-all duration-200"
                            onChange={(emoji: string) => setText((prev) => prev + emoji)}
                          >
                            <button.icon size={16} className="group-hover:text-white " />
                          </EmojiPicker>
                        ) : (
                          <button
                            onClick={button.action}
                            aria-label={button.label}
                            disabled={button.disable}
                            className={`group rounded-full p-2 transition-all duration-200 ${button.disable ? "pointer-events-none text-brand/15" : " text-brand"} hover:bg-brand/90`}
                          >
                            <button.icon size={16} className="group-hover:text-white" />
                          </button>
                        )}
                      </TooltipTrigger>
                      <TooltipContent className="shadow-lg">
                        <span>{button.label}</span>
                      </TooltipContent>
                    </Tooltip>
                  ))}
                </div>

                <Button
                  disabled={isButtonDisabled}
                  onClick={handlePost}
                  className="my-2 w-full transform rounded-full bg-brand px-6 py-2 font-bold text-white transition-all duration-200 hover:scale-105 hover:bg-brand/60 tablets:my-0 tablets:w-auto"
                >
                  {isPosting ? "Sending..." : scheduledFor && type === "post" ? "Schedule" : type === "post" ? "Post" : type === "comment" ? "Reply" : "Repost"}
                  {isPosting && <Loader2 className="ml-2 animate-spin" size={16} />}
                </Button>
              </div>
            </div>
          </DialogFooter>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export default function PostMaker(props: PostMakerClientProps) {
  return (
    <Suspense fallback={<></>}>
      <PostMakerClient {...props} />
    </Suspense>
  );
}

function MiniPostCard({
  post,
  type = "post",
}: {
  post: ClientPostSchema;
  type?: ClientPostSchema["Type"];
}): ReactNode {
  const [time, setTime] = useState("");

  useEffect(() => {
    if (!post) return;

    const interval = setInterval(() => {
      setTime(updateLiveTime("getlivetime", post.TimeOfPost));
    }, 1000);
    return () => clearInterval(interval); // This is important to clear the interval when the component unmounts
  }, [post, post.TimeOfPost]);

  return (
    <div className="rounded-xl border border-gray-500 p-4">
      <div className="flex items-start space-x-3">
        <div className="size-10 shrink-0 overflow-hidden rounded-full">
          <img src={post.DisplayPicture} alt={post.Username} className="size-full object-cover" />
        </div>
        <div className={`flex-1 ${type !== "comment" ? "grid" : ""} grid-cols-2 gap-2`}>
          <div className="col-span-2 flex flex-wrap items-center">
            <span className="mr-1 truncate font-bold dark:text-white">{post.NameOfPoster}</span>
            {post.Verified && (
              <svg className="size-4 fill-current text-brand" viewBox="0 0 24 24">
                <path d="M22.5 12.5c0-1.58-.875-2.95-2.148-3.6.154-.435.238-.905.238-1.4 0-2.21-1.71-3.998-3.818-3.998-.47 0-.92.084-1.336.25C14.818 2.415 13.51 1.5 12 1.5s-2.816.917-3.437 2.25c-.415-.165-.866-.25-1.336-.25-2.11 0-3.818 1.79-3.818 4 0 .494.083.964.237 1.4-1.272.65-2.147 2.018-2.147 3.6 0 1.495.782 2.798 1.942 3.486-.02.17-.032.34-.032.514 0 2.21 1.708 4 3.818 4 .47 0 .92-.086 1.335-.25.62 1.334 1.926 2.25 3.437 2.25 1.512 0 2.818-.916 3.437-2.25.415.163.865.248 1.336.248 2.11 0 3.818-1.79 3.818-4 0-.174-.012-.344-.033-.513 1.158-.687 1.943-1.99 1.943-3.484zm-6.616-3.334l-4.334 6.5c-.145.217-.382.334-.625.334-.143 0-.288-.04-.416-.126l-.115-.094-2.415-2.415c-.293-.293-.293-.768 0-1.06s.768-.294 1.06 0l1.77 1.767 3.825-5.74c.23-.345.696-.436 1.04-.207.346.23.44.696.21 1.04z" />
              </svg>
            )}
            <span className="ml-1 text-gray-500">
              @{post.Username} · {time}
            </span>
          </div>

          {post.Caption ? (
            <p
              className={`mb-2 text-sm dark:text-white ${post.Image.length > 0 ? "" : "col-span-2"} whitespace-pre-wrap`}
            >
              {post.Caption.length > 250
                ? renderTextWithLinks(post.Caption.substring(0, 250)) + "..."
                : renderTextWithLinks(post.Caption)}
            </p>
          ) : null}
          {/* {showMore} */}
          {post.Image.length > 0 && type !== "comment" && (
            <ThreadsSlide
              className={`overflow-auto rounded-lg ${!post.Caption.length ? "col-span-2" : ""}`}
              postData={post}
            />
          )}
        </div>
      </div>
    </div>
  );
}

export function SignInPrompt({ open, onClose }: { open: boolean; onClose: () => void }) {
  const router = useRouter();
  const { userdata } = useUser();

  useEffect(() => {
    if (userdata._id) {
      onClose();
    }
  }, [userdata, onClose]);

  return (
    <Dialog open={open} onOpenChange={onClose}>
      <DialogContent className="bg-white dark:bg-zinc-900">
        <DialogTitle className="text-center font-bold text-brand">Sign In Required</DialogTitle>
        <DialogDescription className="mt-2 text-center text-gray-500">
          You need to sign in or sign up to create a post.
        </DialogDescription>
        <DialogFooter className="mt-4 flex justify-center">
          <Button onClick={() => router.push("/signin")} className="bg-brand text-white">
            Sign In
          </Button>
          <Button onClick={() => router.push("/signup")} className="ml-2 bg-gray-500 text-white">
            Sign Up
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
