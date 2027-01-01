import { Db, MongoClient, ObjectId, ServerApiVersion } from "mongodb";
import { IResult } from "ua-parser-js";

import { UserSchema } from "./class/User";
import type { PollVoteSchema } from "./types/poll";
import { StatusLikeSchema, StatusSchema, StatusViewerSchema } from "./types/status";
import {
  AnnouncementSchema,
  AttachmentSchema,
  BlockedUserSchema,
  MutedUserSchema,
  ChatDataServer,
  ChatInviteSchema,
  ChatParticipant,
  ChatSettings,
  HiddenTrendSchema,
  InAppNotificationSchema,
  MessageSchema,
  PostBookmarkSchema,
  PostLikesSchema,
  PostSchema,
  PushSubscriptionSchema,
  Reaction,
  ReadReceipt,
  UserSettings,
} from "./types/type";

export interface FollowersSchema {
  followerId: string;
  followedId: string;
  time: string;
  follow?: true;
}

/** A follow waiting for the approval of a private account. Becomes a `Followers` row when accepted. */
export interface FollowRequestSchema {
  requesterId: string;
  targetId: string;
  time: string;
}

export interface TokensSchema {
  _id: ObjectId;
  userId: string;
  /** SHA-256 of the session token. The token itself is never stored. */
  tokenHash?: string;
  /** Rows from before hashing carry the raw token until they are used or migrated. */
  token?: string;
  deviceInfo: IResult;
  createdAt: string;
  expiresAt: string;
  /** Last time the session was used, updated at most every few minutes. */
  lastActiveAt?: string;
  /** Address and rough place the sign-in came from (the host's geo headers; absent when unknown). */
  ip?: string;
  location?: { city?: string; country?: string };
  /** How it was started: password, password_2fa, passkey or google. */
  method?: string;
  /** A team session: `userId` is the organization, this is the member using it... */
  actorId?: string;
  /** ...and this is the hash of the member's own session it came from. It ends with that one. */
  parentHash?: string;
}

export interface VideoSchema {
  _id: ObjectId;
  userId: string;
  video: string;
}

const uri = process.env.MONGOLINK || "";

let client: MongoClient | null = null;
let clientPromise: Promise<MongoClient> | null = null;

const options = {
  serverApi: {
    version: ServerApiVersion.v1,
    deprecationErrors: true,
  },
  connectTimeoutMS: 60000,
  socketTimeoutMS: 60000,
  maxPoolSize: 50,
  minPoolSize: 5,
  maxIdleTimeMS: 60000,
  waitQueueTimeoutMS: 30000,
};

function ensureClientPromise(): Promise<MongoClient> {
  if (!clientPromise) {
    if (!uri) {
      throw new Error("Please add your MongoDB URI to .env");
    }
    if (process.env.NODE_ENV === "development") {
      const globalWithMongo = global as typeof globalThis & {
        _mongoClientPromise?: Promise<MongoClient>;
      };
      if (!globalWithMongo._mongoClientPromise) {
        client = new MongoClient(uri, options);
        globalWithMongo._mongoClientPromise = client.connect();
      }
      clientPromise = globalWithMongo._mongoClientPromise;
    } else {
      client = new MongoClient(uri, options);
      clientPromise = client.connect();
    }
  }
  return clientPromise!;
}

export async function getMongoClient() {
  const promise = ensureClientPromise();
  if (!client || !client.connect) {
    client = await promise;
  }
  return client;
}
/**
 * Client class for interacting with MongoDB collections
 */
export class MongoDBClient {
  private client!: MongoClient;
  private db!: Db;

  /**
   * Creates a new MongoDB client instance
   * @param dbName Database name from env vars or empty string
   */
  constructor(private dbName: string = process.env.MONGODB_DATABASE || "") {
    this.dbName = dbName;
  }

  /**
   * Initializes the MongoDB connection
   * @returns This client instance
   */
  async init() {
    this.client = await getMongoClient();
    this.db = this.client.db(this.dbName || undefined);
    return this;
  }

  /**
   * Gets the MongoDB database instance
   * @returns The database instance
   */
  async getDb() {
    return this.db;
  }

  /**
   * Gets the followers collection
   * @returns Collection for storing follower relationships
   */
  followers() {
    return this.db.collection<FollowersSchema>("Followers");
  }

  /** Follows waiting for a private account's approval. */
  followRequests() {
    return this.db.collection<FollowRequestSchema>("Follow_Requests");
  }

  /**
   * Gets the posts collection
   * @returns Collection for storing user posts
   */
  posts() {
    return this.db.collection<PostSchema>("Posts");
  }

  /**
   * Gets the posts anlytics collection
   * @returns Collection for storing posts analytics
   */
  postsAnalytics() {
    return this.db.collection("Post_Analytics");
  }

  /**
   * Gets the post bookmarks collection
   * @returns Collection for storing bookmarked posts
   */
  postsBookmarks() {
    return this.db.collection<PostBookmarkSchema>("Posts_Bookmarks");
  }

  /**
   * Gets the post comments collection
   * @returns Collection for storing post comments
   */
  postsComments() {
    return this.db.collection<PostSchema>("Posts_Comments");
  }

  /**
   * Gets the post likes collection
   * @returns Collection for storing post likes
   */
  postsLikes() {
    return this.db.collection<PostLikesSchema>("Posts_Likes");
  }

  /**
   * Gets the post shares collection
   * @returns Collection for storing shared posts
   */
  postsShares() {
    return this.db.collection<PostSchema>("Posts_Shares");
  }

  /**
   * Gets the tokens collection
   * @returns Collection for storing authentication tokens
   */
  tokens() {
    return this.db.collection<TokensSchema>("Tokens");
  }

  /**
   * Gets the user feedback collection
   * @returns Collection for storing user feedback
   */
  userFeedback() {
    return this.db.collection("User_Feedback");
  }

  supportTickets() {
    return this.db.collection("Support_Tickets");
  }

  /**
   * Gets the users collection
   * @returns Collection for storing user profiles
   */
  users() {
    return this.db.collection<UserSchema>("Users");
  }

  /**
   * Gets the videos collection
   * @returns Collection for storing video content
   */
  videos() {
    return this.db.collection<VideoSchema>("Videos");
  }

  /**
   * Gets the chat messages collection
   * @returns Collection for storing chat messages
   */
  chatMessages() {
    return this.db.collection<MessageSchema>("Chat_Messages");
  }

  /**
   * Gets the chat settings collection
   * @returns Collection for storing chat configuration
   */
  chatSettings() {
    return this.db.collection<ChatSettings>("Chat_Settings");
  }

  /**
   * Gets the chat participants collection
   * @returns Collection for storing chat member info
   */
  chatParticipants() {
    return this.db.collection<ChatParticipant>("Chat_Participants");
  }

  /**
   * Gets the chats collection
   * @returns Collection for storing chat metadata
   */
  chats() {
    return this.db.collection<ChatDataServer>("Chats");
  }

  /**
   * Gets the chat invite links collection
   * @returns Collection for storing hashed group invite tokens
   */
  chatInvites() {
    return this.db.collection<ChatInviteSchema>("Chat_Invites");
  }

  /**
   * Gets the chat reactions collection
   * @returns Collection for storing message reactions
   */
  chatReactions() {
    return this.db.collection<Reaction>("Chat_Reactions");
  }

  /**
   * Gets the read receipts collection
   * @returns Collection for storing message read status
   */
  readReceipts() {
    return this.db.collection<ReadReceipt>("Chat_Read_Receipts");
  }

  /**
   * Gets the user settings collection
   * @returns Collection for storing user preferences
   */
  userSettings() {
    return this.db.collection<UserSettings>("User_Settings");
  }

  /**
   * Gets the push subscriptions collection
   * @returns Collection for storing browser push subscriptions
   */
  pushSubscriptions() {
    return this.db.collection<PushSubscriptionSchema>("Push_Subscriptions");
  }

  /**
   * Gets users blocked by (or blocking) other users.
   * @returns Collection for push suppression and profile block state
   */
  blockedUsers() {
    return this.db.collection<BlockedUserSchema>("Blocked_Users");
  }

  /**
   * Gets the accounts a user has muted: their posts stay out of the muter's feeds, nothing else changes.
   * @returns Collection of mute rows
   */
  mutedUsers() {
    return this.db.collection<MutedUserSchema>("Muted_Users");
  }

  /**
   * Gets admin-published announcements shown to all users.
   * @returns Collection for site-wide announcements
   */
  announcements() {
    return this.db.collection<AnnouncementSchema>("Announcements");
  }

  /**
   * Gets the words, phrases and hashtags admins keep off the public trends list.
   * @returns Collection of hidden trend terms, one row per term key
   */
  hiddenTrends() {
    return this.db.collection<HiddenTrendSchema>("Hidden_Trends");
  }

  /**
   * Gets the in-app notification inbox collection.
   * @returns Collection for persisted notification events
   */
  notifications() {
    return this.db.collection<InAppNotificationSchema>("Notifications");
  }

  /**
   * Gets the files collection
   * @returns Collection for storing files
   */
  files() {
    return this.db.collection<AttachmentSchema>("Files");
  }

  pollVotes() {
    return this.db.collection<PollVoteSchema>("Poll_Votes");
  }

  statuses() {
    return this.db.collection<StatusSchema>("Statuses");
  }

  statusViewers() {
    return this.db.collection<StatusViewerSchema>("Status_Viewers");
  }

  statusLikes() {
    return this.db.collection<StatusLikeSchema>("Status_Likes");
  }
}

// For testing purposes
export async function closeMongoConnection() {
  if (client) {
    await client.close();
    client = null;
  }
}

export default clientPromise as unknown as Promise<MongoClient> | null;
