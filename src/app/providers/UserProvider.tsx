import { debounce } from "lodash";
import { useRouter } from "next/navigation";
import {
  createContext,
  ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useSelector } from "react-redux";
import { toast } from "@/lib/toast";

import SuspendedScreen from "@/components/SuspendedScreen";
import { isAccountsPath } from "@/lib/accountLinks";
import { clearChatCache } from "@/lib/chatCache";
import { clearScreenMemory } from "@/lib/screenMemory";
import { networkMonitor, NetworkStatus } from "@/lib/network";
import { SUSPENDED_EVENT } from "@/lib/suspendedEvent";
import { clearCachedUser, readCachedUser, writeCachedUser } from "@/lib/userCache";
import { followAccountSwitches } from "@/lib/switchAccount";
import { UserData } from "@/lib/types/user";
import { delay } from "@/lib/utils";
import { fetchChats } from "@/redux/chatSlice";
import { useAppDispatch } from "@/redux/hooks";
import { RootState } from "@/redux/store";
import { setUserData } from "@/redux/userSlice";

import { useSocket } from "./SocketProvider";

const MAX_RETRIES = 3;
const RATE_LIMIT_WAIT_MS = 30_000;
const DEBOUNCE_MS = 300;

interface UseUserReturn {
  userdata: UserData;
  loading: boolean;
  error: string | null;
  refetchUser: () => void;
}

type FetchOutcome =
  | { kind: "ok"; data: UserData }
  | { kind: "rate_limited" }
  | { kind: "login_required" }
  | { kind: "suspended" }
  | { kind: "email_unconfirmed"; email: string };

const UserContext = createContext<UseUserReturn | undefined>(undefined);

/* ---------- helpers ---------- */

async function requestUser(): Promise<FetchOutcome> {
  const response = await fetch("/api/getuser");
  // A limit hit in the proxy answers with its own wording and may not be JSON at all.
  if (response.status === 429) return { kind: "rate_limited" };
  const body = await response.json();

  if (response.ok) return { kind: "ok", data: body };
  if (body?.code === "suspended") return { kind: "suspended" };
  if (body?.message === "Too many requests") return { kind: "rate_limited" };
  if (body?.message === "login") return { kind: "login_required" };
  if (body?.code === "email_unconfirmed") return { kind: "email_unconfirmed", email: body.email };
  throw new Error("Failed to fetch user data");
}

async function requestUserWithRetry(retries = MAX_RETRIES): Promise<FetchOutcome> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await requestUser();
    } catch (err) {
      if (attempt >= retries) throw err;
    }
  }
}

/* ---------- provider ---------- */

const UserProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const router = useRouter();
  const dispatch = useAppDispatch();
  const socket = useSocket();
  const userdata = useSelector((state: RootState) => state.user.userdata);
  const { success } = useSelector((state: RootState) => state.signups);

  const [networkStatus, setNetworkStatus] = useState<NetworkStatus>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [suspended, setSuspended] = useState(false);

  const fetchedRef = useRef(false);
  // The user on screen came from an old saved copy (opened offline); refresh it once online.
  const staleUserRef = useRef(false);

  // Follow the connection, not just its state at mount: a page opened offline must pick the user
  // up when the network returns.
  useEffect(() => networkMonitor.subscribe(setNetworkStatus), []);

  // Another tab switched to (or back from) an organization: this one still shows the other account.
  useEffect(() => followAccountSwitches(), []);

  // Suspended: nothing about this account may stay on the device, and the session ends.
  const handleSuspended = useCallback(() => {
    fetchedRef.current = true;
    clearCachedUser();
    void clearChatCache();
    clearScreenMemory();
    void fetch("/api/logout", { method: "POST" }).catch(() => {});
    setSuspended(true);
    setLoading(false);
  }, []);

  useEffect(() => {
    window.addEventListener(SUSPENDED_EVENT, handleSuspended);
    return () => window.removeEventListener(SUSPENDED_EVENT, handleSuspended);
  }, [handleSuspended]);

  // One fetch attempt. Resolves to true when the caller should try again
  // (after a rate-limit wait), false otherwise.
  const loadUser = useCallback(async (): Promise<boolean> => {
    if (fetchedRef.current) {
      setLoading(false);
      return false;
    }

    const cached = readCachedUser();
    if (cached) {
      dispatch(setUserData(cached));
      setError(null);
      setLoading(false);
      fetchedRef.current = true;
      return false;
    }

    setLoading(true);
    let retryAfterRateLimit = false;

    try {
      const outcome = await requestUserWithRetry();

      switch (outcome.kind) {
        case "ok":
          dispatch(setUserData(outcome.data));
          writeCachedUser(outcome.data);
          setError(null);
          fetchedRef.current = true;
          break;

        case "rate_limited":
          // Block further fetches while we wait, then allow them again.
          fetchedRef.current = true;
          // Nobody on the account screens is waiting for their data.
          if (!isAccountsPath(window.location.pathname)) {
            toast.error("User Data Is Loading", {
              description: "Please wait, your data is being fetched",
            });
          }
          await delay(RATE_LIMIT_WAIT_MS);
          fetchedRef.current = false;
          retryAfterRateLimit = true;
          break;

        case "suspended":
          handleSuspended();
          break;

        case "email_unconfirmed":
          fetchedRef.current = true;
          router.push(`/accounts/confirm-email/pending?email=${encodeURIComponent(outcome.email)}`);
          break;

        case "login_required":
          fetchedRef.current = true;
          // Someone on /accounts is already looking at the way to sign in.
          if (isAccountsPath(window.location.pathname)) break;
          toast.error("User needs to log in", {
            description:
              "We were not able to fetch your data. Please log in or create an account with us.",
            action: {
              label: "Log in",
              onClick: () => router.push("/accounts/login"),
            },
          });
          break;
      }
    } catch (err) {
      // The request failed (no connection, even if the browser still says "online"): fall back to
      // the last saved user, however old, so the chats saved on this device can open.
      const saved = readCachedUser({ ignoreExpiry: true });
      if (saved) {
        dispatch(setUserData(saved));
        staleUserRef.current = true;
        fetchedRef.current = true;
        setError(null);
      } else {
        setError(err instanceof Error ? err.message : "An error occurred");
      }
    } finally {
      setLoading(false);
    }

    return retryAfterRateLimit;
  }, [dispatch, router, handleSuspended]);

  const fetchUser = useCallback(async () => {
    while (await loadUser()) {
      // Rate limited: loadUser already waited, so go again.
    }
  }, [loadUser]);

  const debouncedFetchUser = useMemo(
    () => debounce(fetchUser, DEBOUNCE_MS),
    [fetchUser]
  );

  const refetchUser = useCallback(() => {
    debouncedFetchUser();
  }, [debouncedFetchUser]);

  const hasUser = !!userdata._id;
  const isOnline = networkStatus?.online === true;

  // Initial user fetch
  useEffect(() => {
    if (!hasUser && !fetchedRef.current && isOnline) {
      refetchUser();
    } else {
      if (!hasUser && networkStatus && !isOnline) {
        // Offline: use the last saved user, however old, so the chats saved on this device can open.
        const saved = readCachedUser({ ignoreExpiry: true });
        if (saved) {
          dispatch(setUserData(saved));
          staleUserRef.current = true;
        }
      }
      setLoading(false);
    }

    return () => {
      debouncedFetchUser.cancel();
    };
  }, [hasUser, isOnline, networkStatus, dispatch, refetchUser, debouncedFetchUser]);

  // Back online after starting from a saved copy: load the real, current user.
  useEffect(() => {
    if (!isOnline || !staleUserRef.current) return;
    staleUserRef.current = false;
    fetchedRef.current = false;
    refetchUser();
  }, [isOnline, refetchUser]);

  // After a fresh login/signup (`success` set via dispatch(setSuccess(true))),
  // load the session's chats once.
  useEffect(() => {
    if (!success) return;

    (async () => {
      try {
        await fetchChats(dispatch, userdata._id);
      } catch (err) {
        console.error("Failed to fetch chats", err);
      }
    })();
  }, [success, dispatch, userdata._id]);

  // Register this user with the socket server after login/signup.
  // Kept separate from the chat fetch so socket changes don't refetch chats.
  useEffect(() => {
    if (!success || !socket || !userdata._id) return;

    const register = () => socket.emit("register", userdata._id);

    // "connect" won't fire again if the socket is already connected.
    if (socket.connected) register();
    socket.on("connect", register);

    return () => {
      socket.off("connect", register);
    };
  }, [success, socket, userdata._id]);

  const value = useMemo<UseUserReturn>(
    () => ({ userdata, loading, error, refetchUser }),
    [userdata, loading, error, refetchUser]
  );

  if (suspended) return <SuspendedScreen />;

  return <UserContext.Provider value={value}>{children}</UserContext.Provider>;
};

export default UserProvider;

export const useUser = (): UseUserReturn => {
  const context = useContext(UserContext);
  if (context === undefined) {
    throw new Error("useUser must be used within a UserProvider");
  }
  return context;
};