import { describe, expect, it } from 'vitest';
import { credentialsAfter, fileFits, fileRoleFor, MULTI_PENDING_KINDS } from './change-request.js';

describe('change request files', () => {
  it('maps each kind to the file it takes', () => {
    expect(fileRoleFor('PHOTO')).toBe('photo');
    expect(fileRoleFor('INTRO_VIDEO')).toBe('video');
    expect(fileRoleFor('QUALIFICATION')).toBe('document');
    expect(fileRoleFor('IDENTITY_DOCUMENTS')).toBe('document');
    expect(fileRoleFor('PROFILE_DETAILS')).toBeNull();
  });

  it('accepts only fitting content types', () => {
    expect(fileFits('photo', 'image/jpeg')).toBe(true);
    expect(fileFits('photo', 'video/mp4')).toBe(false);
    expect(fileFits('video', 'video/mp4')).toBe(true);
    expect(fileFits('document', 'application/pdf')).toBe(true);
    expect(fileFits('document', 'IMAGE/PNG')).toBe(true);
    expect(fileFits('document', 'video/mp4')).toBe(false);
  });

  it('allows several pending requests only for qualifications', () => {
    expect(MULTI_PENDING_KINDS.has('QUALIFICATION')).toBe(true);
    expect(MULTI_PENDING_KINDS.has('PHOTO')).toBe(false);
  });
});

describe('credentialsAfter', () => {
  it('adds a badge type once', () => {
    expect(credentialsAfter(['HAFIZ'], 'QARI')).toEqual(['HAFIZ', 'QARI']);
    expect(credentialsAfter(['HAFIZ'], 'HAFIZ')).toEqual(['HAFIZ']);
  });

  it('ignores qualifications that are not badges', () => {
    expect(credentialsAfter(['HAFIZ'], 'DEGREE')).toEqual(['HAFIZ']);
  });
});
