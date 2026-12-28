"use client";

import { createContext, useContext } from "react";

import type {
  CallChatType,
  CallPeerInfo,
  CallPerson,
  CallState,
  CallType,
} from "@/lib/call/callState";

export interface StartCallInput {
  roomId: string;
  targetUserId?: string;
  callType: CallType;
  chatType: CallChatType;
  /** Who is being called, shown on the calling screen. */
  peer: CallPeerInfo;
}

/** A group call that is live right now and can be joined. */
export interface GroupCallInfo {
  callId: string;
  callType: CallType;
  count: number;
  max: number;
}

export type StartPeopleCallInput = {
  callType: CallType;
  people: CallPerson[];
  /** Make a link too; then `people` may be empty. */
  withLink?: boolean;
  /** Called once the call is really under way (not when offline or already in a call). */
  onStart?: () => void;
};

/** What a call link leads to. */
export type CallLinkInfo = { callId: string; callType: CallType; host: { name: string; avatar?: string } };

export interface CallContextValue {
  state: CallState;
  localStream: MediaStream | null;
  /** Remote media by participant user id. */
  remoteStreams: Record<string, MediaStream>;
  /** Live group calls by chat id (for the "join call" banner). */
  groupCalls: Record<string, GroupCallInfo>;
  joinGroupCall: (input: { roomId: string; name: string; avatar?: string }) => Promise<void>;
  startCall: (input: StartCallInput) => Promise<void>;
  /** Call people who need no chat in common. */
  startPeopleCall: (input: StartPeopleCallInput) => Promise<void>;
  /** Ring more people into the current call (only one started with `startPeopleCall`). */
  addPeople: (people: CallPerson[]) => void;
  /** Make the current call's link; it lands in `state.link`. */
  createLink: () => void;
  /** Let in (or turn away) someone who came from the link. */
  answerAsking: (userId: string, accepted: boolean) => void;
  /** Join from a link, once let in. */
  joinFromLink: (info: CallLinkInfo) => Promise<void>;
  acceptCall: () => Promise<void>;
  declineCall: () => void;
  endCall: () => void;
  toggleMute: () => void;
  toggleCamera: () => void;
  setMinimized: (value: boolean) => void;
  /** Make a feed the main picture (a user id or SELF_FEED), or null for the default view. */
  focusFeed: (id: string | null) => void;
  /** Id of the camera in use ("" until known). */
  cameraId: string;
  /** Where the sound goes ("" = the system default): a speaker, or on Android the microphone it follows. */
  outputId: string;
  switchCamera: (deviceId: string) => Promise<void>;
  setOutputDevice: (deviceId: string) => void;
  /** The chosen speaker could not be used. */
  onOutputError: () => void;
}

export const CallContext = createContext<CallContextValue | null>(null);

export function useCall(): CallContextValue {
  const context = useContext(CallContext);
  if (!context) throw new Error("useCall must be used within a CallProvider");
  return context;
}

/** Like useCall, but returns null outside a provider (e.g. while the socket is still connecting). */
export function useOptionalCall(): CallContextValue | null {
  return useContext(CallContext);
}
