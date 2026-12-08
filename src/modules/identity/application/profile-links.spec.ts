import { describe, expect, it } from 'vitest';
import { ProfileLinksRegistry } from './profile-links.js';

describe('ProfileLinksRegistry', () => {
  it('defaults to no links', async () => {
    await expect(new ProfileLinksRegistry().forUser('u1')).resolves.toEqual({
      studentProfileId: null,
      guardedStudentIds: [],
      teacherProfileId: null,
      guardianConsent: null,
    });
  });

  it('merges what each source owns', async () => {
    const registry = new ProfileLinksRegistry();
    registry.register('students', (userId) =>
      Promise.resolve({ studentProfileId: `s-${userId}`, guardedStudentIds: ['c1'] }),
    );
    registry.register('teachers', () => Promise.resolve({ teacherProfileId: 't1' }));
    await expect(registry.forUser('u1')).resolves.toEqual({
      studentProfileId: 's-u1',
      guardedStudentIds: ['c1'],
      teacherProfileId: 't1',
      guardianConsent: null,
    });
  });
});
