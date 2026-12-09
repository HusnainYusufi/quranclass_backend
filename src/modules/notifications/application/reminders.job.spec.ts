import { describe, expect, it, vi } from 'vitest';
import { RemindersJob } from './reminders.job.js';

const now = new Date('2026-12-08T10:00:00Z');

function setup(sessions: { id: string; startsAt: Date }[], offsets = [30]) {
  const send = vi.fn().mockResolvedValue(1);
  const between = vi
    .fn()
    .mockResolvedValue(
      sessions.map((session) => ({ ...session, teacherId: 't1', studentId: 's1' })),
    );
  const job = new RemindersJob(
    { $transaction: (fn: (tx: unknown) => unknown) => fn({}) } as never,
    { register: vi.fn() } as never,
    { sessionsStartingBetween: between } as never,
    { get: vi.fn().mockResolvedValue(offsets) } as never,
    { send } as never,
    {
      teacher: vi.fn().mockResolvedValue({ userId: 'ustad-user' }),
      learnerContacts: vi.fn().mockResolvedValue(['learner-user', 'parent-user']),
    } as never,
  );
  return { job, send, between };
}

describe('RemindersJob', () => {
  it('reminds the Ustad and the learner side once per session and offset', async () => {
    const startsAt = new Date(now.getTime() + 30 * 60_000);
    const { job, send, between } = setup([{ id: 'sess-1', startsAt }]);
    await expect(job.run(now)).resolves.toBe(1);
    const [from, to] = between.mock.calls[0] as [Date, Date];
    expect(from.getTime()).toBeLessThan(startsAt.getTime());
    expect(to.getTime()).toBeGreaterThan(startsAt.getTime());
    expect(send).toHaveBeenCalledWith(
      {},
      expect.objectContaining({
        userIds: ['ustad-user', 'learner-user', 'parent-user'],
        template: 'class.reminder',
        dedupeBase: 'reminder:sess-1:30',
        sessionId: 'sess-1',
        data: { startsAt: startsAt.toISOString(), minutes: 30 },
      }),
    );
  });

  it('skips classes that already started and checks every offset', async () => {
    const { job, send, between } = setup([{ id: 'late', startsAt: now }], [1440, 30]);
    await expect(job.run(now)).resolves.toBe(0);
    expect(between).toHaveBeenCalledTimes(2);
    expect(send).not.toHaveBeenCalled();
  });

  it('keeps going when one reminder fails', async () => {
    const startsAt = new Date(now.getTime() + 30 * 60_000);
    const { job, send } = setup([
      { id: 'a', startsAt },
      { id: 'b', startsAt },
    ]);
    send.mockRejectedValueOnce(new Error('db down'));
    await expect(job.run(now)).resolves.toBe(1);
    expect(send).toHaveBeenCalledTimes(2);
  });
});
