export const TICKET_PRIORITIES = ["low", "medium", "high", "urgent"] as const;
export type TicketPriority = (typeof TICKET_PRIORITIES)[number];

export const TICKET_SUBJECT_MAX = 120;
export const TICKET_BODY_MAX = 4000;
/** Most tickets one person may send per day, so the inbox can't be flooded. */
export const TICKETS_PER_DAY = 5;

export type TicketInput = { subject: string; description: string; priority: TicketPriority };

/** Checks what the form sent. Returns the cleaned ticket, or the message to show. */
export function parseTicket(body: unknown): { ok: true; ticket: TicketInput } | { ok: false; message: string } {
  const data = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const subject = typeof data.subject === "string" ? data.subject.trim() : "";
  const description = typeof data.description === "string" ? data.description.trim() : "";
  const priority = TICKET_PRIORITIES.includes(data.priority as TicketPriority)
    ? (data.priority as TicketPriority)
    : "medium";
  if (!subject) return { ok: false, message: "Add a subject." };
  if (subject.length > TICKET_SUBJECT_MAX) {
    return { ok: false, message: `Keep the subject under ${TICKET_SUBJECT_MAX} characters.` };
  }
  if (!description) return { ok: false, message: "Describe the problem." };
  if (description.length > TICKET_BODY_MAX) {
    return { ok: false, message: `Keep the description under ${TICKET_BODY_MAX} characters.` };
  }
  return { ok: true, ticket: { subject, description, priority } };
}
