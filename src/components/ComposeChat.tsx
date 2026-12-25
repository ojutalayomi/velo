"use client";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense } from "react";

import NewChatPanel from "@/components/compose/NewChatPanel";
import NewGroupPanel from "@/components/compose/NewGroupPanel";
import { ScreenDialog } from "@/components/ui/screen-dialog";
import { useNavigateWithHistory } from "@/hooks/useNavigateWithHistory";
import { useAppDispatch } from "@/redux/hooks";
import { showChat } from "@/redux/navigationSlice";

/**
 * Starting a chat, at `/chats/compose` (a group with `?type=group`). A full-screen sheet on
 * phones and a centred dialog on larger screens; closing it goes back to where you came from.
 */
const NewChatMenuClient = () => {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const router = useRouter();
  const dispatch = useAppDispatch();
  const navigate = useNavigateWithHistory();

  const open = Boolean(pathname?.includes("chats/compose"));
  const isGroup = searchParams?.get("type") === "group";

  const close = () => {
    dispatch(showChat(""));
    navigate("/chats");
  };

  return (
    <ScreenDialog
      open={open}
      onOpenChange={(next) => !next && close()}
      title={isGroup ? "New group" : "New chat"}
      backToClose={false}
    >
      {isGroup ? (
        <NewGroupPanel onClose={close} />
      ) : (
        <NewChatPanel onClose={close} onNewGroup={() => router.push("/chats/compose?type=group")} />
      )}
    </ScreenDialog>
  );
};

export default function NewChatMenu() {
  return (
    <Suspense fallback={<></>}>
      <NewChatMenuClient />
    </Suspense>
  );
}
