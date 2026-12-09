import { type CsvCell, minorToDecimal, toCsv } from '../../../common/csv/csv.js';
import type {
  AcquisitionReport,
  BookingsReport,
  RetentionReport,
  ReviewsReport,
  StudentsReport,
  SupportReport,
  UtilizationReport,
} from '../insights.contracts.js';
import type { ClassesReport, FinanceReport, TeachersReport } from '../reporting.contracts.js';

/** Basis points as a percentage with two decimals, blank when unmeasured. */
const pct = (bp: number | null): CsvCell => (bp === null ? null : (bp / 100).toFixed(2));

/** CSV forms of the admin reports (PRD §31 exports). One row per table line. */
export const reportCsv = {
  finance(r: FinanceReport): string {
    return toCsv(
      ['month', 'currency', 'cash_in', 'revenue', 'refunds', 'payouts', 'net_cash'],
      r.months.flatMap((m) =>
        m.totals.map((t) => [
          m.month,
          t.currency,
          minorToDecimal(t.cashInMinor),
          minorToDecimal(t.revenueMinor),
          minorToDecimal(t.refundsMinor),
          minorToDecimal(t.payoutsMinor),
          minorToDecimal(t.netCashMinor),
        ]),
      ),
    );
  },
  classes(r: ClassesReport): string {
    return toCsv(
      ['date', 'completed', 'student_no_shows', 'ustad_no_shows', 'both_absent', 'interrupted'],
      r.byDay.map((d) => [
        d.date,
        d.completed,
        d.studentNoShows,
        d.ustadNoShows,
        d.bothAbsent,
        d.interrupted,
      ]),
    );
  },
  teachers(r: TeachersReport): string {
    return toCsv(
      [
        'teacher_id',
        'name',
        'status',
        'rank',
        'rating',
        'reviews',
        'completed',
        'ustad_no_shows',
        'student_no_shows',
        'currency',
        'earned_net',
        'commission',
        'pending_balance',
        'available_balance',
        'quality_score',
      ],
      r.items.map((t) => [
        t.teacherId,
        t.displayName,
        t.status,
        t.rank,
        t.rating.average,
        t.rating.count,
        t.completed,
        t.ustadNoShows,
        t.studentNoShows,
        t.currency,
        minorToDecimal(t.earnedNetMinor),
        minorToDecimal(t.commissionMinor),
        minorToDecimal(t.pendingBalanceMinor),
        minorToDecimal(t.availableBalanceMinor),
        t.qualityScore,
      ]),
    );
  },
  acquisition(r: AcquisitionReport): string {
    const s = r.students;
    const t = r.teachers;
    return toCsv(
      ['section', 'metric', 'value'],
      [
        ['students', 'registered', s.registered],
        ['students', 'phone_verified', s.phoneVerified],
        ['students', 'onboarded', s.onboarded],
        ['students', 'converted', s.converted],
        ['students', 'conversion_pct', pct(s.conversionRateBp)],
        ['ustads', 'applications_submitted', t.submitted],
        ['ustads', 'approved', t.approved],
        ['ustads', 'rejected', t.rejected],
        ['ustads', 'in_review', t.inReview],
        ['ustads', 'approval_pct', pct(t.approvalRateBp)],
        ['ustads', 'median_days_to_decision', t.medianDaysToDecision],
        ...r.byWeek.flatMap((w): CsvCell[][] => [
          [`week ${w.week}`, 'registered', w.registered],
          [`week ${w.week}`, 'onboarded', w.onboarded],
          [`week ${w.week}`, 'converted', w.converted],
        ]),
      ],
    );
  },
  bookings(r: BookingsReport): string {
    const row =
      (group: string) =>
      (b: BookingsReport['byPackage'][number]): CsvCell[] => [
        group,
        b.label,
        b.requests,
        b.accepted,
        b.confirmed,
      ];
    return toCsv(
      ['group', 'label', 'requests', 'accepted', 'confirmed'],
      [
        ['total', 'all', r.requests.created, r.requests.accepted, r.bookings.confirmed],
        ...r.bySpecialization.map(row('course')),
        ...r.byPackage.map(row('package')),
      ],
    );
  },
  retention(r: RetentionReport): string {
    return toCsv(
      ['month', 'active_students', 'renewals_due', 'renewed', 'churned', 'retention_pct'],
      r.months.map((m) => [
        m.month,
        m.activeStudents,
        m.renewalsDue,
        m.renewed,
        m.churned,
        pct(m.retentionBp),
      ]),
    );
  },
  utilization(r: UtilizationReport): string {
    return toCsv(
      [
        'teacher_id',
        'name',
        'available_hours',
        'booked_hours',
        'completed_hours',
        'utilization_pct',
      ],
      r.items.map((i) => [
        i.teacherId,
        i.displayName,
        (i.availableMinutes / 60).toFixed(1),
        (i.bookedMinutes / 60).toFixed(1),
        (i.completedMinutes / 60).toFixed(1),
        pct(i.utilizationBp),
      ]),
    );
  },
  support(r: SupportReport): string {
    return toCsv(
      ['group', 'key', 'opened', 'open_or_responded', 'within_target'],
      [
        ...r.byCategory.map((c): CsvCell[] => ['category', c.category, c.opened, c.open, null]),
        ...r.byPriority.map((p): CsvCell[] => [
          'priority',
          p.priority,
          p.opened,
          p.responded,
          p.withinTarget,
        ]),
        ['complaints', 'verified', r.complaints.verified, null, null],
        ['complaints', 'not_verified', r.complaints.notVerified, null, null],
        ['complaints', 'undecided', r.complaints.undecided, null, null],
      ],
    );
  },
  reviews(r: ReviewsReport): string {
    return toCsv(
      ['month', 'reviews', 'average'],
      r.byMonth.map((m) => [m.month, m.count, m.average]),
    );
  },
  students(r: StudentsReport): string {
    return toCsv(
      [
        'student_id',
        'name',
        'country',
        'course',
        'level',
        'completed',
        'no_shows',
        'attendance_pct',
        'assessments',
        'passed',
        'needs_revision',
        'last_assessment_at',
        'certificates',
      ],
      r.items.map((s) => [
        s.studentId,
        s.fullName,
        s.country,
        s.learningObjective,
        s.currentLevel,
        s.completed,
        s.studentNoShows,
        pct(s.attendanceRateBp),
        s.assessmentsSubmitted,
        s.passed,
        s.needsRevision,
        s.lastAssessmentAt,
        s.certificates,
      ]),
    );
  },
};
