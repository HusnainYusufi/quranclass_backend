import { FilePurpose } from '../../../generated/prisma/enums.js';

const MB = 1024 * 1024;

const IMAGES = ['image/jpeg', 'image/png', 'image/webp'] as const;
const DOCUMENTS = [...IMAGES, 'application/pdf'] as const;
const VIDEOS = ['video/mp4', 'video/webm'] as const;

export type AllowedContentType = (typeof DOCUMENTS)[number] | (typeof VIDEOS)[number];

export const ALLOWED_CONTENT_TYPES: readonly AllowedContentType[] = [...DOCUMENTS, ...VIDEOS];

interface Rule {
  readonly types: readonly AllowedContentType[];
  readonly maxBytes: number;
}

/** What each kind of upload may contain (PRD §28: upload validation). */
const RULES: Readonly<Record<FilePurpose, readonly Rule[]>> = {
  AVATAR: [{ types: IMAGES, maxBytes: 5 * MB }],
  TEACHER_DOCUMENT: [
    { types: DOCUMENTS, maxBytes: 10 * MB },
    { types: VIDEOS, maxBytes: 100 * MB },
  ],
  PAYMENT_PROOF: [{ types: DOCUMENTS, maxBytes: 10 * MB }],
  TICKET_ATTACHMENT: [{ types: DOCUMENTS, maxBytes: 10 * MB }],
  CMS_MEDIA: [{ types: IMAGES, maxBytes: 10 * MB }],
};

/** @returns null when allowed, otherwise the reason. */
export function checkUpload(
  purpose: FilePurpose,
  contentType: AllowedContentType,
  sizeBytes: number,
): string | null {
  const rule = RULES[purpose].find((candidate) => candidate.types.includes(contentType));
  if (!rule) {
    return `${contentType} is not accepted for this upload.`;
  }
  if (sizeBytes > rule.maxBytes) {
    return `The file is larger than ${rule.maxBytes / MB} MB.`;
  }
  return null;
}

/** Checks the file's first bytes against its declared type, so a renamed file is refused. */
export function matchesSignature(contentType: AllowedContentType, head: Buffer): boolean {
  const startsWith = (bytes: number[], offset = 0) =>
    head.length >= offset + bytes.length &&
    bytes.every((byte, index) => head[offset + index] === byte);
  const ascii = (text: string) => [...Buffer.from(text, 'latin1')];

  switch (contentType) {
    case 'image/jpeg':
      return startsWith([0xff, 0xd8, 0xff]);
    case 'image/png':
      return startsWith([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    case 'image/webp':
      return startsWith(ascii('RIFF')) && startsWith(ascii('WEBP'), 8);
    case 'application/pdf':
      return startsWith(ascii('%PDF-'));
    case 'video/mp4':
      return startsWith(ascii('ftyp'), 4);
    case 'video/webm':
      return startsWith([0x1a, 0x45, 0xdf, 0xa3]);
  }
}
