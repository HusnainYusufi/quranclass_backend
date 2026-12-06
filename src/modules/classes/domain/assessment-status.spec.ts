import { describe, expect, it } from 'vitest';
import { statusesBefore } from './assessment-status.js';

describe('statusesBefore', () => {
  it('lists only earlier statuses', () => {
    expect(statusesBefore('DRAFT')).toEqual(['NONE']);
    expect(statusesBefore('SUBMITTED')).toEqual(['NONE', 'DRAFT']);
    expect(statusesBefore('REVIEWED')).toEqual(['NONE', 'DRAFT', 'SUBMITTED']);
  });

  it('never lets a session go back to NONE', () => {
    expect(statusesBefore('NONE')).toEqual([]);
  });
});
