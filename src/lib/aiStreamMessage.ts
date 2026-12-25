import type { MessageAttributes } from "@/lib/types/type";

/**
 * What the socket server sends while the AI bot writes a reply (`aiStream`). `text` is the whole
 * reply so far, not just the newest words, so a missed event is repaired by the next one.
 */
export type AiStreamEvent = {
  messageId: string;
  failed?: boolean;
  done?: boolean;
  text?: string;
  chatId?: string;
  receiverId?: string;
  chatType?: MessageAttributes["chatType"];
  sender?: MessageAttributes["sender"];
  timestamp?: string;
};

/** The chat message shown while the reply is still being written. It has the id the saved message will have. */
export function streamingMessage(event: AiStreamEvent): MessageAttributes | null {
  if (!event.messageId || !event.chatId || !event.sender || !event.receiverId) return null;
  return {
    _id: event.messageId,
    chatId: event.chatId,
    receiverId: event.receiverId,
    content: event.text ?? "",
    timestamp: event.timestamp ?? new Date().toISOString(),
    messageType: "Markdown",
    isRead: {},
    sender: event.sender,
    reactions: [],
    attachments: [],
    quotedMessageId: "",
    status: "sent",
    chatType: event.chatType ?? "DM",
  } as MessageAttributes;
}
