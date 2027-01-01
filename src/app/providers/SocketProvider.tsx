import React, { createContext, useContext, useEffect, useState } from "react";
import io, { Socket } from "socket.io-client";

import { useUser } from "@/app/providers/UserProvider";
import { announceSuspended } from "@/lib/suspendedEvent";
import { networkMonitor, NetworkStatus } from "@/lib/network";
import { clearSocketToken, getSocketToken } from "@/lib/socketToken";
import { clearCachedUser } from "@/lib/userCache";
import { useAppDispatch } from "@/redux/hooks";
import { updateSettings } from "@/redux/userSlice";
import { addOnlineUser, removeOnlineUser, setOnlineUsers } from "@/redux/utilsSlice";

interface ThrottleFunction {
  (...args: any[]): void;
}

const SocketContext = createContext<Socket | null>(null);

const SocketProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  // True once the browser has been online at least once. It stays true when the connection drops:
  // socket.io reconnects by itself, so the socket is only created, never torn down, by this.
  const [hasBeenOnline, setHasBeenOnline] = useState(false);
  const { userdata, loading, error } = useUser();
  const dispatch = useAppDispatch();
  const [socket, setSocket] = useState<Socket | null>(null);
  const userId = userdata?._id;
  const actsAsTeam = Boolean(userdata?.team);

  // Follow the connection, not just its state at load: a page opened offline must get its
  // socket once the network returns (without one, queued messages could never be sent).
  useEffect(
    () =>
      networkMonitor.subscribe((status: NetworkStatus) => {
        if (status.online) setHasBeenOnline(true);
      }),
    []
  );

  // Load the saved privacy settings once the user is known (they are stored server-side).
  useEffect(() => {
    if (loading || !userId) return;
    fetch("/api/user/settings")
      .then((r) => (r.ok ? r.json() : null))
      .then((body) => {
        if (body?.data) dispatch(updateSettings(body.data));
      })
      .catch(() => {});
  }, [dispatch, loading, userId]);

  useEffect(() => {
    // Only initialize the socket if userdata is loaded
    if (loading || !userId || !hasBeenOnline) return;

    fetch(process.env.NEXT_PUBLIC_SOCKET_URL || "");
    const socketIo = io(process.env.NEXT_PUBLIC_SOCKET_URL || "", {
      path: "/wxyrt",
      query: { userId },
      // A function, so every reconnect sends a fresh token.
      auth: (done) => {
        void getSocketToken().then((token) => done(token ? { token } : {}));
      },
      transports: ["websocket", "polling"],
    });

    socketIo.on("connect", () => {
      // The server replies to "register" with a full presence snapshot, so a
      // reconnect resyncs users whose status events were missed while offline.
      socketIo.emit("register", userId);
    });

    socketIo.on("userStatus", (data: { userId: string; status: "online" | "offline" }) => {
      if (!data?.userId) return;
      // The server already reports users who hide their online status as offline.
      // The reducers dedupe, so status is dispatched unconditionally.
      if (data.status === "online") {
        dispatch(addOnlineUser(data.userId));
      } else {
        dispatch(removeOnlineUser(data.userId));
      }
    });

    socketIo.on("onlineUsers", (ids: string[]) => {
      dispatch(setOnlineUsers(ids));
    });

    socketIo.on("disconnect", (reason: any) => {
      // The server closed it because this team member's role changed or ended. Come back with the new one.
      if (actsAsTeam && reason === "io server disconnect") {
        clearSocketToken();
        fetch("/api/socket-token", { cache: "no-store" })
          .then((res) => {
            // Loaded again, so the screens match what is allowed now.
            if (res.status === 401) window.location.replace("/accounts/switch");
            else {
              clearCachedUser();
              window.location.reload();
            }
          })
          .catch(() => socketIo.connect());
      }
      // console.log('Disconnected:', reason);
    });

    // An admin suspended this account while it was online.
    socketIo.on("accountSuspended", () => {
      socketIo.disconnect();
      announceSuspended();
    });

    socketIo.on("connect_error", (err: any) => {
      // The server refused the connection because the account is suspended: stop retrying.
      if (err?.data?.code === "suspended") {
        socketIo.disconnect();
        announceSuspended();
        return;
      }
      // Refused for a bad or outdated token. Forget the cached one so the next attempt gets a new
      // token, and if the web app no longer knows this session (signed out elsewhere, password
      // reset), stop retrying: it would never be let in.
      if (err?.message === "Authentication error") {
        clearSocketToken();
        fetch("/api/socket-token", { cache: "no-store" })
          .then((res) => {
            if (res.status === 401) socketIo.disconnect();
          })
          .catch(() => {});
        return;
      }
      // console.error('Connection Error:', err);
      if (err.message.includes("P: websocket error at tt.onError")) {
        socketIo.emit("register", userId); // Emit 'register' event with user's ID
      }
    });

    socketIo.on("error", (err: any) => {
      // console.error('Socket Error:', err);
    });

    function throttle(callback: ThrottleFunction, limit: number): ThrottleFunction {
      let waiting = false;
      return function (this: any, ...args: any[]): void {
        if (!waiting) {
          callback.apply(this, args);
          waiting = true;
          setTimeout(() => {
            waiting = false;
          }, limit);
        }
      };
    }

    const emitActivityFunction = () => {
      socketIo.emit("activity");
    };

    const emitActivity = throttle(() => {
      emitActivityFunction();
    }, 5000);

    const emitActivity1 = () => {
      if (document.visibilityState === "visible") {
        emitActivityFunction();
      }
    };

    window.onbeforeunload = () => {
      emitActivityFunction();
    };

    document.addEventListener("mousemove", emitActivity);
    document.addEventListener("touchstart", emitActivity);
    document.addEventListener("visibilitychange", emitActivity1);

    setSocket(socketIo);

    return () => {
      document.removeEventListener("mousemove", emitActivity);
      document.removeEventListener("touchstart", emitActivity);
      document.removeEventListener("visibilitychange", emitActivity1);
      window.onbeforeunload = null;
      socketIo.disconnect(); // Ensure the socket is disconnected on cleanup
    };
  }, [dispatch, loading, hasBeenOnline, userId, actsAsTeam]);

  return <SocketContext.Provider value={socket}>{children}</SocketContext.Provider>;
};

export default SocketProvider;

export const useSocket = () => {
  const context = useContext(SocketContext);
  if (context === undefined) {
    throw new Error("useSocket must be used within a SocketProvider");
  }
  return context;
};
