import type { FileObject, Ticket, TicketMessage } from '../../../generated/prisma/client.js';
import type { TicketDetailView, TicketSummaryView } from '../support.contracts.js';

export function toTicketSummary(ticket: Ticket): TicketSummaryView {
  return {
    id: ticket.id,
    number: ticket.number,
    category: ticket.category,
    priority: ticket.priority,
    status: ticket.status,
    subject: ticket.subject,
    assigneeId: ticket.assigneeId,
    createdAt: ticket.createdAt.toISOString(),
    updatedAt: ticket.updatedAt.toISOString(),
    resolvedAt: ticket.resolvedAt?.toISOString() ?? null,
  };
}

export interface MessageContext {
  readonly files: ReadonlyMap<string, FileObject>;
  /** User ID → full name; used only in the staff view. */
  readonly names: ReadonlyMap<string, string>;
  /** Staff see internal notes and staff names. */
  readonly staffView: boolean;
}

export function toTicketDetail(
  ticket: Ticket,
  messages: readonly TicketMessage[],
  context: MessageContext,
): TicketDetailView {
  return {
    ...toTicketSummary(ticket),
    sessionId: ticket.sessionId,
    bookingId: ticket.bookingId,
    messages: messages
      .filter((message) => context.staffView || !message.internal)
      .map((message) => {
        const fromRequester = message.authorId === ticket.requesterId;
        return {
          id: message.id,
          authorRole: fromRequester ? ('REQUESTER' as const) : ('STAFF' as const),
          authorName:
            context.staffView || fromRequester
              ? (context.names.get(message.authorId) ?? null)
              : null,
          body: message.body,
          internal: message.internal,
          attachments: message.attachmentIds
            .map((id) => context.files.get(id))
            .filter((file): file is FileObject => file !== undefined)
            .map((file) => ({
              id: file.id,
              originalName: file.originalName,
              contentType: file.contentType,
              sizeBytes: file.sizeBytes,
            })),
          createdAt: message.createdAt.toISOString(),
        };
      }),
  };
}
