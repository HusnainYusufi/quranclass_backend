import { z } from 'zod';
import { FilePurpose, FileStatus } from '../../generated/prisma/enums.js';
import { ALLOWED_CONTENT_TYPES } from './domain/upload-policy.js';

export const createUploadSchema = z.strictObject({
  purpose: z.enum(FilePurpose),
  contentType: z.enum(ALLOWED_CONTENT_TYPES),
  sizeBytes: z
    .int()
    .min(1)
    .max(100 * 1024 * 1024),
  fileName: z.string().trim().min(1).max(200).optional(),
});

export type CreateUploadBody = z.infer<typeof createUploadSchema>;

export const uploadTicketSchema = z.object({
  fileId: z.uuid(),
  method: z.literal('PUT'),
  uploadUrl: z.url(),
  /** Send exactly these headers with the PUT. */
  headers: z.record(z.string(), z.string()),
  expiresAt: z.iso.datetime(),
});

export type UploadTicket = z.infer<typeof uploadTicketSchema>;

export const fileSchema = z.object({
  id: z.uuid(),
  purpose: z.enum(FilePurpose),
  status: z.enum(FileStatus),
  contentType: z.string(),
  sizeBytes: z.int(),
  originalName: z.string().nullable(),
  createdAt: z.iso.datetime(),
});

export type FileResponse = z.infer<typeof fileSchema>;
