import { z } from 'zod';

interface Definition<S extends z.ZodType> {
  readonly schema: S;
  readonly defaultValue: z.output<S>;
  readonly description: string;
}

function define<S extends z.ZodType>(
  schema: S,
  defaultValue: z.output<S>,
  description: string,
): Definition<S> {
  return { schema, defaultValue: schema.parse(defaultValue), description };
}

const int = (min: number, max: number) => z.int().min(min).max(max);
const version = z.string().trim().min(1).max(40);

const criterionWeights = z.strictObject({
  recitation: int(0, 100),
  tajweed: int(0, 100),
  teaching: int(0, 100),
  communication: int(0, 100),
  experience: int(0, 100),
  professionalism: int(0, 100),
  technical: int(0, 100),
});

export const interviewScoringSchema = z
  .strictObject({
    weights: criterionWeights.refine(
      (weights) => Object.values(weights).reduce((sum, weight) => sum + weight, 0) === 100,
      'Weights must add up to 100.',
    ),
    /** Minimum weighted score for each rank. Below `certified` is not qualified. */
    thresholds: z
      .strictObject({ certified: int(0, 100), advanced: int(0, 100), expert: int(0, 100) })
      .refine(
        (t) => t.certified < t.advanced && t.advanced < t.expert,
        'Thresholds must rise: certified < advanced < expert.',
      ),
  })
  .readonly();

export type InterviewScoring = z.output<typeof interviewScoringSchema>;

/**
 * Every setting, with its schema and the PRD's proposed default (§40). Values
 * changed by super admins are stored in `system_settings`; code never
 * hardcodes these policies.
 */
export const SETTINGS = {
  'students.adultAge': define(int(13, 21), 18, 'Age from which a learner needs no guardian'),
  // PRD §40 leaves the minimum age to a business decision with the guardian
  // consent policy; these defaults are placeholders until it is made.
  'students.minSelfRegistrationAge': define(
    int(5, 18),
    13,
    'Youngest age that may sign up with their own login (with guardian confirmation); younger children are added by a parent. Pending business decision (PRD §40)',
  ),
  'students.minChildAge': define(
    int(2, 12),
    4,
    'Youngest age a parent may add as a child learner. Pending business decision (PRD §40)',
  ),
  'students.guardianLinkDays': define(
    int(1, 30),
    7,
    'Days a guardian confirmation link stays valid',
  ),
  'teachers.reapplicationDays': define(
    int(0, 3650),
    90,
    'Days before a rejected applicant may reapply',
  ),
  'teachers.formerStudentAccessDays': define(
    int(0, 365),
    30,
    "Days after a learner's last class that their Ustad may still see their progress",
  ),
  'teachers.interviewScoring': define(
    interviewScoringSchema,
    {
      weights: {
        recitation: 25,
        tajweed: 25,
        teaching: 20,
        communication: 10,
        experience: 10,
        professionalism: 5,
        technical: 5,
      },
      thresholds: { certified: 60, advanced: 75, expert: 90 },
    },
    'Interview criterion weights and rank thresholds',
  ),
  'finance.commissionBasisPoints': define(
    int(0, 10_000),
    2000,
    'Default platform commission (2000 = 20%)',
  ),
  'finance.settlementCycle': define(
    z.enum(['WEEKLY', 'MONTHLY']),
    'WEEKLY',
    'Teacher settlement cycle',
  ),
  'finance.settlementHoldDays': define(
    int(0, 60),
    7,
    'Days before an earning becomes withdrawable',
  ),
  'finance.verificationSlaHours': define(
    int(1, 168),
    24,
    'Hours finance has to verify a payment before staff are alerted',
  ),
  'finance.firstClassAlertHours': define(
    int(1, 72),
    12,
    "Alert staff when an unverified payment's first class is this many hours away",
  ),
  'trial.enabled': define(z.boolean(), true, 'Whether trial classes are offered'),
  'trial.durationMinutes': define(int(10, 60), 20, 'Trial class length'),
  'trial.perStudent': define(int(0, 10), 1, 'Trials allowed per student'),
  'trial.priceMinor': define(int(0, 10_000_000), 0, 'Trial price in minor units (0 = free)'),
  'booking.allowedDurations': define(
    z.array(int(15, 120)).min(1).max(6),
    [30, 60],
    'Class lengths in minutes',
  ),
  'booking.requestTtlHours': define(int(1, 168), 24, 'Hours an Ustad has to answer a request'),
  'booking.paymentHoldHours': define(
    int(1, 168),
    48,
    'Hours slots are held while the student pays',
  ),
  'booking.minLeadHours': define(int(0, 168), 12, 'Hours between a request and its first class'),
  'booking.periodWeeks': define(int(1, 12), 4, 'Weeks in one monthly billing period'),
  'booking.monthlyBaseSessionsPerWeek': define(
    int(1, 7),
    5,
    'Classes per week the Ustad monthly rate covers',
  ),
  'booking.monthlyBaseDurationMinutes': define(
    int(15, 120),
    30,
    'Class length the Ustad monthly rate covers',
  ),
  'booking.renewalNoticeSessions': define(
    int(1, 20),
    3,
    'Remaining sessions that trigger a renewal invoice',
  ),
  'finance.minPayoutMinor': define(
    int(0, 100_000_000),
    100_000,
    'Smallest withdrawal in minor units (100000 = PKR 1,000)',
  ),
  'learning.assessmentCorrectionDays': define(
    int(0, 90),
    14,
    'Days after submission an Ustad may correct an assessment (supervisors: always)',
  ),
  'reviews.minCompletedSessions': define(
    int(0, 50),
    2,
    'Completed classes before a booking can be reviewed',
  ),
  'cancellation.noticeHours': define(
    int(0, 336),
    24,
    'Notice needed to cancel a session without charge',
  ),
  'cancellation.feeBasisPoints': define(
    int(0, 10_000),
    0,
    'Share of the refund kept as a fee when the learner side cancels (2000 = 20%)',
  ),
  'classes.earlyJoinMinutes': define(int(0, 60), 10, 'Minutes before start a room opens'),
  'classes.learnerScreenShare': define(
    z.boolean(),
    false,
    'Learners may share their screen in class (the Ustad always can)',
  ),
  'classes.chatEnabled': define(z.boolean(), true, 'Text chat in the live classroom'),
  'classes.chatRetentionDays': define(int(30, 3650), 365, 'Days in-class chat is kept'),
  'classes.chatLinksFromMinors': define(
    z.boolean(),
    false,
    'Learners under the adult age may send links in class chat',
  ),
  'classes.disputeWindowHours': define(
    int(0, 720),
    72,
    'Hours after a class during which either side may dispute its outcome',
  ),
  'attendance.lateNudgeMinutes': define(
    int(1, 60),
    3,
    'Minutes after start before a missing party is told the other is waiting',
  ),
  'attendance.graceMinutes': define(int(0, 60), 10, 'Minutes before a missing party is a no-show'),
  'attendance.lateThresholdMinutes': define(int(0, 60), 5, 'Minutes after start counted as late'),
  'attendance.minEligiblePercent': define(int(1, 100), 80, 'Overlap needed for a completed class'),
  'attendance.studentNoShowPaysTeacher': define(
    z.boolean(),
    true,
    'A student no-show counts as a taught class for the Ustad',
  ),
  'notifications.reminderOffsetsMinutes': define(
    z.array(int(1, 10_080)).max(6),
    [1440, 30, 5],
    'Class reminder times before start',
  ),
  'moderation.showObserverPresence': define(
    z.boolean(),
    false,
    'Show a live indicator while a moderator observes',
  ),
  'otp.ttlMinutes': define(int(1, 60), 10, 'Phone code lifetime'),
  'otp.maxAttempts': define(int(1, 10), 5, 'Wrong codes allowed per phone code'),
  'otp.resendSeconds': define(int(10, 600), 60, 'Wait before a new phone code can be sent'),
  'security.alertWindowMinutes': define(
    int(5, 1_440),
    15,
    'Window in which repeated security events raise a staff alert',
  ),
  'security.failedLoginThreshold': define(
    int(3, 1_000),
    10,
    'Failed sign-ins for one account in the window before staff are alerted',
  ),
  'security.otpFailureThreshold': define(
    int(3, 1_000),
    10,
    'Wrong phone codes for one account in the window before staff are alerted',
  ),
  'security.accessDeniedThreshold': define(
    int(3, 1_000),
    20,
    'Access refusals for one account in the window before staff are alerted',
  ),
  // Retention (PRD §28 child safety, §40). 0 keeps data forever: the retention
  // periods are a business and legal decision still to be made.
  'retention.phoneCodesDays': define(
    int(0, 3_650),
    0,
    'Delete phone-code records after this many days (0 keeps them)',
  ),
  'retention.deliveryContentDays': define(
    int(0, 3_650),
    0,
    'Remove message text from email/SMS delivery logs after this many days (0 keeps it)',
  ),
  'retention.securityEventsDays': define(
    int(0, 3_650),
    0,
    'Delete security events after this many days (0 keeps them)',
  ),
  'retention.rejectedApplicantDocumentsDays': define(
    int(0, 3_650),
    0,
    'Delete identity and qualification files of rejected Ustad applicants after this many days (0 keeps them)',
  ),
  'legal.termsVersion': define(version, '2026-12-01', 'Current terms and conditions version'),
  'legal.privacyVersion': define(version, '2026-12-01', 'Current privacy policy version'),
  'legal.monitoringVersion': define(
    version,
    '2026-12-01',
    'Current class-monitoring disclosure version',
  ),
  'legal.guardianConsentVersion': define(version, '2026-12-01', 'Current guardian consent version'),
  'legal.teacherAgreementVersion': define(
    version,
    '2026-12-01',
    'Current teacher agreement version',
  ),
  'legal.codeOfConductVersion': define(version, '2026-12-01', 'Current code of conduct version'),
  'legal.bookingAgreementVersion': define(
    version,
    '2026-12-01',
    'Current student–Ustad booking agreement version',
  ),
} as const;

export type SettingKey = keyof typeof SETTINGS;
export type SettingValue<K extends SettingKey> = z.output<(typeof SETTINGS)[K]['schema']>;

export const SETTING_KEYS = Object.keys(SETTINGS) as SettingKey[];

export function isSettingKey(value: string): value is SettingKey {
  return Object.hasOwn(SETTINGS, value);
}

export const FEATURE_FLAGS = {
  'classroom.recording': {
    defaultValue: false,
    description: 'Consent-based class recording (PRD §10 P2)',
  },
  'payments.gateways': {
    defaultValue: false,
    description: 'Merchant payment APIs (PRD §9 phase 2)',
  },
  reviews: { defaultValue: false, description: 'Reviews and ratings (PRD §21 P1)' },
} as const;

export type FeatureFlagKey = keyof typeof FEATURE_FLAGS;

export function isFeatureFlagKey(value: string): value is FeatureFlagKey {
  return Object.hasOwn(FEATURE_FLAGS, value);
}
