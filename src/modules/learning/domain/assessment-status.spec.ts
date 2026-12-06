import { describe, expect, it } from 'vitest';
import { publishedStatus } from './assessment-status.js';

describe('publishedStatus', () => {
  it('maps drafts and submissions', () => {
    expect(publishedStatus({ status: 'DRAFT', supervisorNotes: null })).toBe('DRAFT');
    expect(publishedStatus({ status: 'SUBMITTED', supervisorNotes: null })).toBe('SUBMITTED');
  });

  it('counts supervisor notes as a review only once submitted', () => {
    expect(publishedStatus({ status: 'SUBMITTED', supervisorNotes: 'Good tajweed.' })).toBe(
      'REVIEWED',
    );
    expect(publishedStatus({ status: 'DRAFT', supervisorNotes: 'Early note' })).toBe('DRAFT');
  });
});
