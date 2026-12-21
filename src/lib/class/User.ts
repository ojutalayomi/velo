import { serialize } from "cookie";
import { SignJWT } from "jose";
import { ObjectId } from "mongodb";
import { NextApiResponse } from "next";
import { UAParser } from "ua-parser-js";

import { hashSecret } from "../accountTokens";
import { hasBotHandle } from "../botAccount";
import { MongoDBClient } from "../mongodb";
import {
  SESSION_COOKIE,
  SESSION_JWT_EXPIRY,
  SESSION_MS,
  sessionCookieOptions,
} from "../sessionCookie";
import { AccountSuspendedError, isUserSuspended } from "../suspension";
import { ChatParticipant, ChatType, NewChatSettings } from "../types/type";
import { PasskeyChallenge, PasskeyCredential } from "../types/passkey";
import { User, Theme, AccountType } from "../types/user";
import type { SessionOrigin, SignInMethod } from "../sessionMeta";
export interface UserSchema extends User {
  _id: ObjectId;
  password: string;
  password_reset_time?: string;
  signUpCount?: number;
  resetToken?: string;
  resetTokenExpiry?: number;
  confirmationToken?: string;
  loginToken?: string;
  noOfUpdates?: number;
  passkeys?: PasskeyCredential[];
  passkeyChallenge?: PasskeyChallenge;
}

/**
 * Represents a user object based on the provided MongoDB document structure.
 */
export class SocialMediaUser implements UserSchema {
  private isNull: boolean;
  // MONGODB METADATA
  public readonly _id: ObjectId;

  // CORE IDENTITY & AUTHENTICATION
  public readonly userId: string; // Used internally and consistently
  public username: string; // Unique public handle
  public email: string;
  public password: string; // The hashed password (named 'password' in JSON)
  public readonly time: string; // Initial creation time (named 'time' in JSON)
  public lastLogin: string;
  public password_reset_time: string | undefined;
  public resetAttempts: number;
  public confirmationToken: string | undefined;
  public isEmailConfirmed: boolean;
  public loginToken: string | undefined;
  public resetToken: string | undefined;
  public resetTokenExpiry: number | undefined;
  public lastResetAttempt: Record<string, string> | undefined;
  public providers: Record<string, any>; // For third-party auth (Google)
  public signUpCount: number;

  // PUBLIC PROFILE INFORMATION
  public name: string; // Full display name (matches 'Google Gemini')
  public firstname: string;
  public lastname: string;
  public bio: string;
  public displayPicture: string; // URL for profile photo
  public coverPhoto: string; // URL for banner/cover image
  public website: string;
  public location: string;
  public dob: string; // Date of birth (string, likely empty if not set)

  // SOCIAL METRICS & STATUS
  public followers: number; // Count of followers
  public following: number; // Count of accounts this user follows
  public noOfUpdates: number; // Count of posts/updates
  public lastUpdate: any[]; // Array for tracking update history/metadata
  public isPrivate: boolean; // Account visibility setting
  public verified: boolean; // A boolean flag for verified status

  // FRONTEND/THEME PREFERENCES
  public theme: Theme;

  // UI/RELATIONSHIP STATES (Often calculated on-the-fly, but stored here)
  public isFollowing: boolean; // Indicates if the *requesting* user follows this user

  // EXTENDED FIELD (Inferred from object context)
  public readonly accountType: AccountType = AccountType.HUMAN;
  // You could infer 'ORGANIZATION' based on 'Google Gemini' name and content
  public passkeys: PasskeyCredential[];

  constructor(input: (UserSchema & { accountType?: AccountType }) | null | undefined) {
    // A look-up that found nobody is passed straight in; `isUserNull()` says so.
    this.isNull = input === null || input === undefined;
    const data = (input ?? {}) as UserSchema & { accountType?: AccountType };
    this._id = data._id || new ObjectId();
    this.userId = data.userId;
    this.username = data.username;
    this.email = data.email;
    this.password = data.password;
    this.time = data.time;
    this.lastLogin = data.lastLogin || "";

    // Profile
    this.name = data.name;
    this.firstname = data.firstname;
    this.lastname = data.lastname;
    this.bio = data.bio || "";
    this.displayPicture = data.displayPicture || "";
    this.coverPhoto = data.coverPhoto || "";
    this.website = data.website || "";
    this.location = data.location || "";
    this.dob = data.dob || "";

    // Metrics
    this.followers = data.followers || 0;
    this.following = data.following || 0;
    this.noOfUpdates = data.noOfUpdates || 0;
    this.lastUpdate = data.lastUpdate || [];
    this.isPrivate = data.isPrivate || false;
    this.verified = data.verified || false;

    // Auth & Status
    this.confirmationToken = data.confirmationToken;
    this.isEmailConfirmed = data.isEmailConfirmed || false;
    this.loginToken = data.loginToken;
    this.resetToken = data.resetToken;
    this.resetTokenExpiry = data.resetTokenExpiry;
    this.lastResetAttempt = data.lastResetAttempt;
    this.password_reset_time = data.password_reset_time;
    this.resetAttempts = data.resetAttempts || 0;
    this.providers = data.providers;
    this.signUpCount = data.signUpCount || 0;
    this.passkeys = data.passkeys || [];

    // Preferences
    this.theme = data.theme ?? ("system" as Theme);
    this.isFollowing = data.isFollowing || false;

    // Inferred/Default Type
    this.accountType = data.accountType || this.inferAccountType(data);
  }

  // Only runs for accounts with no stored accountType. Explicit signals only, never loose substrings.
  private inferAccountType(data: UserSchema): AccountType {
    const aiBotId = process.env.AI_BOT_USER_ID;
    if ((aiBotId && String(data._id) === aiBotId) || hasBotHandle(data.name, data.username)) {
      return AccountType.BOT;
    }
    if (data.verified && data.website) {
      // A common pattern for brands/public figures
      return AccountType.ORGANIZATION;
    }
    return AccountType.HUMAN;
  }

  /**
   * Check if the user is null
   * @returns boolean
   */
  public isUserNull() {
    return this.isNull;
  }

  /**
   * Get the client safe data of the user
   * @returns UserSchema
   */
  public getClientSafeData() {
    return {
      _id: this._id,
      userId: this.userId,
      username: this.username,
      name: this.name,
      firstname: this.firstname,
      lastname: this.lastname,
      bio: this.bio,
      displayPicture: this.displayPicture,
      coverPhoto: this.coverPhoto,
      website: this.website,
      location: this.location,
      followers: this.followers,
      following: this.following,
      noOfUpdates: this.noOfUpdates,
      isPrivate: this.isPrivate,
      verified: this.verified,
      isFollowing: this.isFollowing,
      accountType: this.accountType,
    };
  }

  /**
   * Get all the data of the user
   * @returns UserSchema
   */
  private getAllData(): UserSchema {
    return {
      _id: this._id,
      userId: this.userId,
      username: this.username,
      email: this.email,
      password: this.password,
      time: this.time,
      lastLogin: this.lastLogin,
      confirmationToken: this.confirmationToken || "",
      isEmailConfirmed: this.isEmailConfirmed,
      loginToken: this.loginToken || "",
      resetToken: this.resetToken || "",
      resetTokenExpiry: this.resetTokenExpiry || undefined,
      lastResetAttempt: this.lastResetAttempt || undefined,
      password_reset_time: this.password_reset_time || "",
      resetAttempts: this.resetAttempts,
      providers: this.providers,
      signUpCount: this.signUpCount,
      theme: this.theme,
      isFollowing: this.isFollowing,
      accountType: this.accountType,
      name: this.name,
      firstname: this.firstname,
      lastname: this.lastname,
      bio: this.bio,
      displayPicture: this.displayPicture,
      coverPhoto: this.coverPhoto,
      website: this.website,
      location: this.location,
      dob: this.dob,
      followers: this.followers,
      following: this.following,
      noOfUpdates: this.noOfUpdates,
      lastUpdate: this.lastUpdate,
      isPrivate: this.isPrivate,
      verified: this.verified,
    };
  }

  /**
   * Store the user in the database
   * @param db
   * @returns UserSchema
   */
  public async storeInDB(db: MongoDBClient) {
    await db.users().insertOne(this.getAllData());
    return this.getClientSafeData();
  }

  /**
   * Create a personal chat for the user
   * @param db
   * @returns
   */
  public async createPersonalChatForUser(db: MongoDBClient) {
    if (this.isUserNull()) {
      throw new Error("User _id is required to create a personal chat");
    }
    const userIdStr = this._id.toString();
    const userName = typeof this.name === "string" ? this.name : "";
    const userDisplayPicture = typeof this.displayPicture === "string" ? this.displayPicture : "";
    const newID = new ObjectId();

    const chatSettings: NewChatSettings = {
      _id: new ObjectId(),
      chatId: newID.toString(),
      isMuted: false,
      isPinned: false,
      isArchived: false,
      notificationSound: "",
      notificationVolume: 0,
      wallpaper: "",
      theme: "light",
      members: [userIdStr],
      isBlocked: false,
      lastSeen: new Date().toISOString(),
    };

    const chat = {
      _id: newID,
      name: { [userIdStr]: userName },
      chatType: "Personal" as ChatType,
      groupDescription: "",
      groupDisplayPicture: "",
      verified: false,
      adminIds: [userIdStr],
      isPrivate: false,
      timestamp: new Date().toISOString(),
      lastUpdated: new Date().toISOString(),
      lastMessageId: "",
    };

    const participant: ChatParticipant = {
      _id: new ObjectId(),
      unreadCount: 0,
      favorite: false,
      pinned: false,
      deleted: false,
      archived: false,
      chatSettings,
      displayPicture: userDisplayPicture,
      userId: userIdStr,
      chatId: chat._id.toString(),
      chatType: "Personal",
    };

    await db.chats().insertOne(chat);
    await db.chatParticipants().insertOne(participant);

    return chat;
  }

  /**
   * Set the session for the user
   * @param db
   * @param userAgent - User agent string for device detection
   * @param api - API type ("app" or "page")
   * @param res - NextApiResponse for pages API
   * @param setCookie - Function to set cookies (for app router)
   * @returns
   */
  public async setSession(
    db: MongoDBClient,
    userAgent?: string,
    api?: "app" | "page",
    res?: NextApiResponse,
    setCookie?: (name: string, value: string, options: any) => void,
    /** Where and how this sign-in happened, kept on the session row so the owner can recognise it. */
    meta?: SessionOrigin & { method?: SignInMethod }
  ) {
    // Every way of signing in ends here, so this is the one place that refuses a suspended account.
    if (await isUserSuspended(this._id.toString(), { fresh: true })) throw new AccountSuspendedError();

    const tokenCollection = db.tokens();
    const secret = new TextEncoder().encode(process.env.JWT_SECRET);
    const token = await new SignJWT({ _id: this._id.toString() })
      .setProtectedHeader({ alg: "HS256" })
      .setExpirationTime(SESSION_JWT_EXPIRY)
      .sign(secret);

    // Extract device information
    const uaString = userAgent || "";
    const parser = new UAParser(uaString);
    const deviceInfo = parser.getResult();

    await tokenCollection.insertOne({
      _id: new ObjectId(),
      userId: this._id.toString(),
      // Only the hash is kept: the database must not hold anything that can be used to sign in.
      tokenHash: hashSecret(token),
      deviceInfo,
      createdAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + SESSION_MS).toISOString(),
      ...(meta?.ip ? { ip: meta.ip } : {}),
      ...(meta?.location ? { location: meta.location } : {}),
      ...(meta?.method ? { method: meta.method } : {}),
    });

    const cookieOptions = sessionCookieOptions();

    if (api === "page") {
      res?.setHeader("Set-Cookie", serialize(SESSION_COOKIE, token, cookieOptions));
      return;
    }

    if (setCookie) {
      setCookie(SESSION_COOKIE, token, cookieOptions);
    }
  }
}
