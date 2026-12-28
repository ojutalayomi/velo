import type { CallPerson } from "@/lib/call/callState";
import { formatCallDuration, type CallOutcome } from "@/lib/callRecord";
import { formatChatTime } from "@/lib/chatTime";

/** One row of the call history page, as the API sends it. Safe to import in the browser. */
export interface CallHistoryItem {
  id: string;
  chatId: string;
  chatType: "DM" | "Group" | "People";
  callType: "audio" | "video";
  /** From the viewer's side. */
  direction: "outgoing" | "incoming" | "missed" | "declined";
  outcome: CallOutcome;
  durationSec: number;
  participants: number;
  endedAt: string;
  /** The other person, or the group. */
  peer: { id?: string; name: string; avatar: string };
  /** Everyone else in a call between hand-picked people, to ring them again. */
  people?: CallPerson[];
  /** It can be called again (for a chat: the viewer is still in it). */
  available: boolean;
}

/** "Outgoing · 2m 5s", "Missed", "No answer"... */
export function callHistoryLabel(item: CallHistoryItem): string {
  if (item.direction === "missed") return "Missed";
  if (item.direction === "declined") return "You declined";
  if (item.outcome === "missed") return "No answer";
  if (item.outcome === "declined") return "Declined";
  const people = item.chatType !== "DM" ? ` · ${item.participants} people` : "";
  return `${item.direction === "outgoing" ? "Outgoing" : "Incoming"} · ${formatCallDuration(item.durationSec)}${people}`;
}

/** The day as in the chat list, with the clock kept: "2:05 PM", "Yesterday, 2:05 PM", "Mar 3, 2:05 PM". */
export function callTime(value: string, now: Date = new Date()): string {
  const day = formatChatTime(value, now);
  const clock = formatChatTime(value, new Date(value));
  return day === clock ? clock : `${day}, ${clock}`;
}
