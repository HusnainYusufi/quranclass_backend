import type {
  Interview,
  InterviewAssessment,
  RateProposal,
  TeacherApplication,
  TeacherProfile,
} from '../../../generated/prisma/client.js';
import { InterviewStatus } from '../../../generated/prisma/enums.js';
import { isoDate, type UserContact } from '../../identity/index.js';
import type { FullApplication } from '../infrastructure/application.repository.js';
import type { PublicTeacher } from '../infrastructure/teacher.repository.js';
import {
  type AdminApplicationView,
  type AdminInterviewView,
  type AdminRateProposalView,
  type AdminTeacherView,
  type ApplicationSummary,
  type ApplicationView,
  CREDENTIAL_TYPES,
  type InterviewView,
  type OwnTeacherProfile,
  type RateProposalView,
  referencesSchema,
  type TeacherCard,
  type TeacherPublicProfile,
} from '../teachers.contracts.js';

const iso = (date: Date | null): string | null => date?.toISOString() ?? null;
const CREDENTIALS: ReadonlySet<string> = new Set(CREDENTIAL_TYPES);

export function toApplicationView(app: FullApplication): ApplicationView {
  const payout = app.teacher.payoutAccounts[0];
  const upcoming = app.interviews.find(
    (interview) => interview.status === InterviewStatus.SCHEDULED,
  );
  const references = referencesSchema.safeParse(app.references);
  return {
    id: app.id,
    teacherId: app.teacherId,
    status: app.status,
    displayName: app.displayName,
    gender: app.gender,
    dateOfBirth: isoDate(app.dateOfBirth),
    phone: app.phone,
    city: app.city,
    country: app.country,
    cnicLast4: app.cnicLast4,
    institute: app.institute,
    yearsExperience: app.yearsExperience,
    experienceSummary: app.experienceSummary,
    specializations: app.specializations,
    languages: app.languages,
    ageGroups: app.ageGroups,
    timezone: app.timezone,
    availabilityNote: app.availabilityNote,
    expectedHourlyFeeMinor: app.expectedHourlyFeeMinor,
    expectedMonthlyFeeMinor: app.expectedMonthlyFeeMinor,
    currency: app.currency,
    headline: app.headline,
    bio: app.bio,
    references: references.success ? references.data : [],
    documents: app.teacher.documents.map((document) => ({
      id: document.id,
      type: document.type,
      status: document.status,
      reviewNote: document.reviewNote,
      file: {
        id: document.file.id,
        status: document.file.status,
        contentType: document.file.contentType,
        originalName: document.file.originalName,
        sizeBytes: document.file.sizeBytes,
      },
      createdAt: document.createdAt.toISOString(),
    })),
    qualifications: app.teacher.qualifications.map((qualification) => ({
      id: qualification.id,
      type: qualification.type,
      title: qualification.title,
      institution: qualification.institution,
      year: qualification.year,
      documentId: qualification.documentId,
      verified: qualification.verifiedAt !== null,
    })),
    payoutAccount: payout
      ? {
          method: payout.method,
          accountTitle: payout.accountTitle,
          accountLast4: payout.accountLast4,
          bankName: payout.bankName,
        }
      : null,
    interview: upcoming
      ? {
          id: upcoming.id,
          scheduledAt: upcoming.scheduledAt.toISOString(),
          durationMinutes: upcoming.durationMinutes,
          mode: upcoming.mode,
          meetingUrl: upcoming.meetingUrl,
          location: upcoming.location,
          status: upcoming.status,
        }
      : null,
    documentsRequestNote: app.documentsRequestNote,
    decisionReason: app.decisionReason,
    submittedAt: iso(app.submittedAt),
    createdAt: app.createdAt.toISOString(),
    updatedAt: app.updatedAt.toISOString(),
  };
}

export function toInterviewView(
  interview: Interview & { assessment: InterviewAssessment | null },
): InterviewView {
  const assessment = interview.assessment;
  return {
    id: interview.id,
    applicationId: interview.applicationId,
    interviewerId: interview.interviewerId,
    scheduledAt: interview.scheduledAt.toISOString(),
    durationMinutes: interview.durationMinutes,
    mode: interview.mode,
    meetingUrl: interview.meetingUrl,
    location: interview.location,
    status: interview.status,
    cancelReason: interview.cancelReason,
    assessment: assessment
      ? {
          recitation: assessment.recitation,
          tajweed: assessment.tajweed,
          teaching: assessment.teaching,
          communication: assessment.communication,
          experience: assessment.experience,
          professionalism: assessment.professionalism,
          technical: assessment.technical,
          score: assessment.scoreHundredths / 100,
          rank: assessment.rank,
          safeguardingPassed: assessment.safeguardingPassed,
          criticalFailure: assessment.criticalFailure,
          criticalFailureNote: assessment.criticalFailureNote,
          recommendation: assessment.recommendation,
          notes: assessment.notes,
          assessedById: assessment.assessedById,
          createdAt: assessment.createdAt.toISOString(),
        }
      : null,
  };
}

export function toAdminApplicationView(
  app: FullApplication,
  contact: UserContact | undefined,
  duplicateCnic: boolean,
): AdminApplicationView {
  return {
    ...toApplicationView(app),
    userId: app.userId,
    reviewerId: app.reviewerId,
    reviewStartedAt: iso(app.reviewStartedAt),
    decidedAt: iso(app.decidedAt),
    contact: {
      fullName: contact?.fullName ?? app.displayName,
      email: contact?.email ?? null,
      phone: contact?.phone ?? null,
    },
    duplicateCnic,
    verificationChecks: app.verificationChecks.map((check) => ({
      type: check.type,
      result: check.result,
      notes: check.notes,
      checkedById: check.checkedById,
      checkedAt: iso(check.checkedAt),
    })),
    interviews: app.interviews.map(toInterviewView),
  };
}

export function toApplicationSummary(app: {
  id: string;
  teacherId: string;
  status: ApplicationSummary['status'];
  displayName: string;
  gender: ApplicationSummary['gender'];
  specializations: ApplicationSummary['specializations'];
  submittedAt: Date | null;
  reviewerId: string | null;
  createdAt: Date;
}): ApplicationSummary {
  return {
    id: app.id,
    teacherId: app.teacherId,
    status: app.status,
    displayName: app.displayName,
    gender: app.gender,
    specializations: app.specializations,
    submittedAt: iso(app.submittedAt),
    reviewerId: app.reviewerId,
    createdAt: app.createdAt.toISOString(),
  };
}

export function toAdminTeacher(teacher: TeacherProfile): AdminTeacherView {
  return {
    id: teacher.id,
    userId: teacher.userId,
    status: teacher.status,
    displayName: teacher.displayName,
    gender: teacher.gender,
    rank: teacher.rank,
    hourlyRateMinor: teacher.hourlyRateMinor,
    monthlyRateMinor: teacher.monthlyRateMinor,
    currency: teacher.currency,
    offersTrial: teacher.offersTrial,
    acceptingBookings: teacher.acceptingBookings,
    statusReason: teacher.statusReason,
    approvedAt: iso(teacher.approvedAt),
    publishedAt: iso(teacher.publishedAt),
    createdAt: teacher.createdAt.toISOString(),
  };
}

export function toOwnProfile(teacher: TeacherProfile, agreementVersion: string): OwnTeacherProfile {
  const { userId: _userId, ...view } = toAdminTeacher(teacher);
  return {
    ...view,
    agreementAcceptedAt: iso(teacher.agreementAcceptedAt),
    agreementVersion,
    headline: teacher.headline,
    bio: teacher.bio,
  };
}

export interface CardContext {
  readonly apiPublicUrl: string;
  readonly trialEnabled: boolean;
  /** With reviews switched off, ratings are not shown (PRD §15 feature flag). */
  readonly reviewsEnabled: boolean;
}

export function toCard(teacher: TeacherProfile, context: CardContext): TeacherCard {
  const rank =
    teacher.rank === 'ADVANCED' || teacher.rank === 'EXPERT' ? teacher.rank : 'CERTIFIED';
  return {
    id: teacher.id,
    displayName: teacher.displayName,
    gender: teacher.gender,
    photoUrl: teacher.photoFileId
      ? `${context.apiPublicUrl}/api/v1/teachers/${teacher.id}/photo`
      : null,
    headline: teacher.headline,
    yearsExperience: teacher.yearsExperience,
    languages: teacher.languages,
    specializations: teacher.specializations,
    credentials: teacher.credentials.filter((type): type is (typeof CREDENTIAL_TYPES)[number] =>
      CREDENTIALS.has(type),
    ),
    rank,
    rating: {
      average:
        context.reviewsEnabled && teacher.ratingCount > 0
          ? Math.round((teacher.ratingSum * 10) / teacher.ratingCount) / 10
          : null,
      count: context.reviewsEnabled ? teacher.ratingCount : 0,
    },
    completedClasses: teacher.completedClasses,
    activeStudents: teacher.activeStudents,
    rates: {
      currency: teacher.currency,
      hourlyMinor: teacher.hourlyRateMinor,
      monthlyMinor: teacher.monthlyRateMinor,
    },
    offersTrial: context.trialEnabled && teacher.offersTrial,
    acceptingBookings: teacher.acceptingBookings,
    timezone: teacher.timezone,
  };
}

export function toPublicProfile(
  teacher: PublicTeacher,
  context: CardContext,
): TeacherPublicProfile {
  return {
    ...toCard(teacher, context),
    bio: teacher.bio,
    ageGroups: teacher.ageGroups,
    qualifications: teacher.qualifications,
    introVideoUrl: teacher.introVideoFileId
      ? `${context.apiPublicUrl}/api/v1/teachers/${teacher.id}/intro-video`
      : null,
  };
}

export function toAdminInterviewView(
  interview: Interview & {
    assessment: InterviewAssessment | null;
    application: Pick<TeacherApplication, 'teacherId' | 'displayName' | 'status'>;
  },
  interviewerName: string | null = null,
): AdminInterviewView {
  return {
    ...toInterviewView(interview),
    teacherId: interview.application.teacherId,
    applicantName: interview.application.displayName,
    applicationStatus: interview.application.status,
    interviewerName,
  };
}

export function toRateProposalView(proposal: RateProposal): RateProposalView {
  return {
    id: proposal.id,
    teacherId: proposal.teacherId,
    hourlyRateMinor: proposal.hourlyRateMinor,
    monthlyRateMinor: proposal.monthlyRateMinor,
    currency: proposal.currency,
    note: proposal.note,
    status: proposal.status,
    decisionNote: proposal.decisionNote,
    decidedAt: iso(proposal.decidedAt),
    createdAt: proposal.createdAt.toISOString(),
  };
}

export function toAdminRateProposalView(
  proposal: RateProposal & {
    teacher: Pick<
      TeacherProfile,
      'displayName' | 'status' | 'hourlyRateMinor' | 'monthlyRateMinor' | 'currency'
    >;
  },
): AdminRateProposalView {
  return {
    ...toRateProposalView(proposal),
    decidedById: proposal.decidedById,
    teacher: {
      displayName: proposal.teacher.displayName,
      status: proposal.teacher.status,
      hourlyRateMinor: proposal.teacher.hourlyRateMinor,
      monthlyRateMinor: proposal.teacher.monthlyRateMinor,
      currency: proposal.teacher.currency,
    },
  };
}
