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
  readonly payment: { readonly dueBy: Date };
  readonly policy: {
    readonly cancellationNoticeHours: number;
    readonly graceMinutes: number;
    readonly studentNoShowPaysTeacher: boolean;
  };
}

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
      dueBy: input.payment.dueBy.toISOString(),
      terms:
        'Pay by the due time using a method shown on the invoice and upload the proof. Classes are confirmed once finance has verified that the funds were received. Unpaid held classes are released at the due time.',
    },
    cancellation: {
      noticeHours: input.policy.cancellationNoticeHours,
      terms: `Either party may ask to cancel; the platform reviews every request. Classes inside the ${input.policy.cancellationNoticeHours}-hour notice period are still due when the learner cancels. Unused paid classes are refunded or credited.`,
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
  };
}

export type AgreementTerms = ReturnType<typeof buildAgreementTerms>;
