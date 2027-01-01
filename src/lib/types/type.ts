import type { PollData } from "@/lib/polls";
import type { PinnedMessage } from "@/lib/pinRules";
import type { StatusReplyPreview } from "@/lib/types/status";
import { ObjectId } from "mongodb";

export interface User {
  name: string;
  id: number;
}

export interface NewChatSettings {
  _id: ObjectId; // Assuming ObjectId is converted to string
  chatId: string; // Reference to the chat in Chats collection

  // General settings
  isMuted: boolean;
  isPinned: boolean;
  isArchived: boolean;
  notificationSound: string; // Path to a sound file
  notificationVolume: number; // Volume level (0-100)
  wallpaper: string; // Path to an image file
  theme: "light" | "dark";

  // Specific to group chats
  members: string[]; // List of user IDs

  // Specific to direct messages
  isBlocked: boolean;
  lastSeen: string; // ISO timestamp of the last time the user was online
}

export interface Participant {
  id: string;
  lastMessageId: string;
  unreadCount: number;
  favorite: boolean;
  pinned: boolean;
  deleted: boolean;
  archived: boolean;
  chatSettings: NewChatSettings;
  displayPicture: string;
}

export interface ReadReceipt {
  _id: ObjectId;
  messageId: string;
  userId: string;
  chatId: string;
  /** Null until that user has actually read the message. */
  readAt: string | null;
}

export interface Reaction {
  _id: ObjectId;
  messageId: string;
  userId: string;
  reaction: string;
  timestamp: string;
}

export type ChatType = "Personal" | "DM" | "Group" | "Channels";
export type MessageType =
  | "Text"
  | "Image"
  | "Video"
  | "Audio"
  | "File"
  | "Location"
  | "Contact"
  | "Sticker"
  | "Poll"
  | "Call"
  | "VoiceNote"
  | "PollResponse"
  | "PollEnd"
  | "PollResult"
  | "PollResult"
  | "AnimatedGIF"
  | "Announcement"
  | "Link"
  | "Markdown";

export interface ChatData {
  _id: ObjectId | string;
  name: {
    [id: string]: string;
  };
  chatType: ChatType;
  groupDescription: string;
  groupDisplayPicture: string;
  verified: boolean;
  adminIds: string[];
  isPrivate: boolean;
  /** Announcement mode: only admins may post. */
  onlyAdminsCanSend?: boolean;
  /** Messages pinned for everyone in the chat, newest first. */
  pinnedMessages?: PinnedMessage[];
  timestamp: string;
  /** DMs only: the other person hides their last seen time. */
  lastSeenHidden?: boolean;
  lastMessageId: string;
  lastUpdated: string;
}

export interface ChatSettings {
  _id: ObjectId;
  chatId: string;
  // General settings
  isMuted: boolean;
  isPinned: boolean;
  isArchived: boolean;
  notificationSound: string; // Path to a sound file
  notificationVolume: number; // Volume level (0-100)
  wallpaper: string; // Path to an image file
  theme: "light" | "dark";

  // Specific to group chats
  isPrivate?: boolean;
  members: string[]; // List of user IDs
  adminIds?: string[]; // List of admin user IDs

  // Specific to direct messages
  isBlocked: boolean;
  lastSeen: string; // Timestamp of the last time the user was online
}

/** Fields an admin may change on a group chat via PUT /api/chats?id= */
export interface ChatUpdate {
  name?: { group: string };
  groupDescription?: string;
  groupDisplayPicture?: string;
  isPrivate?: boolean;
  /** Announcement mode: only admins may post. */
  onlyAdminsCanSend?: boolean;
}

export interface ChatAttributes {
  _id?: ObjectId; // Or string depending on your chat ID format
  name: string;
  lastMessage: string;
  timestamp: string; // Consider using a specific date/time type library
  unread: boolean;
  chatId?: string; // Optional chat ID
  chatType: ChatType;
  participants?: User[]; // Separate type for participants
  chatSettings?: ChatSettings; // Separate type for settings
  messageId?: string;
  senderId?: number; // Or string depending on your user ID format
  messageContent?: string;
  messageType: MessageType;
  isRead?: boolean;
  reactions?: any[]; // Consider a specific type if needed
  attachments?: any[]; // Consider a specific type if needed
  favorite?: boolean;
  pinned: boolean;
  deleted: boolean;
  archived: boolean;
  lastUpdated: string; // Consider using a specific date/time type library
}

export interface NewChatResponse {
  _id?: string | ObjectId | undefined; // Assuming ObjectId is converted to string
  name: string;
  lastMessageId: string;
  timestamp: string;
  unreadCounts: { [participantId: string]: number };
  chatType: ChatType;
  participants: string[];
  chatSettings: ChatSettings;
  lastUpdated: Date | string | undefined;
  displayPicture?: string;
}

export interface NewChat {
  _id?: string | ObjectId | undefined; // Assuming ObjectId is converted to string
  id?: string;
  name: { [id: string]: string };
  chatType: ChatType;
  groupDescription: string;
  groupDisplayPicture: string;
  participants: string[]; // Assuming participants are represented by their IDs
  participantsImg?: { [participantId: string]: string };
  lastMessageId: string; // Assuming ObjectId is converted to string
  unreadCounts: { [participantId: string]: number };
  favorite: boolean;
  pinned: boolean;
  deleted: boolean;
  archived: boolean;
  lastUpdated?: Date | undefined;
  timestamp?: Date | undefined;
}

export interface ChatParticipant {
  _id: ObjectId;
  chatId: string;
  unreadCount: number;
  favorite: boolean;
  pinned: boolean;
  deleted: boolean;
  archived: boolean;
  chatSettings: ChatSettings;
  displayPicture: string;
  userId: string;
  chatType: ChatType;
  /** Public profile, filled in when chats are fetched (not stored on the participant row). */
  name?: string;
  username?: string;
  verified?: boolean;
  /** Set for DM participants that are bot accounts (calls are not offered). */
  isBot?: boolean;
}

/** A group's invite link. Only the sha256 hash of the token is stored. */
export interface ChatInviteSchema {
  _id: ObjectId;
  chatId: string;
  tokenHash: string;
  enabled: boolean;
  createdBy: string;
  createdAt: Date;
  expiresAt: Date;
  maxUses: number | null;
  uses: number;
}

export type InviteBlockReason = "not_found" | "disabled" | "expired" | "full";

/** What an admin can see about an invite. Never includes the link itself. */
export interface ChatInviteMetadata {
  exists: boolean;
  enabled: boolean;
  expiresAt: string | null;
  maxUses: number | null;
  uses: number;
}

export interface ChatInvitePreview {
  valid: boolean;
  reason: InviteBlockReason | null;
  chatId: string;
  name: string;
  displayPicture: string;
  memberCount: number;
  isMember: boolean;
}

type Globals = "-moz-initial" | "inherit" | "initial" | "revert" | "revert-layer" | "unset";
export type UserSelect =
  | "text"
  | "none"
  | Globals
  | "auto"
  | "-moz-none"
  | "all"
  | "contain"
  | "element";

export type msgStatus = "sending" | "sent" | "delivered" | "failed";

export type Attachment = {
  key: string;
  name: string; // File name (e.g., "image.png")
  type: string; // MIME type (e.g., "image/png")
  data?: number[]; // File content as an array of bytes (Uint8Array converted to number[])
  url?: string;
  size?: number;
  lastModified?: string;
};

export type AttachmentSchema = {
  _id: ObjectId;
  url: string;
  key: string;
  name: string; // File name (e.g., "image.png")
  type: string; // MIME type (e.g., "image/png")
  size: number;
  uploadedAt: string;
};

export type Mention = {
  userId: string;
  username: string;
};

export type MentionNotification = {
  messageId: string;
  chatId: string;
  chatType: ChatType;
  mentionedBy: {
    userId: string;
    username: string;
    displayPicture: string;
  };
  content: string;
  timestamp: string;
};

export interface Message {
  _id?: ObjectId | string;
  chatId: string;
  sender: {
    id: string;
    name: string;
    displayPicture: string;
    username: string;
    verified: boolean;
  };
  receiverId: string;
  content: string;
  timestamp: string;
  /** Server-stamped on insert, delete and reaction changes; drives `since` syncs. */
  updatedAt?: string;
  isRead?: { [participantId: string]: boolean }; // Object with participant IDs as keys and their read status as values
  chatType: ChatType;
  messageType: MessageType;
  reactions: Reaction[];
  attachments: (Attachment | string)[];
  quotedMessageId: string;
  status: msgStatus;
  mentions?: Mention[];
  /** Set by the server on copies created by forwarding. */
  forwarded?: boolean;
  /** Set on a reply to someone's status; built by the server from the status itself. */
  statusReply?: StatusReplyPreview;
  /** A photo, video or voice note that each recipient can open once. Its file is never in the message. */
  viewOnce?: boolean;
  /** Ids of the people who have opened it. */
  viewOnceOpenedBy?: string[];
  /** The file has been deleted (everyone opened it, or 24 hours passed). */
  viewOnceGone?: boolean;
}

export interface MessageAttributes extends Message {
  _id: string;
  attachments: Attachment[];
}

export interface MessageSchema extends Message {
  _id: ObjectId;
  attachments: string[];
}

export interface Err {
  [x: string]: string;
}

export interface PostSchema_ {
  _id: {
    $oid: string;
  };
  DisplayPicture: string;
  NameOfPoster: string;
  Verified: boolean;
  TimeOfPost: string;
  Caption: string;
  Image: string[];
  IsFollowing?: boolean;
  NoOfLikes: {
    $numberInt: string;
  };
  Liked: boolean;
  NoOfComment: {
    $numberInt: string;
  };
  NoOfShares: {
    $numberInt: string;
  };
  NoOfBookmarks: {
    $numberInt: string;
  };
  Bookmarked: boolean;
  PostID: string;
  Code: string;
  WhoCanComment: string;
  Shared: boolean;
  Type: string;
  ParentId: string;
}

export interface ChatDataServer extends ChatData {
  _id: ObjectId;
}

export interface ChatDataClient extends ChatData {
  _id: string;
  participants: ChatParticipant[];
}

export type MessagesPaginationMeta = {
  skip: number;
  limit: number;
  hasMore: boolean;
};

export type AllChats = {
  chats: ChatDataClient[];
  chatSettings: {
    [key: string]: NewChatSettings;
  };
  messages?: MessageAttributes[];
  requestId: string;
  /** Server clock when the response was built; the cursor for the next `since` request. */
  serverTime?: string;
  pagination?: {
    messages: MessagesPaginationMeta;
  };
};

export type AllChatsServer = {
  chats: ChatDataServer[];
  chatSettings: {
    [key: string]: NewChatSettings;
  };
  messages?: MessageAttributes[];
  requestId: string;
  /** Server clock when the response was built; the cursor for the next `since` request. */
  serverTime?: string;
  pagination?: {
    messages: MessagesPaginationMeta;
  };
};

export interface NewChat_ {
  chat: ChatDataClient;
  chatSettings: ChatSettings;
  requestId: string;
  /** False when the socket announcement or first message could not be delivered. */
  announced?: boolean;
}

export interface ConvoType {
  id: string;
  type: string;
  name: string;
  adminIds: string[];
  /** Announcement mode: only admins may post. */
  onlyAdminsCanSend?: boolean;
  /** Messages pinned for everyone in the chat, newest first. */
  pinnedMessages?: PinnedMessage[];
  lastMessage: string;
  /** The latest message, so the list can show who sent it and whether it was read. */
  lastMessageId?: string;
  lastSenderId?: string;
  lastSenderName?: string;
  /** Someone other than the sender has read the latest message. */
  lastRead?: boolean;
  timestamp: string;
  /** DMs only: the other person hides their last seen time. */
  lastSeenHidden?: boolean;
  unread: number;
  displayPicture: string;
  description: string;
  verified: boolean;
  /** A DM with a bot account. */
  isBot?: boolean;
  /** Current public profile of each member, by user id: how senders are shown. */
  profiles?: Record<string, { name: string; username: string; displayPicture: string; verified: boolean }>;
  favorite: boolean;
  pinned: boolean;
  deleted: boolean;
  archived: boolean;
  lastUpdated: string;
  participants: string[];
  online: boolean;
  isTypingList: {
    id: string;
    name: string;
    displayPicture: string;
    username: string;
    isTyping: boolean;
    chatId: string;
  }[];
}

export type hook<P = any, Q = boolean, R = boolean> = {
  payload: P;
  suspense: Q;
  exit: R;
};

export type GoogleAuth = {
  User: {
    id: string;
    name: string;
    email: string;
    image: string;
  };
  Account: {
    provider: string;
    type: string;
    providerAccountId: string;
    access_token: string;
    expires_at: number;
    scope: string;
    token_type: string;
    id_token: string;
  };
  Profile: {
    iss: string;
    azp: string;
    aud: string;
    sub: string;
    email: string;
    email_verified: boolean;
    at_hash: string;
    name: string;
    picture: string;
    given_name: string;
    family_name: string;
    iat: number;
    exp: number;
  };
};
export type ReactionType = {
  type: "like" | "bookmark" | "unlike" | "unbookmark";
  key1: "Liked" | "Bookmarked";
  value1: boolean;
  key2: "NoOfLikes" | "NoOfBookmarks";
  value: "inc" | "dec";
  postId: string;
};
export interface ClientComponentsProps {
  children: React.ReactNode;
}
export interface ConvoTypeProp {
  conversations: ConvoType[];
}
export interface FileValidationConfig {
  maxFileSize: number; // in bytes
  maxTotalSize: number; // in bytes
  maxFiles: number;
  allowedFileTypes: string | string[];
}

export type TextOverlay = {
  id: string;
  text: string;
  x: number;
  y: number;
  color: string;
  fontSize: number;
  fontFamily: string;
  bold: boolean;
  italic: boolean;
  align: string;
  isDragging: boolean;
  dragOffset: { x: number; y: number };
};
export interface Payload {
  _id: string;
  /** Set when a team member is acting as the organization `_id`: the member's own account. */
  by?: string;
  exp: number;
}
/**
 * A post, comment or share as it is stored. Who wrote it is the `UserId` alone: the author's
 * name, picture and badge change, so they are read from the account when a post is sent out
 * (see `ClientPostSchema`).
 */
export interface PostSchema {
  _id: string;
  UserId: string;
  /** Set when the post is made, from the first link in `Image` ("none" without media); absent on posts older than the field until the backfill. */
  MediaKind?: "image" | "video" | "none";
  TimeOfPost: string;
  /** "none" only appears on posts saved before "me" existed: public, with replies off. */
  Visibility: "everyone" | "friends" | "me" | "none";
  Caption: string;
  Image: string[];
  /** A small JPEG of the first item in `Image` when that is a video. Absent on older posts and when it couldn't be made. */
  Thumbnail?: string;
  IsFollowing: boolean;
  NoOfLikes: number;
  Liked: boolean;
  NoOfComment: number;
  NoOfShares: number;
  NoOfBookmarks: number;
  Bookmarked: boolean;
  Username: string;
  PostID: string;
  Code: string;
  WhoCanComment: "everyone" | "friends" | "none";
  Shared: boolean;
  Type: "post" | "comment" | "repost" | "quote";
  ParentId: string;
  OriginalPostId?: string;
  /**
   * `false` when the author has switched off adding their posts to other people's status. Added when
   * a post is sent out (never stored); absent means allowed. See `lib/postSharing.ts`.
   */
  AllowStatusShare?: boolean;
  Poll?: PollData;
  Location?: PostLocation;
  /** When the author last changed the caption; absent when it never changed. */
  EditedAt?: string;
  /** Set while the post waits for its publish time (author's list only). */
  scheduledFor?: string;
  /** A GIF or sticker picked from KLIPY. It stays a link to KLIPY (its terms forbid copies). */
  Gif?: PostGif;
}

export interface PostGif {
  provider: "klipy";
  kind: "gifs" | "stickers";
  slug: string;
  url: string;
  title?: string;
  width?: number;
  height?: number;
}

/** The author's profile as posts show it, read from their account. */
export interface PostAuthor {
  NameOfPoster: string;
  Username: string;
  DisplayPicture: string;
  Verified: boolean;
}

/** A post as the client receives it: the stored post plus its author's current profile. */
export type ClientPostSchema = PostSchema & PostAuthor;

export interface PostLocation {
  name: string;
  lat?: number;
  lng?: number;
}

export interface PostInfo {
  _id: ObjectId;
  postId: string;
  userId: string;
  /** Denormalized for MongoDB `$text` on Posts_Bookmarks (set on bookmark + backfill). */
  searchText?: string;
}

export type PostBookmarkSchema = PostInfo;
export type PostLikesSchema = PostInfo;

export interface DndWindow {
  enabled: boolean;
  /** Local time in `HH:mm`, inclusive. */
  start: string;
  /** Local time in `HH:mm`, exclusive. */
  end: string;
  /** IANA time zone, e.g. `Europe/London`. */
  timezone: string;
}

export interface NotificationPreferences {
  messages: boolean;
  mentions: boolean;
  follows: boolean;
  calls: boolean;
  dnd: DndWindow;
  hideMessagePreview: boolean;
}

export interface UserSettings {
  _id?: ObjectId;
  userId?: string;
  notifications?: NotificationPreferences;
  twoFactorAuth: boolean;
  loginAlerts: boolean;
  showOnlineStatus: boolean;
  showLastSeen: boolean;
  showReadReceipts: boolean;
  showTypingStatus: boolean;
  /** Other people may add this user's messages and reels to their status. Defaults to true. */
  allowStatusSharing?: boolean;
}

export interface BlockedUserSchema {
  _id: ObjectId;
  blockerId: string;
  blockedId: string;
  createdAt: string;
}

export interface MutedUserSchema {
  _id: ObjectId;
  muterId: string;
  mutedId: string;
  createdAt: string;
}

export interface AnnouncementSchema {
  _id: ObjectId;
  title: string;
  message: string;
  url?: string;
  active: boolean;
  createdBy: string;
  createdAt: string;
  expiresAt?: string | null;
}

/** A word, phrase or hashtag an admin has taken off the public trends list. */
export interface HiddenTrendSchema {
  /** The term's `topicKey`, so a term is hidden once however it is written. */
  _id: string;
  /** The term as the admin entered it, for display. */
  term: string;
  reason?: string;
  hiddenBy: string;
  hiddenAt: string;
}

export type NotificationType =
  | "like"
  | "comment"
  | "follow"
  | "follow_request"
  | "follow_accepted"
  | "affiliation_invite"
  | "team_invite"
  | "mention";

export type NotificationTarget = "post" | "comment" | "chat_message" | "user" | "status";

export type NotificationTab = "all" | "mentions" | "verified";

export interface NotificationActor {
  id: string;
  name: string;
  username: string;
  displayPicture: string;
  verified: boolean;
}

export interface InAppNotificationSchema {
  _id: ObjectId;
  userId: string;
  actorId: string;
  actor: NotificationActor;
  type: NotificationType;
  targetType: NotificationTarget;
  targetId: string;
  groupKey: string;
  dedupeKey: string;
  url: string;
  snippet?: string;
  chatId?: string;
  chatType?: string;
  createdAt: Date;
  readAt: Date | null;
}

export interface NotificationGroup {
  groupKey: string;
  type: NotificationType;
  targetType: NotificationTarget;
  targetId: string;
  url: string;
  snippet?: string;
  latestAt: string;
  count: number;
  actorCount: number;
  unread: boolean;
  actors: NotificationActor[];
}

export interface PushSubscriptionKeys {
  p256dh: string;
  auth: string;
}

export interface PushSubscriptionSchema {
  _id: ObjectId;
  userId: string;
  endpoint: string;
  keys: PushSubscriptionKeys;
  expirationTime: number | null;
  userAgent: string;
  createdAt: string;
  updatedAt: string;
}
