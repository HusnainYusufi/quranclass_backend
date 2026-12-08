import type { ChangeRequestKind, QualificationType } from '../../../generated/prisma/enums.js';

/** Credentials shown as badges; mirrors CREDENTIAL_TYPES in the contracts. */
const BADGE_TYPES: ReadonlySet<QualificationType> = new Set([
  'HAFIZ',
  'QARI',
  'ALIM',
  'TAJWEED',
  'IJAZAH',
]);

/** Kinds where several requests may wait at once; others allow one pending request. */
export const MULTI_PENDING_KINDS: ReadonlySet<ChangeRequestKind> = new Set(['QUALIFICATION']);

export type FileRole = 'photo' | 'video' | 'document';

/** What kind of file each request kind takes. */
export function fileRoleFor(kind: ChangeRequestKind): FileRole | null {
  switch (kind) {
    case 'PHOTO':
      return 'photo';
    case 'INTRO_VIDEO':
      return 'video';
    case 'QUALIFICATION':
    case 'IDENTITY_DOCUMENTS':
      return 'document';
    case 'PROFILE_DETAILS':
      return null;
  }
}

/** True when the uploaded file's type fits its role: images, videos, or images and PDFs. */
export function fileFits(role: FileRole, contentType: string): boolean {
  const type = contentType.toLowerCase();
  switch (role) {
    case 'photo':
      return type.startsWith('image/');
    case 'video':
      return type.startsWith('video/');
    case 'document':
      return type.startsWith('image/') || type === 'application/pdf';
  }
}

/** Badges after a verified qualification of this type is added. */
export function credentialsAfter(
  current: readonly QualificationType[],
  added: QualificationType,
): QualificationType[] {
  if (!BADGE_TYPES.has(added) || current.includes(added)) {
    return [...current];
  }
  return [...current, added];
}
