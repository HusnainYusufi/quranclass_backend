import { z } from 'zod';
import { pageQuerySchema, pageSchema } from '../../common/http/pagination.js';
import { AgreementParty } from '../../generated/prisma/enums.js';

/** Staff agreements register (PRD §18 "Agreements"). */
export const agreementRegisterQuerySchema = pageQuerySchema.extend({
  /** A name, email or phone of a party, or the Ustad's display name. */
  q: z.string().trim().min(2).max(100).optional(),
});
export type AgreementRegisterQuery = z.infer<typeof agreementRegisterQuerySchema>;

const person = z.object({ id: z.uuid(), name: z.string().nullable() });

export const registeredAgreementSchema = z.object({
  id: z.uuid(),
  bookingId: z.uuid(),
  bookingStatus: z.string(),
  version: z.string(),
  payer: person,
  ustad: person,
  learner: z.object({ id: z.uuid(), name: z.string().nullable() }),
  acceptances: z.array(z.object({ party: z.enum(AgreementParty), acceptedAt: z.iso.datetime() })),
  /** Both the payer and the Ustad accepted. */
  complete: z.boolean(),
  createdAt: z.iso.datetime(),
});
export type RegisteredAgreementView = z.infer<typeof registeredAgreementSchema>;
export const registeredAgreementPageSchema = pageSchema(registeredAgreementSchema);

export const registeredAgreementDetailSchema = registeredAgreementSchema.extend({
  /** The terms exactly as both sides saw them when the booking was made. */
  terms: z.record(z.string(), z.unknown()),
  acceptances: z.array(
    z.object({
      party: z.enum(AgreementParty),
      userId: z.uuid(),
      name: z.string().nullable(),
      version: z.string(),
      acceptedAt: z.iso.datetime(),
      ipAddress: z.string().nullable(),
      userAgent: z.string().nullable(),
    }),
  ),
});
export type RegisteredAgreementDetailView = z.infer<typeof registeredAgreementDetailSchema>;

export const teacherAgreementRecordSchema = z.object({
  id: z.uuid(),
  userId: z.uuid(),
  name: z.string().nullable(),
  email: z.string().nullable(),
  version: z.string(),
  acceptedAt: z.iso.datetime(),
  ipAddress: z.string().nullable(),
  userAgent: z.string().nullable(),
  revokedAt: z.iso.datetime().nullable(),
});
export type TeacherAgreementRecordView = z.infer<typeof teacherAgreementRecordSchema>;
export const teacherAgreementPageSchema = pageSchema(teacherAgreementRecordSchema);
