/* eslint-disable react/jsx-handler-names */
/* eslint-disable @next/next/no-img-element */
import { CameraCapture } from "@/components/camera/CameraCapture";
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
  Camera,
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
import { useCaptionLimit } from "@/hooks/useCaptionLimit";
import { useGlobalFileStorage } from "@/hooks/useFileStorage";
import { useNavigateWithHistory } from "@/hooks/useNavigateWithHistory";
import { BUCKETNAME, S3UploadBody, s3ObjectUrl } from "@/lib/types/s3";
import { PostLocation, ClientPostSchema } from "@/lib/types/type";
import { FILE_VALIDATION_CONFIG, formatFileSize, generateObjectId, validateFile } from "@/lib/utils";
import { uploadVideoThumbnail, videoThumbnail } from "@/lib/videoThumbnail";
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
  const { files, setFiles } = useGlobalFileStorage();
  const [visibility, setVisibility] = useState<PostVisibility>("everyone");
  // const [errors, setErrors] = useState([""]);
  const [cameraOpen, setCameraOpen] = useState(false);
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
  const textLimit = useCaptionLimit(userdata.verified, open);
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
      id: "camera",
      icon: Camera,
      label: "Take a photo",
      action: () => setCameraOpen(true),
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
    const newFiles = Array.from(e.target.files ?? []);
    e.target.value = ""; // so choosing the same file again still counts
    if (newFiles.length) addFiles(newFiles);
  }

  /** Attaches files next to the ones already there, whether they were chosen or just photographed. */
  function addFiles(newFiles: File[]): void {
    if (gif) {
      toast.warning("Warning", { description: "Remove the GIF or sticker to add photos, videos or audio." });
      return;
    }

    const validationErrors: string[] = [];
    const validFiles: File[] = [];

    // Check total number of files
    if (files.length >= FILE_VALIDATION_CONFIG.maxFiles) {
      toast.error("Warning", {
        description: `Maximum ${FILE_VALIDATION_CONFIG.maxFiles} files allowed`,
      });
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
      const next = [...files, ...validFiles];
      setFiles(next);
      // Explore shows a post's first item, so that is the one that needs a picture. Start on it now.
      if (type !== "comment") void videoThumbnail(next[0]);
    }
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
      // Goes up beside the video. It never fails the post: at worst there is no thumbnail.
      const thumbnailUpload = type === "comment" ? undefined : uploadVideoThumbnail(files[0]);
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

      const thumbnail = await thumbnailUpload;

      if (type === "quote") {
        if (!post) return;
        const quote: Partial<ClientPostSchema> = {
          ...audience,
          Caption: text,
          Image: media,
          ...(thumbnail ? { Thumbnail: thumbnail } : {}),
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
          ...(thumbnail ? { Thumbnail: thumbnail } : {}),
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
          <SignInPrompt open={open} onClose={() => onOpenChange(false)} backToClose={type !== "post"} />
        </>
      );
    }
    return <SignInPrompt open={open} onClose={() => onOpenChange(false)} backToClose={type !== "post"} />;
  }

  const titleText = type === "post" ? "New post" : type === "comment" ? "Reply" : "Quote";
  const actionText = isPosting
    ? "Sending..."
    : scheduledFor && type === "post"
      ? "Schedule"
      : type === "post"
        ? "Post"
        : type === "comment"
          ? "Reply"
          : "Repost";
  const overLimit = text.length > textLimit;
  const iconBtn =
    "flex size-9 items-center justify-center rounded-full text-brand transition-colors hover:bg-brand/10 focus-visible:outline-2 focus-visible:outline-brand disabled:pointer-events-none disabled:text-brand/30";
  const removeBtn =
    "absolute right-2 top-2 flex size-7 items-center justify-center rounded-full bg-black/60 text-white transition-opacity hover:bg-black/75 focus-visible:outline-2 focus-visible:outline-white";
  const chip =
    "inline-flex items-center gap-1 rounded-full bg-brand/10 py-1 pl-2.5 pr-1 text-sm text-brand";

  return (
    // A new post lives at /compose/post, so Back already closes it; comments and quotes have no address.
    <Dialog open={open} onOpenChange={onOpenChange} backToClose={type !== "post"}>
      {children ? <DialogTrigger asChild>{children}</DialogTrigger> : null}
      <DialogContent className="dialogCloseBtnHide flex max-h-[90dvh] flex-col gap-0 overflow-hidden rounded-2xl border-border bg-background p-0 text-foreground sm:max-w-xl mb:h-dvh mb:max-h-none mb:w-screen mb:max-w-none mb:rounded-none">
        {/* Header: close, what this is, and the main action */}
        <DialogHeader className="flex shrink-0 flex-row items-center justify-between gap-2 border-b border-border px-3 pb-2.5 pt-[max(0.625rem,env(safe-area-inset-top))] text-left">
          <DialogClose
            aria-label="Close"
            className="flex size-9 items-center justify-center rounded-full transition-colors hover:bg-foreground/10 focus-visible:outline-2 focus-visible:outline-brand"
          >
            <X size={18} />
          </DialogClose>
          <DialogTitle className="text-base font-semibold">{titleText}</DialogTitle>
          <DialogDescription className="sr-only">
            Write and publish. Drafts are saved automatically.
          </DialogDescription>
          <span className="size-9" aria-hidden />
        </DialogHeader>

        {/* Scrolling body */}
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
          {post && type === "comment" && (
            <>
              <MiniPostCard type={type} post={post} />
              <p className="my-3 text-sm text-muted-foreground">
                Replying to <span className="font-semibold text-brand">@{post.Username}</span>
              </p>
            </>
          )}

          <div className="flex items-center gap-3">
            <div className="size-10 shrink-0 overflow-hidden rounded-full">
              {userdata.displayPicture ? (
                <img src={userdata.displayPicture} alt="Profile" className="size-full object-cover" />
              ) : (
                <Skeleton className="size-full" />
              )}
            </div>
            <div className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-2 gap-y-1">
              {type !== "comment" ? (
                <Select
                  onValueChange={(v) => v && setVisibility(normalizeVisibility(v))}
                  value={visibility}
                  items={{ everyone: "Everyone", friends: "Friends", me: "Only me" }}
                >
                  <SelectTrigger
                    aria-label="Who can see this post"
                    className="h-8 w-auto max-w-[150px] gap-1 rounded-full border-brand/40 bg-brand/5 px-3 text-xs font-semibold text-brand"
                  >
                    <SelectValue placeholder="Everyone" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="everyone">Everyone</SelectItem>
                    <SelectItem value="friends">Friends</SelectItem>
                    <SelectItem value="me">Only me</SelectItem>
                  </SelectContent>
                </Select>
              ) : (
                <span />
              )}
              <span className="flex items-center">
                {type === "post" && <ScheduledTrigger onClick={() => setScheduledListOpen(true)} />}
                <DraftsTrigger count={drafts.length} onClick={() => setDraftsOpen(true)} />
              </span>
            </div>
          </div>

          <TextAreaBox
            ref={textAreaRef}
            value={text}
            onChange={setText}
            highlightColor="var(--brand)"
            minHeight={120}
            maxHeight={360}
            charLimit={textLimit}
            spellCheck
            placeholder={type === "comment" ? "Post your reply" : "What's on your mind?"}
            fontFamily="myCustomFont, myCustomFont Fallback"
            className="mt-3 w-full grow resize-none border-none bg-transparent px-0 py-1 text-base text-black! focus:outline-hidden dark:text-white! dark:caret-white!"
            textareaClassName="caret-black! dark:caret-white! placeholder:text-slate-500! dark:placeholder:text-slate-400!"
          />

          <Input
            accept=".jpg, .jpeg, .png, .gif, .mp4, .mov, .webm, .mp3, .wav, .ogg"
            id="mediaInput"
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

          {/* What is attached */}
          <div className="mt-2 space-y-3">
            {files.length > 0 && (
              <div className="-mx-1 overflow-x-auto px-1">
                <div className="status flex w-fit snap-x items-center gap-3 py-1">
                  {files.map((file, index) => (
                    <div
                      key={index}
                      className={`group relative snap-start ${file.type.startsWith("audio/") ? "w-72" : "w-48"}`}
                    >
                      {file.type.startsWith("image/") ? (
                        <>
                          <img
                            src={URL.createObjectURL(file)}
                            alt={file.name}
                            className="h-40 w-full cursor-zoom-in rounded-xl object-cover"
                            onClick={() => handleImageClick(file)}
                          />
                          <CropMediaInterface files={files} setFiles={setFiles} imageIndex={index}>
                            <button
                              aria-label="Edit photo"
                              className="absolute left-2 top-2 flex size-7 items-center justify-center rounded-full bg-black/60 text-white opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100 mb:opacity-100"
                            >
                              <Paintbrush size={14} />
                            </button>
                          </CropMediaInterface>
                        </>
                      ) : file.type.startsWith("video/") ? (
                        <video
                          src={URL.createObjectURL(file)}
                          className="h-40 w-full rounded-xl object-cover"
                          controls
                        />
                      ) : file.type.startsWith("audio/") ? (
                        <LocalAudioPreview file={file} />
                      ) : null}
                      <button
                        aria-label={`Remove ${file.name}`}
                        onClick={() => setFiles(files.filter((_, i) => i !== index))}
                        className={`${removeBtn} opacity-0 group-hover:opacity-100 focus-visible:opacity-100 mb:opacity-100`}
                      >
                        <X size={14} />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {gif && (
              <div className="relative inline-block overflow-hidden rounded-xl">
                <GifMessage item={gif.item} sticker={gif.kind === "stickers"} />
                <button
                  type="button"
                  aria-label="Remove GIF or sticker"
                  onClick={() => setGif(null)}
                  className={removeBtn}
                >
                  <X size={14} />
                </button>
              </div>
            )}

            {poll && (
              <div className="relative rounded-xl border border-border p-3 text-sm">
                <button
                  type="button"
                  aria-label="Remove poll"
                  onClick={() => setPoll(null)}
                  className="absolute right-2 top-2 flex size-7 items-center justify-center rounded-full hover:bg-foreground/10"
                >
                  <X size={14} />
                </button>
                <p className="flex items-center gap-1.5 pr-8 font-semibold">
                  <ChartBar size={14} className="text-brand" />
                  {poll.question}
                </p>
                <ul className="mt-2 space-y-1">
                  {poll.options.map((option, i) => (
                    <li key={i} className="rounded-lg border border-border px-3 py-1.5">
                      {option}
                    </li>
                  ))}
                </ul>
                <p className="mt-2 text-xs text-muted-foreground">
                  {poll.multiple ? "Multiple answers" : "Single answer"}
                  {poll.expiresAt ? ` · closes ${new Date(poll.expiresAt).toLocaleDateString()}` : ""}
                </p>
              </div>
            )}

            {(location || scheduledFor) && (
              <div className="flex flex-wrap gap-2">
                {location && (
                  <div className={chip}>
                    <MapPin size={14} />
                    <span className="max-w-[240px] truncate">{location.name}</span>
                    <button
                      type="button"
                      aria-label="Remove location"
                      onClick={() => setLocation(null)}
                      className="rounded-full p-1 hover:bg-brand/20"
                    >
                      <X size={14} />
                    </button>
                  </div>
                )}
                {scheduledFor && (
                  <div className={chip}>
                    <Clock4 size={14} />
                    <span>Goes live {formatScheduled(scheduledFor)}</span>
                    <button
                      type="button"
                      aria-label="Remove schedule"
                      onClick={() => setScheduledFor(null)}
                      className="rounded-full p-1 hover:bg-brand/20"
                    >
                      <X size={14} />
                    </button>
                  </div>
                )}
              </div>
            )}

            {post && type !== "comment" && <MiniPostCard post={post} />}
          </div>

          <CameraCapture open={cameraOpen} onOpenChange={setCameraOpen} onFiles={addFiles} />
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
        </div>

        {/* Footer: who sees it, tools, and the count */}
        <div className="shrink-0 border-t border-border bg-background px-3 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-2">
          <div className="mb-1 flex items-center justify-between gap-3 px-1">
            {type !== "comment" ? (
              <p className="flex min-w-0 items-center gap-1.5 text-xs text-brand">
                <CircleAlert size={14} className="shrink-0" />
                <span className="truncate">{VISIBILITY_NOTE[visibility]}</span>
              </p>
            ) : (
              <span />
            )}
            <span
              aria-live="polite"
              className={`shrink-0 text-xs tabular-nums ${overLimit ? "font-semibold text-red-500" : "text-muted-foreground"}`}
            >
              {overLimit ? "Too long · " : ""}
              {text.length}/{textLimit}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center overflow-x-auto">
              {buttons.map((button, index) => (
                <Tooltip key={button.label + index}>
                  <TooltipTrigger asChild>
                    {button.id === "gif" && !button.disable ? (
                      <span className="inline-flex">
                        <ExpressionPicker
                          only="gif"
                          userId={String(userdata._id)}
                          triggerClassName={iconBtn}
                          onEmoji={() => {}}
                          onGif={pickGif}
                        >
                          <button.icon size={18} />
                        </ExpressionPicker>
                      </span>
                    ) : button.id === "emoji" ? (
                      <EmojiPicker
                        triggerClassName={iconBtn}
                        onChange={(emoji: string) => setText((prev) => prev + emoji)}
                      >
                        <button.icon size={18} />
                      </EmojiPicker>
                    ) : (
                      <button
                        type="button"
                        onClick={button.action}
                        aria-label={button.label}
                        disabled={button.disable}
                        className={iconBtn}
                      >
                        <button.icon size={18} />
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
              disabled={isButtonDisabled || isPosting}
              onClick={handlePost}
              className="h-9 min-w-20 shrink-0 rounded-full bg-brand px-5 font-bold text-white transition-colors hover:bg-brand/85 disabled:opacity-40"
            >
              {actionText}
              {isPosting && <Loader2 className="ml-2 animate-spin" size={16} />}
            </Button>
          </div>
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
    <div className="rounded-xl border border-border p-4">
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
            <span className="ml-1 text-muted-foreground">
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

export function SignInPrompt({
  open,
  onClose,
  backToClose,
}: {
  open: boolean;
  onClose: () => void;
  backToClose?: boolean;
}) {
  const router = useRouter();
  const { userdata } = useUser();

  useEffect(() => {
    if (userdata._id) {
      onClose();
    }
  }, [userdata, onClose]);

  return (
    <Dialog open={open} onOpenChange={onClose} backToClose={backToClose}>
      <DialogContent className="bg-white dark:bg-zinc-950">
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
