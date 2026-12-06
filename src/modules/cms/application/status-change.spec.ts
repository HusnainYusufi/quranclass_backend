import { describe, expect, it } from 'vitest';
import { statusChange } from './cms-admin.use-cases.js';

describe('statusChange', () => {
  it('stamps the first publication and keeps it afterwards', () => {
    const first = statusChange('publish', null);
    expect(first.status).toBe('PUBLISHED');
    expect(first.publishedAt).toBeInstanceOf(Date);
    const original = new Date('2026-01-01T00:00:00Z');
    expect(statusChange('publish', original).publishedAt).toBe(original);
  });

  it('unpublishes to draft and archives without losing the date', () => {
    const date = new Date('2026-01-01T00:00:00Z');
    expect(statusChange('unpublish', date)).toEqual({ status: 'DRAFT', publishedAt: date });
    expect(statusChange('archive', null)).toEqual({ status: 'ARCHIVED', publishedAt: null });
  });
});
