export type CallType = "audio" | "video";
export type CallChatType = "DM" | "Group";

export type CallStatus =
  | "idle"
  | "outgoing" // we are ringing someone
  | "incoming" // someone is ringing us
  | "connecting" // answered, negotiating media
  | "connected"
  | "ended"; // brief "call ended" screen

export type CallEndReason =
  | "hangup"
  | "declined"
  | "timeout"
  | "busy"
  | "full"
  | "group-call-active"
  | "unavailable"
  | "already-in-call"
  | "failed"
  | "permission-denied";

export interface CallPeerInfo {
  id?: string;
  name: string;
  avatar?: string;
}

/** Everyone is connected to everyone else, so calls are small. The socket server enforces it. */
export const MAX_CALL_PEOPLE = 6;

/** Someone who can be rung. */
export interface CallPerson {
  id: string;
  name: string;
  avatar?: string;
}

export interface CallParticipant {
  name: string;
  avatar?: string;
  /** Media connection to this person is up. */
  connected: boolean;
  /** They turned their camera off (their video track is still there, but black). */
  cameraOff?: boolean;
}

export interface ActiveCallInfo {
  callId: string | null;
  roomId: string;
  chatType: CallChatType;
  callType: CallType;
  direction: "outgoing" | "incoming";
  peer: CallPeerInfo;
  /** Between hand-picked people: no chat behind it (`roomId` is empty) and more can be added. */
  people?: boolean;
  /** An incoming one: how many others are in it or being rung, besides the caller. */
  others?: number;
}

export interface CallState {
  status: CallStatus;
  call: ActiveCallInfo | null;
  /** Everyone else in the call, by user id. */
  participants: Record<string, CallParticipant>;
  /** People still being rung (calls between hand-picked people). */
  ringing: CallPerson[];
  /** The secret part of this call's link, once someone made one. */
  link: string | null;
  /** People who opened the link and wait for us to let them in (only the host is told). */
  asking: CallPerson[];
  muted: boolean;
  cameraOff: boolean;
  minimized: boolean;
  /** The feed the user made the main picture (a user id or SELF_FEED); null = the default view. */
  focusedFeed: string | null;
  /** When the media connection came up, for the duration timer. */
  connectedAt: number | null;
  endReason: CallEndReason | null;
}

export const initialCallState: CallState = {
  status: "idle",
  call: null,
  participants: {},
  ringing: [],
  link: null,
  asking: [],
  muted: false,
  cameraOff: false,
  minimized: false,
  focusedFeed: null,
  connectedAt: null,
  endReason: null,
};

export type CallAction =
  | { type: "outgoing"; call: ActiveCallInfo; ringing?: CallPerson[] }
  | { type: "ringing"; people: CallPerson[] }
  | { type: "link"; token: string }
  /** A one-to-one call people can now be added to. */
  | { type: "people" }
  | { type: "asking"; people: CallPerson[] }
  | { type: "initiated"; callId: string }
  | { type: "incoming"; call: ActiveCallInfo }
  /** We pressed accept / join and are getting media ready. */
  | { type: "accepting" }
  /** The server confirmed we joined; `participants` are the people already there. */
  | { type: "joined"; participants: { userId: string; name: string; avatar?: string; cameraOff?: boolean }[] }
  | { type: "peerJoined"; user: { userId: string; name: string; avatar?: string } }
  | { type: "peerLeft"; userId: string }
  | { type: "peerCamera"; userId: string; off: boolean }
  | { type: "peerConnected"; userId: string; at: number }
  | { type: "ended"; reason: CallEndReason }
  | { type: "reset" }
  | { type: "toggleMute" }
  | { type: "toggleCamera" }
  | { type: "setCamera"; off: boolean }
  | { type: "setMinimized"; value: boolean }
  | { type: "focusFeed"; id: string | null };

const toParticipant = (user: {
  name: string;
  avatar?: string;
  cameraOff?: boolean;
}): CallParticipant => ({
  name: user.name,
  avatar: user.avatar,
  connected: false,
  cameraOff: user.cameraOff,
});

export function callReducer(state: CallState, action: CallAction): CallState {
  switch (action.type) {
    case "outgoing":
      return { ...initialCallState, status: "outgoing", call: action.call, ringing: action.ringing ?? [] };
    case "ringing":
      return state.status === "idle" || state.status === "ended" || state.status === "incoming"
        ? state
        : { ...state, ringing: action.people };
    case "people":
      return state.call && !state.call.people
        ? { ...state, call: { ...state.call, people: true, chatType: "Group", roomId: "" } }
        : state;
    case "link":
      return { ...state, link: action.token };
    case "asking":
      return { ...state, asking: action.people };
    case "incoming":
      return { ...initialCallState, status: "incoming", call: action.call };
    case "initiated":
      return state.call ? { ...state, call: { ...state.call, callId: action.callId } } : state;
    case "accepting":
      return state.status === "incoming" ? { ...state, status: "connecting" } : state;
    case "joined": {
      if (state.status !== "connecting") return state;
      const participants = { ...state.participants };
      for (const user of action.participants) {
        participants[user.userId] = participants[user.userId] ?? toParticipant(user);
      }
      return { ...state, participants };
    }
    case "peerJoined": {
      if (state.status === "idle" || state.status === "ended" || state.status === "incoming") {
        return state;
      }
      return {
        ...state,
        // The first person to join moves a ringing outgoing call on to negotiating media.
        status: state.status === "outgoing" ? "connecting" : state.status,
        participants: {
          ...state.participants,
          [action.user.userId]: state.participants[action.user.userId] ?? toParticipant(action.user),
        },
      };
    }
    case "peerLeft": {
      if (!(action.userId in state.participants)) return state;
      const { [action.userId]: _left, ...rest } = state.participants;
      void _left;
      return {
        ...state,
        participants: rest,
        focusedFeed: state.focusedFeed === action.userId ? null : state.focusedFeed,
      };
    }
    case "peerCamera": {
      const person = state.participants[action.userId];
      if (!person) return state;
      return {
        ...state,
        participants: { ...state.participants, [action.userId]: { ...person, cameraOff: action.off } },
      };
    }
    case "peerConnected": {
      const person = state.participants[action.userId];
      if (!person || state.status === "idle" || state.status === "ended") return state;
      return {
        ...state,
        status: "connected",
        connectedAt: state.connectedAt ?? action.at,
        participants: { ...state.participants, [action.userId]: { ...person, connected: true } },
      };
    }
    case "ended":
      return state.status === "idle" || state.status === "ended"
        ? state
        : { ...state, status: "ended", endReason: action.reason, minimized: false };
    case "reset":
      return initialCallState;
    case "toggleMute":
      return { ...state, muted: !state.muted };
    case "toggleCamera":
      return state.call?.callType === "video" ? { ...state, cameraOff: !state.cameraOff } : state;
    case "setCamera":
      return { ...state, cameraOff: action.off };
    case "setMinimized":
      return { ...state, minimized: action.value };
    case "focusFeed":
      return { ...state, focusedFeed: action.id };
  }
}

/** Whether people can be added: to a call between hand-picked people, or a one-to-one call that was answered. */
export const canAddPeople = ({ call, status }: CallState) =>
  !!call?.callId && (!!call.people || (call.chatType === "DM" && status === "connected"));

/** Nobody else is here or being rung, but the link may still bring someone. */
export const isWaitingOnLink = (state: CallState) =>
  !!state.call?.people && !!state.link && !Object.keys(state.participants).length && !state.ringing.length;

/** The page a call link opens. It is under /chats, so it needs an account. */
export const callLinkPath = (token: string) => `/chats/call/${token}`;

/** What to call a call: the chat's name, or the names of the people in it. */
export function callTitle(state: CallState): string {
  const { call } = state;
  if (!call?.people) return call?.peer.name ?? "";
  const names = [...Object.values(state.participants), ...state.ringing].map((person) => person.name);
  if (names.length === 0) return state.link ? "Your call" : call.peer.name;
  return peopleTitle(names);
}

/** "Ada", "Ada & Bola", "Ada, Bola +2". */
export const peopleTitle = (names: string[]) =>
  names.length <= 2 ? names.join(" & ") : `${names[0]}, ${names[1]} +${names.length - 2}`;

export function endReasonLabel(reason: CallEndReason | null, direction?: "outgoing" | "incoming") {
  switch (reason) {
    case "declined":
      return "Call declined";
    case "timeout":
      return direction === "incoming" ? "Missed call" : "No answer";
    case "busy":
      return "User is busy";
    case "unavailable":
      return "They can't be called right now";
    case "full":
      return "This call is full";
    case "group-call-active":
      return "This group already has a call. Join it instead.";
    case "already-in-call":
      return "You are already in a call";
    case "permission-denied":
      return "Microphone or camera access was denied";
    case "failed":
      return "Call failed";
    default:
      return "Call ended";
  }
}

export function formatDuration(totalSeconds: number) {
  const s = Math.max(0, Math.floor(totalSeconds));
  const mm = String(Math.floor((s % 3600) / 60)).padStart(2, "0");
  const ss = String(s % 60).padStart(2, "0");
  return s >= 3600 ? `${Math.floor(s / 3600)}:${mm}:${ss}` : `${mm}:${ss}`;
}
