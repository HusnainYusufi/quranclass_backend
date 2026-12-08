import { describe, expect, it, vi } from 'vitest';
import type { Actor } from '../../../common/auth/principal.js';
import type { StudentsFacade } from '../../students/index.js';
import type { TeachersFacade } from '../../teachers/index.js';
import type { SessionRepository } from '../infrastructure/session.repository.js';
import { SessionAccess } from './session-access.js';
import { TicketSessionAccess } from './ticket-session-access.js';

/** A support ticket may name a class only for its participants; a guardian counts for their child. */

const session = { id: 'c1', teacherId: 't1', studentId: 's-child' };

function access() {
  const sessions = { findById: vi.fn(async (id: string) => (id === 'c1' ? session : null)) };
  const teachers = { findSummary: vi.fn(async () => ({ id: 't1', userId: 'u-ustad' })) };
  const students = {
    findSummaries: vi.fn(async () => new Map([['s-child', { id: 's-child', userId: 'u-child' }]])),
    canActFor: vi.fn(async (userId: string) => userId === 'u-parent'),
  };
  return new TicketSessionAccess(
    new SessionAccess(
      sessions as unknown as SessionRepository,
      teachers as unknown as TeachersFacade,
      students as unknown as StudentsFacade,
    ),
  );
}

const user = (userId: string) => ({ userId }) as Actor;

describe('TicketSessionAccess', () => {
  it.each(['u-child', 'u-parent', 'u-ustad'])('lets %s link the class', async (id) => {
    await expect(access().canLink(user(id), 'c1')).resolves.toBe(true);
  });

  it('refuses a stranger and an unknown class', async () => {
    await expect(access().canLink(user('u-stranger'), 'c1')).resolves.toBe(false);
    await expect(access().canLink(user('u-child'), 'c-unknown')).resolves.toBe(false);
  });
});
