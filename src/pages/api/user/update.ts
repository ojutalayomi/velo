import { ObjectId } from "mongodb";
import type { NextApiRequest, NextApiResponse } from "next";

import { verifyToken } from "@/lib/auth";
import { isBottomBarPrefs } from "@/lib/bottomBarStore";
import { acceptAllRequests } from "@/lib/followRequests";
import { MongoDBClient } from "@/lib/mongodb";
import { isStalePendingSignup, purgePendingSignup } from "@/lib/pendingSignups";
import { isReservedUsername, USERNAME_REGEX, USERNAME_RULE_MESSAGE } from "@/lib/usernameRules";
import { isAllowedCoverPhoto, isAllowedProfilePicture } from "@/lib/signupRules";
import { announceProfileUpdate, emitViaSocketServer } from "@/lib/socket";
import { logTeamAction } from "@/lib/team";
import { TEAM_REFUSED } from "@/lib/teamAccess";
import { teamAccess } from "@/lib/teamAccessState";
import { Payload } from "@/lib/types/type";
import { checkNameChange, isApprovedUsername, settleNames } from "@/lib/verification";
import { accountNames } from "@/lib/verificationRules";

const USERNAME_COOLDOWN_MS = 30 * 24 * 60 * 60 * 1000;

type Validator = (_value: unknown) => string | null; // returns an error message or null

const isString = (v: unknown): v is string => typeof v === "string";
const imageUrl = (v: unknown) => isString(v) && /^https?:\/\/\S+$/.test(v);

const validators: Record<string, Validator> = {
  name: (v) =>
    !isString(v) || !v.trim() || v.trim().length > 50 ? "Name must be 1-50 characters" : null,
  bio: (v) => (!isString(v) || v.length > 160 ? "Bio must be at most 160 characters" : null),
  location: (v) =>
    !isString(v) || v.length > 30 ? "Location must be at most 30 characters" : null,
  website: (v) => {
    if (!isString(v) || v.length > 200) return "Invalid website";
    if (!v.trim()) return null;
    try {
      const u = new URL(v.trim());
      return u.protocol === "http:" || u.protocol === "https:" ? null : "Invalid website";
    } catch {
      return "Invalid website";
    }
  },
  displayPicture: (v) => (v === "" || imageUrl(v) ? null : "Invalid profile picture URL"),
  coverPhoto: (v) => (v === "" || imageUrl(v) ? null : "Invalid cover photo URL"),
  dob: (v) => {
    if (!isString(v)) return "Invalid date of birth";
    if (v === "") return null;
    const d = new Date(v);
    const now = new Date();
    if (isNaN(d.getTime()) || d > now || d.getFullYear() < now.getFullYear() - 120)
      return "Invalid date of birth";
    return null;
  },
  isPrivate: (v) => (typeof v === "boolean" ? null : "isPrivate must be a boolean"),
  theme: (v) =>
    v === "light" || v === "dark" || v === "system" ? null : "Invalid theme",
  bottomBar: (v) => (isBottomBarPrefs(v) ? null : "Invalid bottom bar"),
  username: (v) =>
    !isString(v) || !USERNAME_REGEX.test(v)
      ? USERNAME_RULE_MESSAGE
      : null,
};

// Only these keys can ever be written by a client.
const EDITABLE = Object.keys(validators);

export default async function handle(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "PUT") {
    return res.status(405).json({ message: "Method Not Allowed" });
  }

  try {
    const cookie = decodeURIComponent(req.cookies.velo_12 ? req.cookies.velo_12 : "").replace(
      /"/g,
      ""
    );
    const payload = (await verifyToken(cookie)) as unknown as Payload;
    if (!payload) {
      return res.status(401).json({ message: "Unauthorized" });
    }

    const body = req.body && typeof req.body === "object" ? { ...req.body } : {};
    if (payload.by) {
      // How the app looks on a member's device is not the organization's setting; nothing to save.
      const looks = body.theme !== undefined || body.bottomBar !== undefined;
      delete body.theme;
      delete body.bottomBar;
      if (looks && !EDITABLE.some((key) => body[key] !== undefined)) return res.status(200).json({ message: "Saved on this device" });
      if ((await teamAccess(payload._id, payload.by))?.role !== "admin") return res.status(403).json({ message: TEAM_REFUSED });
    }
    const set: Record<string, unknown> = {};

    // Apply only fields that were actually sent, validating each one.
    for (const key of EDITABLE) {
      if (body[key] === undefined) continue;
      const error = validators[key](body[key]);
      if (error) return res.status(400).json({ message: error });
      // Rebuilt from the two known fields so nothing extra is stored.
      set[key] =
        key === "bottomBar"
          ? { style: body[key].style, labels: body[key].labels }
          : isString(body[key])
            ? (body[key] as string).trim()
            : body[key];
    }

    // Keep firstname/lastname in sync with name (first word / the rest).
    if (typeof set.name === "string") {
      const [first, ...rest] = (set.name as string).split(/\s+/);
      set.firstname = first;
      set.lastname = rest.join(" ");
    }

    if (!Object.keys(set).length) {
      return res.status(400).json({ message: "Nothing to update" });
    }

    const db = await new MongoDBClient().init();
    const users = db.users();
    const _id = new ObjectId(payload._id);

    const currentUser = await users.findOne({ _id });
    if (!currentUser) {
      return res.status(404).json({ message: "User not found" });
    }

    // The badge vouches for the name, and going private changes who sees everything: both are the owner's call.
    if (payload.by) {
      const now = accountNames(currentUser);
      const changesName =
        (typeof set.name === "string" && set.name !== now.name) || (typeof set.username === "string" && set.username !== now.username);
      if (changesName || (set.isPrivate !== undefined && set.isPrivate !== Boolean(currentUser.isPrivate))) {
        return res.status(403).json({ message: "Only the owner of this account can change that." });
      }
    }

    // A new picture must be one we stored. Sending back what the account already has is always fine
    // (accounts made with Google start with Google's picture, and the edit form sends it again).
    const imageRules = { displayPicture: isAllowedProfilePicture, coverPhoto: isAllowedCoverPhoto } as const;
    for (const key of ["displayPicture", "coverPhoto"] as const) {
      const next = set[key];
      if (typeof next !== "string" || next === (currentUser[key] ?? "")) continue;
      if (!imageRules[key](next)) {
        return res.status(400).json({ message: key === "displayPicture" ? "Invalid profile picture URL" : "Invalid cover photo URL" });
      }
    }

    // Username changes: unique, not reserved, and rate-limited.
    if (typeof set.username === "string" && set.username !== currentUser.username) {
      const username = set.username as string;
      if (isReservedUsername(username)) {
        return res.status(400).json({ message: "That username is not available" });
      }
      const last = (currentUser as { usernameChangedAt?: string }).usernameChangedAt;
      if (
        last &&
        Date.now() - new Date(last).getTime() < USERNAME_COOLDOWN_MS &&
        !(await isApprovedUsername(payload._id, username))
      ) {
        return res
          .status(429)
          .json({ message: "You can only change your username once every 30 days" });
      }
      const taken = await users.findOne({
        username: { $regex: `^${username}$`, $options: "i" },
        _id: { $ne: _id },
      });
      // A name held only by a sign-up nobody confirmed (for over a day) is free to take.
      if (taken && !(isStalePendingSignup(taken) && (await purgePendingSignup(db, taken)))) {
        return res.status(409).json({ message: "That username is not available" });
      }
      set.usernameChangedAt = new Date().toISOString();
    } else {
      delete set.username;
    }

    const lastUpdate = currentUser.lastUpdate || [];
    lastUpdate.push(new Date().toISOString());

    // The badge vouches for a name, so a new one takes it off until an admin has looked.
    const names = accountNames(currentUser);
    const next = accountNames({ ...currentUser, ...set });
    const renamed = names.name !== next.name || names.username !== next.username;
    const { watched, removeBadge } = renamed
      ? await checkNameChange(payload._id, { ...currentUser }, next)
      : { watched: false, removeBadge: false };

    try {
      await users.updateOne(
        { _id },
        {
          $set: {
            ...set,
            ...(removeBadge ? { verified: false } : {}),
            lastUpdate,
            noOfUpdates: (currentUser.noOfUpdates || 0) + 1,
          },
        }
      );
    } finally {
      if (watched) await settleNames(payload._id);
    }

    // Chats already open on other people's screens still show the old name and picture.
    const newPicture = set.displayPicture !== undefined && set.displayPicture !== (currentUser.displayPicture ?? "");
    if (renamed || newPicture) await announceProfileUpdate(payload._id);

    // Going public leaves nothing to approve: whoever was waiting now follows.
    if (set.isPrivate === false && currentUser.isPrivate) {
      const accepted = await acceptAllRequests(db, payload._id, new Date().toISOString());
      for (const requesterId of accepted.slice(0, 100)) {
        try {
          await emitViaSocketServer(payload._id, "followRequestAccepted", { requesterId });
        } catch (error) {
          console.error("Could not tell a requester they were accepted:", error);
        }
      }
    }

    const updatedUser = await users.findOne(
      { _id },
      {
        projection: {
          password: 0,
          confirmationToken: 0,
          signUpCount: 0,
          loginToken: 0,
          password_reset_time: 0,
          lastResetAttempt: 0,
          resetAttempts: 0,
          resetToken: 0,
          resetTokenExpiry: 0,
          passkeys: 0,
        },
      }
    );

    await logTeamAction(payload._id, payload.by, "profile");
    if (payload.by && updatedUser) updatedUser.email = "";
    return res.status(200).json({ data: updatedUser, message: "Profile updated successfully" });
  } catch (error) {
    console.error("Error updating user:", error);
    return res.status(500).json({ message: "Internal Server Error" });
  }
}
