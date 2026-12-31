"use client";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { EllipsisVertical } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { useSelector } from "react-redux";
import { toast } from "@/lib/toast";

import { useSocket } from "@/app/providers/SocketProvider";
import { useUser } from "@/app/providers/UserProvider";
import { FollowPersonButton } from "@/components/chat/FollowPersonButton";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { Statuser } from "@/components/VerificationComponent";
import { useGlobalFileStorage } from "@/hooks/useFileStorage";
import { axiosApi } from "@/lib/api";
import { Chat } from "@/lib/class/Chat";
import { ChatMessage } from "@/lib/class/ChatMessage";
import ChatRepository from "@/lib/class/ChatRepository";
import ChatSystem from "@/lib/class/chatSystem";
import { BUCKETNAME, S3UploadBody, s3ObjectUrl } from "@/lib/types/s3";
import { Attachment, ChatType, MessageType, msgStatus } from "@/lib/types/type";
import type { NewChatSettings } from "@/lib/types/type";
import { UserData } from "@/lib/types/user";
import { timeFormatter as timeFormatterUtils } from "@/lib/utils";
import {
  updateConversation,
  addMessage,
  setNewGroupMembers,
  addConversation,
  addSetting,
} from "@/redux/chatSlice";
import { useAppDispatch } from "@/redux/hooks";
import { showChat } from "@/redux/navigationSlice";
import { RootState } from "@/redux/store";
import { UserDataPartial } from "@/redux/userSlice";
import { convoPreviewUpdate } from "@/lib/chatPreview";
import { privateReplyQuote } from "@/lib/privateReply";
import { clearSelectedMessages, setPendingPrivateReply } from "@/redux/utilsSlice";
import { formatNo, timeFormatter } from "@/templates/PostProps";

import ChatTextarea from "../ChatTextarea";

type Message = {
  _id: string;
  senderId: string;
  content: string;
};

type QuoteProp = {
  message: Message;
  state: boolean | undefined;
};

const initialQuoteState = {
  message: {
    _id: "",
    senderId: "",
    content: "",
  },
  state: false,
};

const chatRepository = new ChatRepository();

const chatSystem = new ChatSystem(chatRepository);

const generateObjectId = () => {
  const timestamp = Math.floor(new Date().getTime() / 1000).toString(16);
  const machineId = Math.floor(Math.random() * 16777215)
    .toString(16)
    .padStart(6, "0");
  const processId = Math.floor(Math.random() * 65535)
    .toString(16)
    .padStart(4, "0");
  const counter = Math.floor(Math.random() * 16777215)
    .toString(16)
    .padStart(6, "0");

  return timestamp + machineId + processId + counter;
};

const ChatPage = () => {
  const router = useRouter();
  const searchParams = useSearchParams();
  const otherId = searchParams?.get("otherId") as string;
  const type = (searchParams?.get("type") as string) || "DM";
  const groupName = searchParams?.get("groupName") as string;
  const groupDescription = searchParams?.get("groupDescription") as string;
  const dispatch = useAppDispatch();
  const { userdata } = useUser();
  const { newGroupMembers } = useSelector((state: RootState) => state.chat);
  const { onlineUsers } = useSelector((state: RootState) => state.utils);
  const { groupDisplayPicture } = useGlobalFileStorage();
  // Coming from "Reply privately" on a group message: open with that message quoted.
  const pendingPrivateReply = useSelector((state: RootState) => state.utils.pendingPrivateReply);
  const chatMessages = useSelector((state: RootState) => state.chat.messages);
  const replyTarget = `new:${otherId}`;
  const [quote, setQuote] = useState<QuoteProp>(
    () => privateReplyQuote(pendingPrivateReply, replyTarget, chatMessages) ?? initialQuoteState
  );
  useEffect(() => {
    if (pendingPrivateReply?.target === replyTarget) dispatch(setPendingPrivateReply(null));
  }, [dispatch, replyTarget, pendingPrivateReply]);
  const [load, setLoading] = useState<boolean>();
  const [newMessage, setNewMessage] = useState("");
  const [newPerson, setNewPerson] = useState<UserData | undefined>();
  const socket = useSocket();
  const { chaT } = useSelector((state: RootState) => state.navigation);
  const messageBoxRef = useRef<HTMLDivElement>(null);
  const { files: attachments, clearFiles } = useGlobalFileStorage();
  const [allowSend, setAllowSend] = useState<boolean>(true);

  const [chatData, setChatData] = useState<{
    name: string;
    displayPicture: string;
    description: string;
    verified: boolean;
    isGroup: boolean;
    members?: UserDataPartial[];
  }>({
    name: "",
    displayPicture: "",
    description: "",
    verified: false,
    isGroup: false,
    members: [],
  });

  useEffect(() => {
    if (type === "group") {
      setChatData({
        name: groupName || "",
        displayPicture: groupDisplayPicture ? URL.createObjectURL(groupDisplayPicture) : "",
        description: groupDescription || "",
        verified: false,
        isGroup: true,
        members: newGroupMembers,
      });
    } else if (newPerson) {
      setChatData({
        name: newPerson.name || "",
        displayPicture: newPerson.displayPicture || "",
        description: newPerson.bio || "",
        verified: newPerson.verified || false,
        isGroup: false,
      });
    }
  }, [type, groupName, groupDescription, newGroupMembers, newPerson, groupDisplayPicture]);

  useEffect(() => {
    dispatch(showChat(""));
  }, [dispatch]);

  const fetchData = useCallback(async () => {
    setLoading(true);

    const getCachedData = (id: string) => {
      const cachedData = localStorage.getItem(id);
      if (cachedData) {
        const parsedData = JSON.parse(cachedData);
        if (Date.now() - parsedData.timestamp < 60000 * 5) {
          // Cache for 5 minutes
          return parsedData.data;
        } else {
          localStorage.removeItem(id);
        }
      }
      return null;
    };

    const fetchFromAPI = async (id: string) => {
      const response = await fetch(`/api/users?query=${encodeURIComponent(id)}&search=true`);
      if (!response.ok) {
        // console.log();
      }
      const body = await response.json();
      const arr = Array.isArray(body?.data) ? body.data : [];
      const row = arr[0];
      if (row?._id != null)
        localStorage.setItem(
          String(row._id),
          JSON.stringify({
            data: row,
            timestamp: Date.now(),
          })
        );
      return row;
    };

    try {
      if (otherId) {
        const cachedData = getCachedData(otherId);
        if (cachedData) {
          setNewPerson(cachedData);
        } else {
          const apiData = await fetchFromAPI(otherId);
          setNewPerson(apiData);
        }
      }
    } catch (error) {
      console.error("Error fetching data:", error);
    } finally {
      setLoading(false);
    }
  }, [otherId]);

  useEffect(() => {
    fetchData();
  }, [fetchData, otherId]);

  const pendingIds = useRef<{ key: string; chatId: string; messageId: string; content: string } | null>(
    null
  );

  const handleSendMessage = async (id: string) => {
    if (!allowSend) return;
    if (newMessage.trim() === "" && attachments.length === 0) {
      return;
    }

    // A DM needs the other person resolved first; sending earlier creates a chat with "undefined".
    if (type !== "group" && !newPerson?._id) {
      toast.error("Please wait", { description: "Still loading this person's profile." });
      return;
    }

    try {
      setAllowSend(false);

      // Prepare the message object
      // Reuse the ids across retries of the same draft. A failed or lost response must not turn
      // the next attempt into a second chat (or a duplicate of the first message).
      const draftKey = `${type}:${otherId}:${groupName}:${groupDescription}`;
      if (pendingIds.current?.key !== draftKey) {
        pendingIds.current = {
          key: draftKey,
          chatId: generateObjectId(),
          messageId: generateObjectId(),
          content: newMessage,
        };
      } else if (pendingIds.current.content !== newMessage) {
        pendingIds.current = { ...pendingIds.current, messageId: generateObjectId(), content: newMessage };
      }

      const msg = new ChatMessage({
        _id: pendingIds.current.messageId,
        chatId: pendingIds.current.chatId,
        sender: {
          id: String(userdata._id),
          name: userdata.name,
          displayPicture: userdata.displayPicture,
          verified: userdata.verified,
          username: userdata.username,
        },
        receiverId: otherId,
        content: newMessage,
        timestamp: new Date().toISOString(),
        chatType: type === "group" ? "Group" : "DM",
        messageType: "Text" as MessageType,
        reactions: [],
        attachments: [] as Attachment[],
        quotedMessageId: id,
        status: "sending" as msgStatus,
      });
      // The recipient: the chat for groups, the other person for a DM.
      msg.receiverId = type === "group" ? msg.chatId : String(newPerson?._id ?? otherId);

      let displayPictureUrl = "";

      if (type === "group" && groupDisplayPicture) {
        const response = await fetch("/api/upload", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: S3UploadBody({
            filename: groupDisplayPicture.name,
            contentType: groupDisplayPicture.type,
            bucketName: BUCKETNAME.PROFILE,
          }),
        });

        if (!response.ok) {
          throw new Error("Failed to get upload URL");
        }

        const { url, fields } = await response.json();
        const formData = new FormData();

        for (const key in fields) {
          formData.append(key, fields[key]);
        }

        formData.append("file", groupDisplayPicture);

        const uploadResponse = await fetch(url, {
          method: "POST",
          body: formData,
        });

        if (!uploadResponse.ok) {
          throw new Error("Failed to upload image");
        }

        displayPictureUrl = s3ObjectUrl(url, fields.key);
      }

      if (attachments.length) {
        // Read and process all files
        const fileReadPromises = attachments.map((file) => {
          return new Promise<void>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => {
              const fileData = reader.result as ArrayBuffer;
              msg.attachments.push({
                key: timeFormatterUtils() + "/" + file.name,
                name: file.name,
                type: file.type,
                data: Array.from(new Uint8Array(fileData)),
                size: file.size,
                lastModified: new Date(file.lastModified).toISOString(),
              });
              resolve();
            };
            reader.onerror = () => {
              reject(new Error(`Failed to read file: ${file.name}`));
            };
            reader.readAsArrayBuffer(file as unknown as Blob);
          });
        });

        // Wait for all files to be read
        await Promise.all(fileReadPromises);
      }

      // Dispatch actions to update the state
      const msgCopy = msg.copy();
      msgCopy.attachments = msgCopy.attachments.map((m, index) => {
        const objectURL = URL.createObjectURL(attachments[index]);
        return {
          url: objectURL,
          ...m,
        };
      });

      const createNameAttribute = () => {
        if (type === "group") {
          return { group: groupName };
        }
        return {
          [String(userdata._id)]: userdata.name,
          ...(newPerson && { [`${newPerson._id}`]: newPerson.name || "" }),
        };
      };

      const createParticipants = () => {
        if (type === "DM") {
          return [userdata._id as string, `${newPerson?._id}`];
        }
        if (type === "group") {
          return newGroupMembers.map((member: UserDataPartial) => member._id as unknown as string);
        }
        return newPerson && `${newPerson._id}` !== userdata._id ? [`${newPerson._id}`] : [];
      };

      const createParticipantsImg = () => {
        if (type === "DM") {
          return {
            [String(userdata._id)]: userdata.displayPicture,
            [`${newPerson?._id}`]: newPerson?.displayPicture,
          };
        }
        if (type === "group") {
          return Object.assign(
            {},
            ...newGroupMembers.map((member) => ({
              [`${member._id}`]:
                member._id === userdata._id ? userdata.displayPicture : member.displayPicture,
            }))
          );
        }
        return newPerson && `${newPerson._id}` !== userdata._id
          ? {
              [`${newPerson._id}`]: newPerson.displayPicture,
            }
          : {};
      };

      const createUnreadCounts = () => {
        if (type === "DM") {
          return { [String(userdata._id)]: 0, [`${newPerson?._id}`]: 1 };
        }
        if (type === "group") {
          return Object.assign(
            {},
            ...newGroupMembers.map((member: UserDataPartial) => ({
              [`${member._id}`]: 1,
            }))
          );
        }
        return newPerson && `${newPerson._id}` !== userdata._id
          ? {
              [`${newPerson._id}`]: 1,
            }
          : {};
      };

      const newChatAttributes = {
        _id: msg.chatId,
        name: createNameAttribute(),
        chatType: type === "group" ? ("Group" as ChatType) : ("DM" as ChatType),
        participants: createParticipants(),
        groupDescription: groupDescription || "",
        groupDisplayPicture: displayPictureUrl || "",
        adminIds: [String(userdata._id)],
        isPrivate: false,
        participantsImg: createParticipantsImg(),
        lastMessageId: msg._id,
        unreadCounts: createUnreadCounts(),
        favorite: false,
        pinned: false,
        deleted: false,
        archived: false,
        msg,
      };

      const result = await chatSystem.addChat(newChatAttributes);
      if (!result) {
        toast.error("Error", {
          description: "Failed to create chat. Please try again.",
        });
        return;
      }
      // The server may have reused an existing conversation (a DM with this person already
      // existed): from here on the chat is wherever the server says it is.
      msg.chatId = result.chat._id;
      msgCopy.chatId = result.chat._id;

      // Emit the message via Socket.IO
      if (socket) {
        try {
          if (newPerson?.accountType === "bot") {
            const response = await axiosApi.post("/chat", {
              messages: [msg],
            });
            if (response.status !== 200) {
              throw new Error("Failed to get bot response");
            }
            const botResponse = response.data.message;
            dispatch(addMessage(botResponse));
            dispatch(
              updateConversation({
                id: msg.chatId,
                updates: {
                  ...convoPreviewUpdate(botResponse),
                  lastUpdated: botResponse.timestamp,
                },
              })
            );
          }
        } catch (error) {
          console.error("Socket emission error:", error);
        }
      }

      // The API could not hand the first message to the socket server in time. Send it over our own
      // connection; the server ignores it if it had arrived after all (same message id).
      if (result.announced === false && socket) {
        socket.emit("chatMessage", { ...msg });
      }
      pendingIds.current = null;

      const chat = new Chat(result.chat, []);
      dispatch(addConversation(chat.getConvo(userdata._id)));
      // The chat's settings page reads them from here; the other person gets theirs from the
      // announcement, so without this the creator's settings page never finished loading.
      const mine =
        result.chat.participants?.find((p) => p.userId === userdata._id)?.chatSettings ??
        (result.chatSettings as unknown as NewChatSettings | undefined);
      if (mine) dispatch(addSetting({ [result.chat._id.toString()]: mine }));
      dispatch(addMessage(msgCopy));
      dispatch(
        updateConversation({
          id: msg.chatId,
          updates: {
            unread: 0, // the first message is mine
            ...convoPreviewUpdate(msg),
            lastUpdated: msg.timestamp,
          },
        })
      );

      // Reset the message input and attachments
      setNewMessage("");
      clearFiles();
      closeQuote();
      const txt = document.getElementById("txt");
      if (txt) txt.style.height = "20px";

      dispatch(setNewGroupMembers([]));
      router.push(`/chats/${result.chat.chatType === "Group" ? "group/" : ""}${result.chat._id}`);
    } catch (error) {
      console.error("Error sending message:", error);
      toast.error("Error", {
        description:
          error instanceof Error && error.message
            ? `Failed to send message: ${error.message}`
            : "Failed to send message. Please try again.",
      });
    } finally {
      setAllowSend(true);
    }
  };

  const closeQuote = () => {
    setQuote(initialQuoteState);
  };

  const handleClick = () => {
    dispatch(clearSelectedMessages());
    dispatch(showChat("hidden"));
    router.push("/chats");
  };

  const options = [
    { id: 1, name: "View contact", action: () => router.push(`/${newPerson?.username}`) },
  ];

  return (
    <div
      data-chat-screen
      className={`chat-screen chat-screen-height border-l tablets1:flex ${chaT} bg-gray-50 dark:bg-zinc-950 z-10 flex size-full flex-1 flex-col overflow-hidden rounded-lg shadow-md tablets1:z-[unset] tablets1:w-auto mobile:absolute`}
    >
      <div className="sticky top-0 z-10 border-b flex items-center justify-between gap-4 px-3 py-2 dark:text-slate-200">
        <div className="flex items-center justify-start gap-4">
          <FontAwesomeIcon
            onClick={handleClick}
            icon={"arrow-left"}
            className="icon-arrow-left max-h-[21px] cursor-pointer text-gray-600 transition-colors duration-300 ease-in-out hover:text-gray-800 dark:text-gray-400 dark:hover:text-gray-200"
            size="lg"
          />
          {load ? (
            <Skeleton className="mb-1 h-4 w-24 rounded bg-gray-200" />
          ) : (
            <div className="cursor-pointer" onClick={() => options[0].action()}>
              <div className="flex items-center text-left text-sm font-semibold">
                <div className="truncate">{chatData.name}</div>
                {chatData.verified && <Statuser userId={newPerson?._id} className="ml-1 size-4" />}
              </div>
              <p className="text-xs text-gray-500 dark:text-gray-400">
                {chatData.isGroup
                  ? "New group"
                  : onlineUsers.includes(newPerson?._id?.toString() || "")
                    ? "Online"
                    : "New chat"}
              </p>
            </div>
          )}
        </div>
        <div className="flex items-center gap-2">
          <DropdownMenu>
            <DropdownMenuTrigger render={
                <EllipsisVertical className="max-h-[21px] cursor-pointer text-gray-600 transition-colors duration-300 ease-in-out hover:text-gray-800 dark:text-gray-400 dark:hover:text-gray-200" />
              }
            />
            <DropdownMenuContent className="z-10 mr-2 mt-2 max-w-52 rounded-md bg-white p-0 shadow-lg dark:bg-zinc-950">
              <DropdownMenuGroup className="py-1">
                {options.map((option) => (
                  <DropdownMenuItem
                    key={option.id}
                    className="cursor-pointer px-4 py-2 hover:bg-gray-100 dark:hover:bg-zinc-700"
                    onClick={(e) => {
                      e.stopPropagation();
                      option.action();
                    }}
                  >
                    {option.name}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      <div
        ref={messageBoxRef}
        className="flex flex-1 scroll-pt-20 flex-col overflow-y-auto overflow-x-hidden overscroll-contain px-2 pb-12 pt-4"
      >
        <div className="relative flex cursor-pointer flex-col items-center gap-2">
          {load ? (
            <div className="size-20 animate-pulse rounded-full bg-gray-200" />
          ) : (
            <>
              <div className="relative">
                <Avatar className="size-20">
                  <AvatarFallback className="capitalize">
                    {chatData.name?.slice(0, 2)}
                  </AvatarFallback>
                  <AvatarImage
                    data-src={chatData.displayPicture}
                    src={chatData.displayPicture || "/default.jpeg"}
                    className="displayPicture size-20 rounded-full object-cover dark:border-slate-200"
                    width={80}
                    height={80}
                    alt="Display Picture"
                  />
                </Avatar>
              </div>
            </>
          )}

          <div className="max-w-full space-y-2 text-center">
            <div className="flex items-center justify-center gap-1">
              {load ? (
                <span className="h-5 w-24 animate-pulse rounded bg-gray-200" />
              ) : (
                <>
                  <h2 className="text-base font-bold dark:text-slate-200">
                    {chatData.name || (
                      <span className="h-5 w-24 animate-pulse rounded bg-gray-200" />
                    )}
                  </h2>
                  {chatData.verified && <Statuser userId={newPerson?._id} className="size-4" />}
                </>
              )}
            </div>

            <div className="space-y-1">
              {!chatData.isGroup &&
                (load || !newPerson?.username ? (
                  <Skeleton className="mx-auto h-4 w-24" />
                ) : (
                  <Link
                    href={`/${newPerson.username}`}
                    className="text-sm text-gray-600 dark:text-gray-400"
                  >
                    @{newPerson.username}
                  </Link>
                ))}

              {load || chatData.description === undefined ? (
                <Skeleton className="mx-auto block h-4 w-36" />
              ) : (
                <p className="max-w-full wrap-break-word text-sm text-gray-600 dark:text-gray-400">
                  {chatData.description}
                </p>
              )}
            </div>

            {!chatData.isGroup && otherId && (
              <>
                <div className="flex items-center justify-center gap-4 text-sm text-gray-600 dark:text-gray-400">
                  <div>
                    {load || newPerson?.followers === undefined ? (
                      <Skeleton className="block h-4 w-16" />
                    ) : (
                      <p>{formatNo(newPerson?.followers || 0)} followers</p>
                    )}
                  </div>

                  <div>
                    {load || newPerson?.following === undefined ? (
                      <Skeleton className="block h-4 w-16" />
                    ) : (
                      <p>{formatNo(newPerson?.following || 0)} following</p>
                    )}
                  </div>
                </div>
                <div className="flex items-center justify-center gap-2">
                  {newPerson?.time && <p>Joined {timeFormatter(newPerson?.time, false)}</p>}
                </div>
                {String(newPerson?._id) === String(userdata._id) ? null : load || newPerson?.isFollowing === undefined ? (
                  <Skeleton className="block h-4 w-36" />
                ) : (
                  <div className="flex items-center justify-center gap-2">
                    <FollowPersonButton
                      viewerId={String(userdata._id)}
                      person={newPerson}
                      onChange={(next) => {
                        setNewPerson((prev) => (prev ? { ...prev, ...next } : prev));
                        // The copy kept on this device still has the old answer.
                        localStorage.removeItem(String(newPerson._id));
                      }}
                    />
                  </div>
                )}
              </>
            )}
          </div>
        </div>
        <div className="my-4 flex-1" />
      </div>

      <ChatTextarea
        quote={quote}
        newMessage={newMessage}
        setNewMessage={setNewMessage}
        handleSendMessage={handleSendMessage}
        closeQuote={closeQuote}
      />
    </div>
  );
};

export default ChatPage;
