import type { BookingType, LearnerLevel, Specialization } from '../../../generated/prisma/enums.js';
import type { WeeklySlot } from './schedule.js';

export interface AgreementInput {
  readonly version: string;
  readonly ustad: { readonly teacherId: string; readonly displayName: string };
  readonly learner: { readonly studentId: string; readonly fullName: string };
  readonly payer: { readonly userId: string; readonly fullName: string };
  readonly course: {
    readonly specialization: Specialization;
    readonly level: LearnerLevel;
    readonly packageKey: string;
    readonly packageName: string;
    readonly type: BookingType;
  };
  readonly schedule: {
    readonly timezone: string;
    readonly durationMinutes: number;
    readonly weeklySlots: readonly WeeklySlot[];
    readonly sessionStarts: readonly Date[];
    readonly sessionsPerPeriod: number;
  };
  readonly fees: {
    readonly currency: string;
    readonly subtotalMinor: number;
    readonly discountMinor: number;
    readonly totalMinor: number;
    readonly couponCode: string | null;
  };
  readonly validity: {
    readonly firstSessionOn: string;
    readonly periodEndsOn: string;
    readonly autoRenew: boolean;
  };
  /** Null in a preview: the due time is set when the Ustad accepts. */
  readonly payment: { readonly dueBy: Date | null };
  readonly policy: AgreementPolicy;
  /** The published agreement text this version refers to (CMS slug `booking-agreement`). */
  readonly document: AgreementDocument;
}

/** The rules the platform applies to this booking, read back from the snapshot (PRD §20). */
export interface AgreementPolicy {
  readonly cancellationNoticeHours: number;
  /** Share of a learner-side cancellation refund kept as a fee (`cancellation.feeBasisPoints`). */
  readonly cancellationFeeBasisPoints?: number;
  /** A class can be moved up to this many hours before it starts. */
  readonly rescheduleNoticeHours: number;
  readonly graceMinutes: number;
  readonly studentNoShowPaysTeacher: boolean;
}

export interface AgreementDocumentText {
  readonly title: string;
  /** Markdown, as published. */
  readonly body: string;
  readonly publishedAt: string | null;
  readonly updatedAt: string;
}

/**
 * The full agreement wording for the version accepted, copied from the CMS
 * at the time, so the version label is tied to the text people saw. Null
 * per locale while it has not been published.
 */
export interface AgreementDocument {
  readonly slug: string;
  readonly version: string;
  readonly en: AgreementDocumentText | null;
  readonly ur: AgreementDocumentText | null;
}

export const AGREEMENT_DOCUMENT_SLUG = 'booking-agreement';

/**
 * The terms both parties accept (PRD §8, AC-11): parties, course, fees,
 * schedule, validity, payment, cancellation and missed-class terms. Stored as
 * a snapshot and never edited.
 */
export function buildAgreementTerms(input: AgreementInput) {
  return {
    version: input.version,
    parties: { ustad: input.ustad, learner: input.learner, payer: input.payer },
    course: input.course,
    schedule: {
      timezone: input.schedule.timezone,
      durationMinutes: input.schedule.durationMinutes,
      weeklySlots: input.schedule.weeklySlots.map((slot) => ({ ...slot })),
      sessionStarts: input.schedule.sessionStarts.map((start) => start.toISOString()),
      sessionsPerPeriod: input.schedule.sessionsPerPeriod,
    },
    fees: {
      ...input.fees,
      renewal: input.validity.autoRenew
        ? 'Renews every period at the same fee until cancelled. Renewal invoices carry no coupon.'
        : null,
    },
    validity: input.validity,
    payment: {
      dueBy: input.payment.dueBy?.toISOString() ?? null,
      terms:
        'Pay by the due time using a method shown on the invoice and upload the proof. Classes are confirmed once finance has verified that the funds were received. Unpaid held classes are released at the due time.',
    },
    cancellation: {
      noticeHours: input.policy.cancellationNoticeHours,
      feeBasisPoints: input.policy.cancellationFeeBasisPoints ?? 0,
      terms: `Either party may ask to cancel; the platform reviews every request. Classes inside the ${input.policy.cancellationNoticeHours}-hour notice period are still due when the learner cancels. Unused paid classes are refunded or credited.${cancellationFeeTerm(input.policy.cancellationFeeBasisPoints ?? 0)}`,
    },
    missedClasses: {
      graceMinutes: input.policy.graceMinutes,
      studentNoShow: input.policy.studentNoShowPaysTeacher
        ? 'Counts as a taught class.'
        : 'Is reviewed; the class may be replaced.',
      ustadNoShow: 'The class is replaced at a time both agree, or refunded.',
      interrupted:
        'Disconnections are not absences. Classes cut short by connection problems are reviewed and may be replaced.',
    },
    monitoring:
      'Classes may be observed by authorized moderators for safety and quality. Observers cannot speak or record.',
    policy: { ...input.policy },
    document: input.document,
  };
}

export type AgreementTerms = ReturnType<typeof buildAgreementTerms>;

/** The fee sentence of the cancellation terms; empty when no fee applies. */
function cancellationFeeTerm(basisPoints: number): string {
  if (basisPoints <= 0) {
    return '';
  }
  const percent = (basisPoints / 100).toLocaleString('en-US', { maximumFractionDigits: 2 });
  return ` When the learner cancels, a cancellation fee of ${percent}% of the refund is kept; no fee applies when the Ustad cancels or the reason is on the Ustad's or the platform's side.`;
}
