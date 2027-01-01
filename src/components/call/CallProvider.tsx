"use client";

import { ReactNode, useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import type { Socket } from "socket.io-client";
import { BlockPullToRefresh } from "@/components/ui/block-pull-to-refresh";
import { toast } from "@/lib/toast";

import {
  acquireLocalMedia,
  CallMediaError,
  CallPermissionError,
  describeMediaError,
  openMicrophone,
  getIceServers,
  PeerLink,
} from "@/lib/call/callPeer";
import {
  ActiveCallInfo,
  callReducer,
  canAddPeople,
  CallPerson,
  peopleTitle,
  CallChatType,
  CallEndReason,
  CallType,
  initialCallState,
} from "@/lib/call/callState";
import { callAlertsOn, loadCallAlerts } from "@/lib/call/callAlerts";
import { startRingtone, stopRingtone } from "@/lib/call/ringtone";
import { playChime } from "@/hooks/usePushSound";
import { useCallWindow } from "@/hooks/useCallWindow";
import { canPickSpeaker } from "@/hooks/useMediaDevices";

import CallOverlay from "./CallOverlay";
import { CallContext, CallContextValue, CallLinkInfo, GroupCallInfo, StartCallInput, StartPeopleCallInput } from "./callContext";

const ENDED_SCREEN_MS = 2200;
/** Group invites are dismissed after a while if nobody ends the call. */
const GROUP_RING_MS = 45_000;

interface InvitePayload {
  callId: string;
  roomId: string;
  callerId: string;
  callerName?: string;
  callerAvatar?: string;
  callType: CallType;
  chatType: CallChatType;
  people?: boolean;
  others?: number;
}

interface PersonPayload {
  userId: string;
  name?: string;
  avatar?: string;
  cameraOff?: boolean;
}

const person = (p: PersonPayload) => ({
  userId: p.userId,
  name: p.name || "Someone",
  avatar: p.avatar,
  cameraOff: p.cameraOff,
});

/** Why someone who was rung isn't coming, in words. */
const NOT_JOINING: Record<string, string> = {
  declined: "declined",
  busy: "is on another call",
  "no-answer": "didn't answer",
  unavailable: "can't be called",
  full: "can't join: this call is full",
};

export function CallProvider({ children, socket }: { children: ReactNode; socket: Socket }) {
  const [state, dispatch] = useReducer(callReducer, initialCallState);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remoteStreams, setRemoteStreams] = useState<Record<string, MediaStream>>({});
  const [groupCalls, setGroupCalls] = useState<Record<string, GroupCallInfo>>({});

  const [cameraId, setCameraId] = useState("");
  const [outputId, setOutputId] = useState("");
  const [micId, setMicId] = useState("");
  const switchingMicRef = useRef(false);
  const switchingCameraRef = useRef(false);

  const stateRef = useRef(state);
  const localRef = useRef<MediaStream | null>(null);
  const iceRef = useRef<RTCIceServer[]>([]);
  const linksRef = useRef(new Map<string, PeerLink>());
  /** Identity of the current call attempt, to drop results that arrive after it was cancelled. */
  const sessionRef = useRef<object | null>(null);
  const ringTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  const clearRingTimer = () => {
    if (ringTimerRef.current) clearTimeout(ringTimerRef.current);
    ringTimerRef.current = null;
  };

  /** Releases the camera/microphone and every connection. Safe to call repeatedly. */
  const teardown = useCallback(() => {
    clearRingTimer();
    sessionRef.current = null;
    linksRef.current.forEach((link) => link.close());
    linksRef.current.clear();
    localRef.current?.getTracks().forEach((track) => track.stop());
    localRef.current = null;
    setLocalStream(null);
    setRemoteStreams({});
  }, []);

  const finish = useCallback(
    (reason: CallEndReason) => {
      teardown();
      dispatch({ type: "ended", reason });
    },
    [teardown]
  );

  const dropPeer = useCallback((userId: string) => {
    linksRef.current.get(userId)?.close();
    linksRef.current.delete(userId);
    setRemoteStreams((prev) => {
      if (!(userId in prev)) return prev;
      const { [userId]: _gone, ...rest } = prev;
      void _gone;
      return rest;
    });
    dispatch({ type: "peerLeft", userId });
  }, []);

  /** The connection to one other participant, created on first use. */
  const ensureLink = useCallback(
    (userId: string): PeerLink | null => {
      const existing = linksRef.current.get(userId);
      if (existing) return existing;
      const callId = stateRef.current.call?.callId;
      const local = localRef.current;
      if (!callId || !local) return null;
      const link = new PeerLink({
        socket,
        callId,
        remoteUserId: userId,
        localStream: local,
        video: stateRef.current.call?.callType === "video",
        iceServers: iceRef.current,
        onRemoteStream: (id, stream) => setRemoteStreams((prev) => ({ ...prev, [id]: stream })),
        onState: (id, linkState) => {
          if (linkState === "connected") {
            dispatch({ type: "peerConnected", userId: id, at: Date.now() });
            return;
          }
          dropPeer(id);
          if (linksRef.current.size === 0) {
            const currentId = stateRef.current.call?.callId;
            if (currentId) socket.emit("call:end", { callId: currentId });
            finish("failed");
          }
        },
      });
      linksRef.current.set(userId, link);
      return link;
    },
    [socket, dropPeer, finish]
  );

  /** A video call goes on without a camera: ours is shown as off, and can be turned on once it works. */
  const onNoCamera = useCallback((message: string) => {
    toast(`${message} You're in the call without video.`, { duration: 8000 });
  }, []);

  /** Shows the calling screen and gets media ready; `ring` then tells the server who to call. */
  const place = useCallback(
    async (call: ActiveCallInfo, ring: () => void, ringing?: CallPerson[], onStart?: () => void) => {
      if (stateRef.current.status !== "idle") return;
      if (!socket.connected) {
        toast.error("You are offline. Reconnect to place a call.");
        return;
      }
      const session = {};
      sessionRef.current = session;
      dispatch({
        type: "outgoing",
        call,
        ringing,
      });
      onStart?.();
      try {
        // Ask for the microphone (and camera for video) before ringing anyone.
        const [media, ice] = await Promise.all([
          acquireLocalMedia(call.callType, onNoCamera),
          getIceServers(),
        ]);
        if (sessionRef.current !== session) {
          media.getTracks().forEach((track) => track.stop()); // cancelled during the permission prompt
          return;
        }
        localRef.current = media;
        iceRef.current = ice;
        setLocalStream(media);
        if (call.callType === "video" && media.getVideoTracks().length === 0) dispatch({ type: "setCamera", off: true });
        setCameraId(media.getVideoTracks()[0]?.getSettings().deviceId ?? "");
        setMicId(media.getAudioTracks()[0]?.getSettings().deviceId ?? "");
      } catch (error) {
        if (error instanceof CallPermissionError || error instanceof CallMediaError) {
          toast.error(error.message, { duration: 8000 });
        }
        finish(error instanceof CallPermissionError ? "permission-denied" : "failed");
        return;
      }
      ring();
    },
    [socket, finish, onNoCamera]
  );

  const startCall = useCallback(
    ({ roomId, targetUserId, callType, chatType, peer }: StartCallInput) =>
      place({ callId: null, roomId, chatType, callType, direction: "outgoing", peer }, () =>
        socket.emit("call:invite", { roomId, targetUserId, callType, chatType })
      ),
    [socket, place]
  );

  const startPeopleCall = useCallback(
    async ({ callType, people, withLink, onStart }: StartPeopleCallInput) => {
      if (people.length === 0 && !withLink) return;
      await place(
        {
          callId: null,
          roomId: "",
          chatType: "Group",
          callType,
          direction: "outgoing",
          peer: { name: peopleTitle(people.map((p) => p.name)) || "Your call", avatar: people[0]?.avatar },
          people: true,
        },
        () =>
          socket.emit("call:invite-people", {
            callType,
            userIds: people.map((p) => p.id),
            link: withLink,
          }),
        people,
        onStart
      );
    },
    [socket, place]
  );

  const addPeople = useCallback(
    (people: CallPerson[]) => {
      const { call } = stateRef.current;
      if (!call || !canAddPeople(stateRef.current) || people.length === 0) return;
      socket.emit("call:invite-people", { callId: call.callId, userIds: people.map((p) => p.id) });
    },
    [socket]
  );

  const createLink = useCallback(() => {
    const { call } = stateRef.current;
    if (call && canAddPeople(stateRef.current)) socket.emit("call:link", { callId: call.callId });
  }, [socket]);

  const answerAsking = useCallback(
    (userId: string, accepted: boolean) =>
      void socket.emit("call:link-answer", { callId: stateRef.current.call?.callId, userId, accepted }),
    [socket]
  );

  /** Answer a DM call or join a group call: get media ready first, then tell the server. */
  const accept = useCallback(
    async (info: ActiveCallInfo) => {
      const callId = info.callId;
      if (!callId) return;
      clearRingTimer();
      const session = {};
      sessionRef.current = session;
      dispatch({ type: "accepting" });
      try {
        const [media, ice] = await Promise.all([
          acquireLocalMedia(info.callType, onNoCamera),
          getIceServers(),
        ]);
        if (sessionRef.current !== session) {
          media.getTracks().forEach((track) => track.stop());
          return;
        }
        localRef.current = media;
        iceRef.current = ice;
        setLocalStream(media);
        if (info.callType === "video" && media.getVideoTracks().length === 0) dispatch({ type: "setCamera", off: true });
        setCameraId(media.getVideoTracks()[0]?.getSettings().deviceId ?? "");
        setMicId(media.getAudioTracks()[0]?.getSettings().deviceId ?? "");
      } catch (error) {
        socket.emit("call:answer", { callId, accepted: false });
        if (error instanceof CallPermissionError || error instanceof CallMediaError) {
          toast.error(error.message, { duration: 8000 });
        }
        finish(error instanceof CallPermissionError ? "permission-denied" : "failed");
        return;
      }
      socket.emit("call:answer", { callId, accepted: true });
    },
    [socket, finish, onNoCamera]
  );

  const acceptCall = useCallback(async () => {
    const { status, call } = stateRef.current;
    if (status !== "incoming" || !call) return;
    await accept(call);
  }, [accept]);

  const joinGroupCall = useCallback(
    async (input: { roomId: string; name: string; avatar?: string }) => {
      const live = groupCalls[input.roomId];
      if (!live || stateRef.current.status !== "idle") return;
      if (live.count >= live.max) {
        toast.error("This call is full");
        return;
      }
      const call: ActiveCallInfo = {
        callId: live.callId,
        roomId: input.roomId,
        chatType: "Group",
        callType: live.callType,
        direction: "incoming",
        peer: { name: input.name, avatar: input.avatar },
      };
      dispatch({ type: "incoming", call });
      await accept(call);
    },
    [groupCalls, accept]
  );

  const joinFromLink = useCallback(
    async ({ callId, callType, host }: CallLinkInfo) => {
      if (stateRef.current.status !== "idle") return;
      const call: ActiveCallInfo = {
        callId,
        roomId: "",
        chatType: "Group",
        callType,
        direction: "incoming",
        peer: host,
        people: true,
      };
      dispatch({ type: "incoming", call });
      // `accept` ignores the reducer's state, and "incoming" is never painted: both happen in one go.
      await accept(call);
    },
    [accept]
  );

  const declineCall = useCallback(() => {
    const callId = stateRef.current.call?.callId;
    if (stateRef.current.status !== "incoming") return;
    if (callId) socket.emit("call:answer", { callId, accepted: false });
    teardown();
    dispatch({ type: "reset" });
  }, [socket, teardown]);

  const endCall = useCallback(() => {
    const { status, call } = stateRef.current;
    if (status === "idle" || status === "ended") return;
    if (call?.callId) socket.emit("call:end", { callId: call.callId });
    finish("hangup");
  }, [socket, finish]);

  const toggleMute = useCallback(() => dispatch({ type: "toggleMute" }), []);
  const setMinimized = useCallback(
    (value: boolean) => dispatch({ type: "setMinimized", value }),
    []
  );
  const focusFeed = useCallback((id: string | null) => dispatch({ type: "focusFeed", id }), []);

  const switchCamera = useCallback(async (deviceId: string) => {
    const local = localRef.current;
    if (!local || switchingCameraRef.current || !navigator.mediaDevices?.getUserMedia) return;
    switchingCameraRef.current = true; // a second tap meanwhile would open two
    const hadCamera = local.getVideoTracks().length > 0;
    const previousId = local.getVideoTracks()[0]?.getSettings().deviceId;
    // Release the old camera first: many phones can't open two at once.
    local.getVideoTracks().forEach((track) => {
      local.removeTrack(track);
      track.stop();
    });
    const open = async (id?: string) =>
      (
        await navigator.mediaDevices.getUserMedia({
          video: id
            ? { deviceId: { exact: id }, width: { ideal: 1280 }, height: { ideal: 720 } }
            : true,
        })
      ).getVideoTracks()[0];
    let track: MediaStreamTrack | undefined;
    let failure: unknown;
    for (const id of hadCamera ? [deviceId, previousId] : [deviceId]) {
      try {
        track = await open(id);
        break;
      } catch (error) {
        failure ??= error;
      }
    }
    switchingCameraRef.current = false;
    if (localRef.current !== local) {
      track?.stop(); // the call ended while we were switching
      return;
    }
    if (!track) {
      dispatch({ type: "setCamera", off: true });
      toast.error(describeMediaError(failure, "camera").message);
      return;
    }
    if (failure) toast.error("Couldn't switch to that camera.");
    track.enabled = !hadCamera || !stateRef.current.cameraOff;
    local.addTrack(track);
    await Promise.all([...linksRef.current.values()].map((link) => link.replaceTrack(track)));
    if (!hadCamera) dispatch({ type: "setCamera", off: false });
    setCameraId(track.getSettings().deviceId ?? deviceId);
    setLocalStream(new MediaStream(local.getTracks()));
  }, []);

  const toggleCamera = useCallback(() => {
    const local = localRef.current;
    // Joined without a camera: turning it on means opening one now.
    if (local && stateRef.current.cameraOff && local.getVideoTracks().length === 0) void switchCamera("");
    else dispatch({ type: "toggleCamera" });
  }, [switchCamera]);

  /** Sound follows the microphone on Android (see `audioOutputs`), so choosing an output there means switching it. */
  const switchMicrophone = useCallback(async (deviceId: string) => {
    const local = localRef.current;
    if (!local || switchingMicRef.current || !navigator.mediaDevices?.getUserMedia) return;
    switchingMicRef.current = true; // a second tap meanwhile would open two
    const previousId = local.getAudioTracks()[0]?.getSettings().deviceId;
    // Release the old one first: a phone only has one of these open at a time.
    local.getAudioTracks().forEach((track) => {
      local.removeTrack(track);
      track.stop();
    });
    let track: MediaStreamTrack | undefined;
    let failure: unknown;
    // The last try takes any microphone: the call must not go silent over this.
    for (const id of [deviceId, previousId, undefined]) {
      try {
        track = await openMicrophone(id);
        break;
      } catch (error) {
        failure ??= error;
      }
    }
    switchingMicRef.current = false;
    if (localRef.current !== local) {
      track?.stop(); // the call ended while we were switching
      return;
    }
    if (!track) {
      toast.error(describeMediaError(failure, "microphone").message);
      return;
    }
    if (failure) toast.error("Couldn't switch the sound to that device.");
    track.enabled = !stateRef.current.muted;
    local.addTrack(track);
    await Promise.all([...linksRef.current.values()].map((link) => link.replaceTrack(track)));
    setMicId(track.getSettings().deviceId ?? deviceId);
    setLocalStream(new MediaStream(local.getTracks()));
  }, []);

  const setOutputDevice = useCallback(
    (deviceId: string) => {
      if (canPickSpeaker()) setOutputId(deviceId);
      else void switchMicrophone(deviceId);
    },
    [switchMicrophone]
  );

  /** The chosen speaker can't be used: back to the system's, so the call stays audible. */
  const onOutputError = useCallback(() => {
    setOutputId("");
    toast.error("Couldn't switch the sound to that device.");
  }, []);


  // Apply mute / camera toggles to the live tracks, including media that only arrives after a toggle.
  useEffect(() => {
    localRef.current?.getAudioTracks().forEach((track) => (track.enabled = !state.muted));
  }, [state.muted, localStream]);
  useEffect(() => {
    localRef.current?.getVideoTracks().forEach((track) => (track.enabled = !state.cameraOff));
  }, [state.cameraOff, localStream]);
  // Tell the others, who would only see the picture go black. The server ignores this until we are in
  // the call, so a camera turned off before that is announced once we are (see `announceCamera`).
  useEffect(() => {
    const { status, call } = stateRef.current;
    if (status === "idle" || status === "incoming" || status === "ended") return;
    if (call?.callId && call.callType === "video") {
      socket.emit("call:camera", { callId: call.callId, off: state.cameraOff });
    }
  }, [state.cameraOff, socket]);

  const inCall = state.status !== "idle" && state.status !== "ended";
  useCallWindow(inCall);

  // Ring while an incoming call waits, and play ringback while ours rings (a link alone rings nobody).
  const ringsOut =
    state.status === "outgoing" && !!state.call?.callId && (!state.call.people || state.ringing.length > 0);
  useEffect(() => {
    if (state.status === "incoming") {
      if (callAlertsOn()) startRingtone("incoming");
    } else if (ringsOut) startRingtone("outgoing");
    else stopRingtone();
    return stopRingtone;
  }, [state.status, state.call?.callId, ringsOut]);

  // Server events.
  useEffect(() => {
    const matches = (callId?: string | null) =>
      !!callId && stateRef.current.call?.callId === callId;
    const fail = (callId: string) => {
      socket.emit("call:end", { callId });
      finish("failed");
    };

    const announceCamera = (callId: string) => {
      if (stateRef.current.cameraOff) socket.emit("call:camera", { callId, off: true });
    };

    const onInvite = (data: InvitePayload) => {
      if (stateRef.current.status !== "idle") return; // busy: the server already answered for DMs
      dispatch({
        type: "incoming",
        call: {
          callId: data.callId,
          roomId: data.roomId,
          chatType: data.chatType,
          callType: data.callType,
          direction: "incoming",
          peer: { id: data.callerId, name: data.callerName || "Someone", avatar: data.callerAvatar },
          people: data.people,
          others: data.others,
        },
      });
      clearRingTimer();
      // Someone picked by hand is told by the server when the ringing stops.
      if (data.chatType === "Group" && !data.people) {
        ringTimerRef.current = setTimeout(() => {
          if (stateRef.current.status === "incoming") dispatch({ type: "reset" });
        }, GROUP_RING_MS);
      }
    };

    const onInitiated = (data: { callId: string }) => {
      if (stateRef.current.status !== "outgoing" || stateRef.current.call?.callId) return;
      const action = { type: "initiated", callId: data.callId } as const;
      // Straight away too: what follows (`call:link`) can arrive before React has caught up.
      stateRef.current = callReducer(stateRef.current, action);
      dispatch(action);
      announceCamera(data.callId);
    };

    // We joined: connect to everyone already in the call by sending each an offer.
    const onJoined = (data: { callId: string; participants: PersonPayload[] }) => {
      if (!matches(data.callId)) return;
      dispatch({ type: "joined", participants: data.participants.map(person) });
      announceCamera(data.callId);
      for (const other of data.participants) {
        ensureLink(other.userId)
          ?.createOffer()
          .catch(() => fail(data.callId));
      }
    };

    // Someone else joined; they will send us an offer.
    const onPeerJoined = (data: { callId: string; user: PersonPayload }) => {
      if (matches(data.callId)) dispatch({ type: "peerJoined", user: person(data.user) });
    };

    const onRinging = (data: { callId: string; people: PersonPayload[] }) => {
      if (!matches(data.callId)) return;
      dispatch({
        type: "ringing",
        people: data.people.map(person).map(({ userId, name, avatar }) => ({ id: userId, name, avatar })),
      });
    };

    const onPeople = (data: { callId: string }) => {
      if (matches(data.callId)) dispatch({ type: "people" });
    };

    const onLink = (data: { callId: string; token: string }) => {
      if (matches(data.callId)) dispatch({ type: "link", token: data.token });
    };

    const onAsking = (data: { callId: string; people: PersonPayload[] }) => {
      if (!matches(data.callId)) return;
      const known = new Set(stateRef.current.asking.map((p) => p.id));
      if (callAlertsOn() && data.people.some((p) => !known.has(p.userId))) playChime().catch(() => {});
      const action = {
        type: "asking" as const,
        people: data.people.map(person).map(({ userId, name, avatar }) => ({ id: userId, name, avatar })),
      };
      // Straight away too, so the same person never chimes twice.
      stateRef.current = callReducer(stateRef.current, action);
      dispatch(action);
    };

    const onNotJoining = (data: { callId: string; name?: string; reason: string }) => {
      if (matches(data.callId)) toast(`${data.name || "Someone"} ${NOT_JOINING[data.reason] ?? "isn't joining"}`);
    };

    const onPeerCamera = (data: { callId: string; userId: string; off: boolean }) => {
      if (matches(data.callId)) dispatch({ type: "peerCamera", userId: data.userId, off: data.off });
    };

    const onPeerLeft = (data: { callId: string; userId: string }) => {
      if (matches(data.callId)) dropPeer(data.userId);
    };

    const onOffer = (data: { callId: string; from: string; offer: RTCSessionDescriptionInit }) => {
      if (!matches(data.callId)) return;
      ensureLink(data.from)
        ?.handleOffer(data.offer)
        .catch(() => fail(data.callId));
    };

    const onAnswer = (data: { callId: string; from: string; answer: RTCSessionDescriptionInit }) => {
      if (matches(data.callId)) void linksRef.current.get(data.from)?.handleAnswer(data.answer);
    };

    const onCandidate = (data: {
      callId: string;
      from: string;
      candidate: RTCIceCandidateInit;
    }) => {
      if (matches(data.callId)) void ensureLink(data.from)?.addCandidate(data.candidate);
    };

    const onDeclined = (data: { callId: string }) => {
      if (matches(data.callId)) finish("declined");
    };

    const onEnded = (data: { callId: string | null; reason?: string; local?: boolean }) => {
      const { status } = stateRef.current;
      if (status === "idle" || status === "ended") return;
      // `local` rejections answer our own invite or join, which may not have an id yet.
      if (!data.local && !matches(data.callId)) return;
      const known: CallEndReason[] = [
        "timeout",
        "busy",
        "full",
        "group-call-active",
        "already-in-call",
        "declined",
        "unavailable",
      ];
      const reason = known.find((r) => r === data.reason) ?? "hangup";
      if (status === "incoming" && reason === "hangup") {
        teardown();
        dispatch({ type: "reset" }); // the caller cancelled before we answered
      } else {
        finish(reason);
      }
    };

    // Another device answered or declined; stop ringing here.
    const onHandled = (data: { callId: string }) => {
      if (stateRef.current.status === "incoming" && matches(data.callId)) {
        teardown();
        dispatch({ type: "reset" });
      }
    };

    const onGroupState = (data: {
      roomId: string;
      callId: string | null;
      callType?: CallType;
      count: number;
      max: number;
    }) => {
      setGroupCalls((prev) => {
        if (!data.callId || !data.callType) {
          if (!(data.roomId in prev)) return prev;
          const { [data.roomId]: _gone, ...rest } = prev;
          void _gone;
          return rest;
        }
        return {
          ...prev,
          [data.roomId]: {
            callId: data.callId,
            callType: data.callType,
            count: data.count,
            max: data.max,
          },
        };
      });
    };

    // Back after a dropped connection: the server hangs us up unless we say we are still in the call.
    const onConnect = () => {
      void loadCallAlerts();
      const { status, call } = stateRef.current;
      if (call?.callId && ["outgoing", "connecting", "connected"].includes(status)) {
        socket.emit("call:resume", { callId: call.callId });
      }
    };

    if (socket.connected) void loadCallAlerts();
    socket.on("connect", onConnect);
    socket.on("call:people", onPeople);
    socket.on("call:invite", onInvite);
    socket.on("call:initiated", onInitiated);
    socket.on("call:joined", onJoined);
    socket.on("call:peer-joined", onPeerJoined);
    socket.on("call:peer-left", onPeerLeft);
    socket.on("call:camera", onPeerCamera);
    socket.on("call:ringing", onRinging);
    socket.on("call:not-joining", onNotJoining);
    socket.on("call:link", onLink);
    socket.on("call:asking", onAsking);
    socket.on("webrtc:offer", onOffer);
    socket.on("webrtc:answer", onAnswer);
    socket.on("webrtc:candidate", onCandidate);
    socket.on("call:declined", onDeclined);
    socket.on("call:ended", onEnded);
    socket.on("call:handled", onHandled);
    socket.on("call:group-state", onGroupState);
    return () => {
      socket.off("connect", onConnect);
      socket.off("call:people", onPeople);
      socket.off("call:invite", onInvite);
      socket.off("call:initiated", onInitiated);
      socket.off("call:joined", onJoined);
      socket.off("call:peer-joined", onPeerJoined);
      socket.off("call:peer-left", onPeerLeft);
      socket.off("call:camera", onPeerCamera);
      socket.off("call:ringing", onRinging);
      socket.off("call:not-joining", onNotJoining);
      socket.off("call:link", onLink);
      socket.off("call:asking", onAsking);
      socket.off("webrtc:offer", onOffer);
      socket.off("webrtc:answer", onAnswer);
      socket.off("webrtc:candidate", onCandidate);
      socket.off("call:declined", onDeclined);
      socket.off("call:ended", onEnded);
      socket.off("call:handled", onHandled);
      socket.off("call:group-state", onGroupState);
    };
  }, [socket, finish, teardown, ensureLink, dropPeer]);

  // Leave the "call ended" screen after a moment.
  useEffect(() => {
    if (state.status !== "ended") return;
    const timer = setTimeout(() => dispatch({ type: "reset" }), ENDED_SCREEN_MS);
    return () => clearTimeout(timer);
  }, [state.status]);

  // Hang up if the page is closed or this provider goes away mid-call.
  useEffect(() => {
    const links = linksRef.current;
    const hangUp = () => {
      const { status, call } = stateRef.current;
      if (status !== "idle" && status !== "ended" && call?.callId) {
        socket.emit("call:end", { callId: call.callId });
      }
    };
    window.addEventListener("pagehide", hangUp);
    return () => {
      window.removeEventListener("pagehide", hangUp);
      hangUp();
      links.forEach((link) => link.close());
      links.clear();
    };
  }, [socket]);

  const value = useMemo<CallContextValue>(
    () => ({
      state,
      localStream,
      remoteStreams,
      groupCalls,
      joinGroupCall,
      startCall,
      startPeopleCall,
      addPeople,
      createLink,
      answerAsking,
      joinFromLink,
      acceptCall,
      declineCall,
      endCall,
      toggleMute,
      toggleCamera,
      setMinimized,
      focusFeed,
      cameraId,
      outputId: canPickSpeaker() ? outputId : micId,
      switchCamera,
      setOutputDevice,
      onOutputError,
    }),
    [
      state,
      localStream,
      remoteStreams,
      groupCalls,
      joinGroupCall,
      startCall,
      startPeopleCall,
      addPeople,
      createLink,
      answerAsking,
      joinFromLink,
      acceptCall,
      declineCall,
      endCall,
      toggleMute,
      toggleCamera,
      setMinimized,
      focusFeed,
      cameraId,
      outputId,
      micId,
      switchCamera,
      setOutputDevice,
      onOutputError,
    ]
  );

  return (
    <CallContext.Provider value={value}>
      {children}
      {/* Dragging down must not reload the page: that would end the call, also while it is minimized. */}
      {inCall && <BlockPullToRefresh />}
      <CallOverlay />
    </CallContext.Provider>
  );
}
