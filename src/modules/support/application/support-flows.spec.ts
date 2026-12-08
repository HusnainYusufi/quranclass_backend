import { beforeEach, describe, expect, it } from 'vitest';
import type { Actor } from '../../../common/auth/principal.js';
import { Permission } from '../../../common/auth/permissions.js';
import { withinTarget } from '../../reporting/domain/insights.js';
import { RequesterTicketsUseCases } from './requester-tickets.use-cases.js';
import { StaffTicketsUseCases } from './staff-tickets.use-cases.js';
import { TICKET_BOOKING_ACCESS, TICKET_SESSION_ACCESS } from './ticket-links.js';
import { TicketsService } from './tickets.service.js';

/**
 * Support flows end to end over in-memory fakes (PRD §22): attachments,
 * assignment, escalation, response targets, closing, reopening and complaint
 * findings.
 */

type Row = Record<string, unknown> & { id: string };
const REQUESTER = 'u-requester';
const AGENT = 'u-agent';
const GUARD = 'u-guard';

function actor(userId: string, permissions: Permission[]): Actor {
  return {
    keycloakId: userId,
    email: null,
    emailVerified: true,
    fullName: userId,
    mfa: true,
    userId,
    roles: new Set(),
    permissions: new Set(permissions),
    isStaff: permissions.length > 0,
  };
}

function world() {
  const tickets = new Map<string, Row>();
  const messages: Row[] = [];
  const events: { type: string; payload: unknown }[] = [];
  const audits: { action: string; metadata?: unknown }[] = [];
  const files = new Map<string, { id: string; ownerId: string; ready: boolean }>();
  let seq = 0;
  const repo = {
    async create(data: Row) {
      const id = `t-${++seq}`;
      const row = {
        ...data,
        id,
        status: 'OPEN',
        assigneeId: null,
        resolvedAt: null,
        complaintOutcome: null,
        complaintOutcomeNote: null,
        complaintOutcomeById: null,
        complaintOutcomeAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      tickets.set(id, row);
      return row;
    },
    async addMessage(data: Row) {
      messages.push({ ...data, id: `m-${messages.length + 1}`, createdAt: new Date() });
    },
    async update(id: string, data: Row) {
      Object.assign(tickets.get(id) as Row, data);
    },
    async findById(id: string) {
      const t = tickets.get(id);
      return t ? { ...t } : null;
    },
    async findWithMessages(id: string) {
      const t = tickets.get(id);
      return t ? { ...t, messages: messages.filter((m) => m.ticketId === id) } : null;
    },
    async findMessageWithAttachment(ticketId: string, fileId: string) {
      return (
        messages.find(
          (m) => m.ticketId === ticketId && (m.attachmentIds as string[]).includes(fileId),
        ) ?? null
      );
    },
  };
  const tx = {
    ticket: {
      update: async ({ where, data }: { where: { id: string }; data: Row }) =>
        Object.assign(tickets.get(where.id) as Row, data),
    },
  };
  const prisma = { $transaction: async (fn: (t: unknown) => unknown) => fn(tx) };
  const storage = {
    async requireAttachable(fileId: string, ownerId: string) {
      const file = files.get(fileId);
      if (!file || file.ownerId !== ownerId || !file.ready) {
        throw Object.assign(new Error('file-not-attachable'), { code: 'file-not-attachable' });
      }
      return file;
    },
    async findFiles(ids: string[]) {
      return ids.map((id) => ({
        id,
        fileName: `${id}.pdf`,
        contentType: 'application/pdf',
        size: 1,
      }));
    },
    async downloadUrl(fileId: string) {
      return `https://files.test/${fileId}`;
    },
  };
  const bus = {
    async publish(_tx: unknown, type: string, payload: unknown) {
      events.push({ type, payload });
    },
  };
  const audit = {
    async record(entry: { action: string; metadata?: unknown }) {
      audits.push(entry);
    },
  };
  const identity = {
    async hasPermission(userId: string, permission: Permission) {
      if (userId === AGENT) return permission === Permission.SupportHandle;
      if (userId === GUARD) return true;
      return false;
    },
    async findContacts(ids: string[]) {
      return new Map(ids.map((id) => [id, { id, fullName: id, email: null, phone: null }]));
    },
  };
  const numbers = { plain: async () => `TKT-${seq + 1}` };
  const service = new TicketsService(
    repo as never,
    storage as never,
    numbers as never,
    bus as never,
    audit as never,
  );
  const staff = new StaffTicketsUseCases(
    prisma as never,
    repo as never,
    service,
    storage as never,
    identity as never,
    bus as never,
  );
  // Classes and bookings the requester takes part in (as the classes and booking modules answer).
  const partyOf = { sessions: new Set(['s-mine']), bookings: new Set(['b-mine']) };
  const linkChecks = new Map<symbol, { canLink: (a: Actor, id: string) => Promise<boolean> }>([
    [TICKET_SESSION_ACCESS, { canLink: async (_a, id) => partyOf.sessions.has(id) }],
    [TICKET_BOOKING_ACCESS, { canLink: async (_a, id) => partyOf.bookings.has(id) }],
  ]);
  const moduleRef = {
    get(token: symbol) {
      const check = linkChecks.get(token);
      if (!check) throw new Error('not provided');
      return check;
    },
  };
  const requester = new RequesterTicketsUseCases(
    prisma as never,
    repo as never,
    service,
    storage as never,
    bus as never,
    moduleRef as never,
  );
  return { tickets, messages, events, audits, files, staff, requester, linkChecks };
}

const learner = actor(REQUESTER, []);
const agent = actor(AGENT, [Permission.SupportHandle]);
const guard = actor(GUARD, [Permission.SupportHandle, Permission.SupportSafeguarding]);
const body = (text: string) => ({ body: text, attachmentIds: [] as string[] });

describe('support flows (PRD §22)', () => {
  let w: ReturnType<typeof world>;
  beforeEach(() => {
    w = world();
  });

  async function open(category = 'TECHNICAL', attachmentIds: string[] = []) {
    return w.requester.create(learner, {
      category,
      subject: 'Audio drops in class',
      body: 'The audio cut out twice.',
      attachmentIds,
    } as never);
  }

  it('accepts only the author’s own ready uploads as attachments', async () => {
    w.files.set('f-mine', { id: 'f-mine', ownerId: REQUESTER, ready: true });
    w.files.set('f-other', { id: 'f-other', ownerId: AGENT, ready: true });
    w.files.set('f-pending', { id: 'f-pending', ownerId: REQUESTER, ready: false });
    await expect(open('TECHNICAL', ['f-other'])).rejects.toThrow('file-not-attachable');
    await expect(open('TECHNICAL', ['f-pending'])).rejects.toThrow('file-not-attachable');
    const ticket = await open('TECHNICAL', ['f-mine', 'f-mine']);
    expect(w.messages[0]?.attachmentIds).toEqual(['f-mine']);
    await expect(w.requester.attachmentUrl(learner, ticket.id, 'f-mine')).resolves.toContain(
      'f-mine',
    );
  });

  it('links only a class or booking the requester takes part in', async () => {
    const withLinks = (links: { sessionId?: string; bookingId?: string }) =>
      w.requester.create(learner, {
        category: 'TECHNICAL',
        subject: 'About my class',
        body: 'Something went wrong.',
        attachmentIds: [],
        ...links,
      } as never);
    await expect(withLinks({ sessionId: 's-other' })).rejects.toMatchObject({
      code: 'class-not-found',
    });
    await expect(withLinks({ bookingId: 'b-other' })).rejects.toMatchObject({
      code: 'booking-not-found',
    });
    expect(w.tickets.size).toBe(0);
    await withLinks({ sessionId: 's-mine', bookingId: 'b-mine' });
    expect([...w.tickets.values()][0]).toMatchObject({ sessionId: 's-mine', bookingId: 'b-mine' });
  });

  it('refuses a link when the check is not available', async () => {
    w.linkChecks.clear();
    await expect(
      w.requester.create(learner, {
        category: 'TECHNICAL',
        subject: 'About my class',
        body: 'Something went wrong.',
        attachmentIds: [],
        sessionId: 's-mine',
      } as never),
    ).rejects.toMatchObject({ code: 'class-not-found' });
  });

  it('hides internal-note attachments from the requester', async () => {
    const ticket = await open();
    w.files.set('f-note', { id: 'f-note', ownerId: AGENT, ready: true });
    await w.staff.message(agent, ticket.id, {
      body: 'Checked logs',
      internal: true,
      attachmentIds: ['f-note'],
    });
    await expect(w.requester.attachmentUrl(learner, ticket.id, 'f-note')).rejects.toThrow();
    await expect(w.staff.attachmentUrl(agent, ticket.id, 'f-note')).resolves.toContain('f-note');
  });

  it('assigns the first staff member who replies, and only to support staff', async () => {
    const ticket = await open();
    await w.staff.message(agent, ticket.id, { body: 'Note', internal: true, attachmentIds: [] });
    expect(w.tickets.get(ticket.id)?.assigneeId).toBeNull();
    expect(w.tickets.get(ticket.id)?.status).toBe('IN_PROGRESS');
    await w.staff.message(agent, ticket.id, {
      body: 'Can you retry?',
      internal: false,
      attachmentIds: [],
    });
    expect(w.tickets.get(ticket.id)).toMatchObject({
      assigneeId: AGENT,
      status: 'WAITING_ON_REQUESTER',
    });
    expect(w.events.some((e) => e.type === 'ticket.replied')).toBe(true);
    await expect(
      w.staff.update(agent, ticket.id, { assigneeId: REQUESTER } as never),
    ).rejects.toThrow('The assignee must be support staff.');
  });

  it('starts child-safety reports urgent, hidden from staff without safeguarding access', async () => {
    const ticket = await open('CHILD_SAFETY');
    expect(w.tickets.get(ticket.id)?.priority).toBe('URGENT');
    await expect(w.staff.get(agent, ticket.id)).rejects.toThrow();
    await expect(w.staff.update(guard, ticket.id, { assigneeId: AGENT } as never)).rejects.toThrow(
      'safeguarding access',
    );
    await w.staff.update(guard, ticket.id, { assigneeId: GUARD } as never);
    expect(w.tickets.get(ticket.id)?.assigneeId).toBe(GUARD);
  });

  it('escalates priority and records the change in the audit trail', async () => {
    const ticket = await open();
    await w.staff.update(agent, ticket.id, { priority: 'HIGH' } as never);
    expect(w.tickets.get(ticket.id)?.priority).toBe('HIGH');
    expect(w.audits.find((a) => a.action === 'ticket.updated')?.metadata).toEqual({
      priority: { from: 'NORMAL', to: 'HIGH' },
    });
  });

  it('measures first responses against the target for the priority', () => {
    expect(withinTarget('URGENT', 45)).toBe(true);
    expect(withinTarget('URGENT', 61)).toBe(false);
    expect(withinTarget('NORMAL', 24 * 60)).toBe(true);
    expect(withinTarget('LOW', 3 * 24 * 60 + 1)).toBe(false);
  });

  it('reopens a resolved ticket when the requester writes, and refuses a closed one', async () => {
    const ticket = await open();
    await w.staff.update(agent, ticket.id, { status: 'RESOLVED' } as never);
    expect(w.tickets.get(ticket.id)?.resolvedAt).toBeInstanceOf(Date);
    await w.requester.reply(learner, ticket.id, body('Still broken'));
    expect(w.tickets.get(ticket.id)).toMatchObject({ status: 'OPEN', resolvedAt: null });
    await w.staff.update(agent, ticket.id, { status: 'CLOSED' } as never);
    await expect(w.requester.reply(learner, ticket.id, body('Hello?'))).rejects.toThrow(
      'This ticket is closed',
    );
  });

  it('keeps tickets private to their requester', async () => {
    const ticket = await open();
    await expect(w.requester.get(actor('u-someone', []), ticket.id)).rejects.toThrow();
  });

  it('records a complaint finding only on complaints, with a note', async () => {
    const technical = await open();
    await expect(
      w.staff.setComplaintOutcome(agent, technical.id, { outcome: 'VERIFIED', note: 'Logs' }),
    ).rejects.toThrow('Only complaints');
    const complaint = await open('TEACHER_COMPLAINT');
    await expect(
      w.staff.setComplaintOutcome(agent, complaint.id, { outcome: 'VERIFIED' }),
    ).rejects.toThrow('what the finding rests on');
    const view = await w.staff.setComplaintOutcome(agent, complaint.id, {
      outcome: 'VERIFIED',
      note: 'Recording confirms the Ustad left early.',
    });
    expect(view.complaint).toMatchObject({ outcome: 'VERIFIED', decidedById: AGENT });
    expect(w.audits.at(-1)).toMatchObject({ action: 'ticket.complaint_outcome' });
    const cleared = await w.staff.setComplaintOutcome(agent, complaint.id, { outcome: null });
    expect(cleared.complaint).toBeNull();
  });
});
