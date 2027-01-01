/**
 * Client-safe user types that don't import server-side dependencies
 */

import { ObjectId } from "bson";

import type { TeamAccess } from "@/lib/teamRules";

import { PasskeyCredential } from "./passkey";

/**
 * Defines the possible types of accounts.
 * Based on the JSON, we assume this is an ORGANIZATION.
 */

export enum AccountType {
  // eslint-disable-next-line no-unused-vars
  HUMAN = "human",
  // eslint-disable-next-line no-unused-vars
  ORGANIZATION = "organization",
  // eslint-disable-next-line no-unused-vars
  BOT = "bot",
}

export type UserRole = "user" | "admin";

export type Theme = "system" | "light" | "dark";

export interface User {
  _id: ObjectId | string;
  bio?: string;
  confirmationToken?: string;
  coverPhoto?: string;
  dob?: string;
  displayPicture: string;
  email: string;
  firstname: string;
  followers?: number;
  /** Posts and quote posts the user has made (not comments or plain reposts). */
  postCount?: number;
  following?: number;
  isEmailConfirmed?: boolean;
  isFollowing?: boolean;
  isPrivate?: boolean;
  /** Profile of a private account: the viewer follows it (or owns it), so its posts are visible. */
  canViewContent?: boolean;
  /** Private account only: the viewer may start a DM (they follow it, or it follows them). */
  canMessage?: boolean;
  /** The viewer asked to follow this private account and is waiting for approval. */
  isRequested?: boolean;
  lastLogin?: string;
  lastname: string;
  lastResetAttempt?: {
    [x: string]: string;
  };
  lastSeen?: string;
  lastUpdate?: string[];
  location?: string;
  name: string;
  providers: Record<
    string,
    {
      id: string | undefined;
      lastUsed: string;
    }
  >;
  resetAttempts?: number;
  /** Set only directly in the database. Never writable from the client. */
  role?: UserRole;
  suspended?: boolean;
  /** Set by an admin: the account can read but not post, send or change anything. */
  readOnly?: boolean;
  theme?: Theme;
  /** Phone bottom bar style and labels (see lib/bottomBarStore.ts). */
  bottomBar?: { style: "classic" | "pill" | "floating" | "indicator"; labels: boolean };
  time: string;
  userId: string;
  username: string;
  usernameChangedAt?: string;
  verified: boolean;
  /** Who the badge is for; only set while verified. */
  verifiedKind?: "individual" | "organization";
  verifiedGovernment?: boolean;
  website?: string;
  accountType: AccountType;
  passkeys?: PasskeyCredential[]; // WebAuthn credentials
}

/** Someone as affiliation lists show them. */
export type AffiliatePerson = { _id: string; name: string; username: string; displayPicture: string; verified: boolean };

export interface UserData extends User {
  _id: string;
  /** Profile page only: the verified organization this person belongs to. */
  affiliation?: AffiliatePerson;
  /** Set while a team member is acting as this organization: what they may do, and who they are. */
  team?: TeamAccess & { member: { name: string; username: string } };
  /** Profile page only, for verified organizations: how many people it lists. */
  affiliateCount?: number;
}

export interface UserDataPartial extends Partial<UserData> {
  displayPicture: string;
}
