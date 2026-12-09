import { Injectable } from '@nestjs/common';
import type { Actor } from '../../../common/auth/principal.js';
import { Role } from '../../../common/auth/role.js';
import {
  ConflictError,
  ForbiddenError,
  InvalidInputError,
  InvalidStateError,
  NotFoundError,
  TooManyRequestsError,
} from '../../../common/errors/domain-error.js';
import type { ClientMeta } from '../../../common/http/client-meta.js';
import { ageInYears } from '../../../common/time/age.js';
import type {
  GuardianConsentRequestStatus,
  GuardianRelation,
  PreferredLanguage,
} from '../../../generated/prisma/client.js';
import { FieldEncryption } from '../../../infrastructure/crypto/field-encryption.js';
import { EventBus } from '../../../infrastructure/events/event-bus.js';
import { PrismaService, type Tx } from '../../../infrastructure/prisma/prisma.service.js';
import { AuditFacade } from '../../audit/index.js';
import { IdentityFacade } from '../../identity/index.js';
import { SettingsFacade } from '../../settings/index.js';
import {
  buildLinkToken,
  LINK_PURPOSE,
  linkPayload,
  maskEmail,
  maskPhone,
  parseLinkToken,
  resendBlock,
} from '../domain/guardian-consent.js';
import { StudentRepository } from '../infrastructure/student.repository.js';
import type {
  ChangeGuardianBody,
  GuardianConsentView,
  GuardianDecisionView,
  GuardianLinkView,
  GuardianRequestView,
} from '../students.contracts.js';

const DAY_MS = 86_400_000;
/** New guardians a learner may name per day, so the form cannot be used to message strangers. */
const MAX_CHANGES_PER_DAY = 4;

type RequestState = GuardianLinkView['state'];

/** What the notifications module needs to send the guardian their link. */
export interface GuardianInvitation {
  /** An active account already using the guardian's email: also told in the app. */
  readonly accountUserId: string | null;
  readonly email: string | null;
  readonly phone: string | null;
  /** The learner's language: the guardian has no account, so no preference of their own. */
  readonly locale: PreferredLanguage;
  /** The learner's time zone, for the expiry shown in the message. */
  readonly timeZone: string;
  readonly learnerName: string;
  readonly expiresAt: Date;
  /** Portal path without the language prefix. */
  readonly path: string;
}

function stateOf(request: { status: GuardianConsentRequestStatus; expiresAt: Date }, now: Date) {
  return request.status === 'PENDING' && request.expiresAt <= now
    ? ('EXPIRED' as const)
    : request.status;
}

function firstName(fullName: string): string {
  return fullName.trim().split(/\s+/)[0] ?? fullName;
}

/**
 * Guardian confirmation for minors who sign up themselves (PRD §5, §28).
 * The guardian confirms with their own account, which links them as the
 * learner's primary guardian; from then on they book and pay for the learner.
 */
@Injectable()
export class GuardianConsentUseCases {
  constructor(
    private readonly prisma: PrismaService,
    private readonly students: StudentRepository,
    private readonly identity: IdentityFacade,
    private readonly settings: SettingsFacade,
    private readonly audit: AuditFacade,
    private readonly events: EventBus,
    private readonly crypto: FieldEncryption,
  ) {}

  /** Opens a request for the named guardian and queues the link. Runs in the caller's transaction. */
  async open(
    student: { id: string; userId: string },
    guardianId: string,
    tx: Tx,
    now = new Date(),
  ): Promise<void> {
    const days = await this.settings.get('students.guardianLinkDays');
    const request = await tx.guardianConsentRequest.create({
      data: {
        studentId: student.id,
        guardianId,
        expiresAt: new Date(now.getTime() + days * DAY_MS),
        sentCount: 1,
        lastSentAt: now,
      },
      select: { id: true },
    });
    await this.events.publish(tx, 'student.guardian_consent_requested', {
      requestId: request.id,
      studentId: student.id,
      studentUserId: student.userId,
    });
  }

  /** `GET /me/guardian`: the signed-in minor's guardian and request. */
  async view(actor: Actor, now = new Date()): Promise<GuardianConsentView> {
    const profile = await this.prisma.studentProfile.findUnique({
      where: { userId: actor.userId },
      include: {
        guardians: {
          where: { isPrimary: true },
          include: { guardian: true },
        },
        consentRequests: { orderBy: { createdAt: 'desc' }, take: 1 },
      },
    });
    if (!profile || profile.guardianConsentStatus === 'NOT_REQUIRED') {
      return { status: 'NOT_REQUIRED', guardian: null, request: null };
    }
    const primary = profile.guardians[0];
    const latest = profile.consentRequests[0];
    const block = latest ? resendBlock(latest, now) : null;
    return {
      status: profile.guardianConsentStatus,
      guardian: primary
        ? {
            fullName: primary.guardian.fullName,
            relation: primary.relation,
            emailHint: maskEmail(primary.guardian.email),
            phoneHint: maskPhone(primary.guardian.phone),
            confirmed:
              primary.guardian.userId !== null && profile.guardianConsentStatus === 'GRANTED',
          }
        : null,
      request: latest
        ? {
            id: latest.id,
            state: stateOf(latest, now),
            expiresAt: latest.expiresAt.toISOString(),
            lastSentAt: latest.lastSentAt?.toISOString() ?? null,
            sentCount: latest.sentCount,
            resendAvailableAt: block?.code === 'too-soon' ? block.retryAt.toISOString() : null,
            canResend: block?.code !== 'limit',
          }
        : null,
    };
  }

  /** `POST /me/guardian/resend`: a fresh link to the same guardian (older links stop working). */
  async resend(actor: Actor): Promise<GuardianConsentView> {
    const now = new Date();
    const days = await this.settings.get('students.guardianLinkDays');
    await this.prisma.$transaction(async (tx) => {
      const profile = await this.requireOwnPendingProfile(actor, tx);
      const latest = await tx.guardianConsentRequest.findFirst({
        where: { studentId: profile.id },
        orderBy: { createdAt: 'desc' },
      });
      if (latest) {
        this.assertMaySend(latest, now);
      }
      const expiresAt = new Date(now.getTime() + days * DAY_MS);
      let requestId: string;
      if (latest?.status === 'PENDING') {
        await tx.guardianConsentRequest.update({
          where: { id: latest.id },
          data: { expiresAt, sentCount: { increment: 1 }, lastSentAt: now },
        });
        requestId = latest.id;
      } else {
        const primary = await tx.guardianStudent.findFirst({
          where: { studentId: profile.id, isPrimary: true },
          select: { guardianId: true },
        });
        if (!primary) {
          throw new InvalidStateError(
            'guardian-missing',
            'Add your guardian’s details before sending a link.',
          );
        }
        const created = await tx.guardianConsentRequest.create({
          data: {
            studentId: profile.id,
            guardianId: primary.guardianId,
            expiresAt,
            sentCount: 1,
            lastSentAt: now,
          },
          select: { id: true },
        });
        requestId = created.id;
        await tx.studentProfile.update({
          where: { id: profile.id },
          data: { guardianConsentStatus: 'PENDING' },
        });
      }
      await this.events.publish(tx, 'student.guardian_consent_requested', {
        requestId,
        studentId: profile.id,
        studentUserId: actor.userId,
      });
    });
    return this.view(actor);
  }

  /** `PUT /me/guardian`: the minor names a different guardian before anyone confirmed. */
  async changeGuardian(actor: Actor, body: ChangeGuardianBody): Promise<GuardianConsentView> {
    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      const profile = await this.requireOwnPendingProfile(actor, tx);
      const me = await this.identity.findUser(actor.userId, tx);
      if (me?.email && me.email.toLowerCase() === body.email) {
        throw new InvalidInputError(
          'guardian-email-is-yours',
          'Enter your parent’s or guardian’s email address, not your own.',
        );
      }
      const recent = await tx.guardianConsentRequest.count({
        where: { studentId: profile.id, createdAt: { gt: new Date(now.getTime() - DAY_MS) } },
      });
      if (recent >= MAX_CHANGES_PER_DAY) {
        throw new TooManyRequestsError(
          'guardian-change-limit',
          'You changed your guardian too often today. Try again tomorrow or contact support.',
        );
      }
      await tx.guardianConsentRequest.updateMany({
        where: { studentId: profile.id, status: 'PENDING' },
        data: { status: 'SUPERSEDED' },
      });
      // Only contact links are replaced; a guardian with an account never is.
      await tx.guardianStudent.deleteMany({
        where: { studentId: profile.id, guardian: { userId: null } },
      });
      const contact = await this.students.createGuardianContact(body, tx);
      await tx.guardianStudent.updateMany({
        where: { studentId: profile.id, isPrimary: true },
        data: { isPrimary: false },
      });
      await this.students.link(contact.id, profile.id, body.relation, true, tx);
      await tx.studentProfile.update({
        where: { id: profile.id },
        data: { guardianConsentStatus: 'PENDING' },
      });
      await this.open({ id: profile.id, userId: actor.userId }, contact.id, tx, now);
      await this.audit.record(
        {
          actorId: actor.userId,
          action: 'guardian.changed',
          entityType: 'student',
          entityId: profile.id,
          metadata: { relation: body.relation },
        },
        tx,
      );
    });
    return this.view(actor);
  }

  /** `GET /guardian-consents/:token`: public, behind the emailed link. */
  async linkView(token: string, now = new Date()): Promise<GuardianLinkView> {
    const request = await this.requireLinkRequest(token);
    return {
      state: stateOf(request, now),
      learnerFirstName: firstName(request.student.user.fullName),
      guardianName: request.guardian.fullName,
      relation: request.relation,
      expiresAt: request.expiresAt.toISOString(),
    };
  }

  /** `POST /guardian-consents/:token/decline`: public; the link proves who the guardian is. */
  async declineByLink(token: string, client: ClientMeta): Promise<GuardianDecisionView> {
    const request = await this.requireLinkRequest(token);
    return this.decline(request, null, { via: 'link', ...client });
  }

  /** `POST /guardian-consents/:token/confirm`: the guardian, signed in with any adult account. */
  async confirmByLink(
    actor: Actor,
    token: string,
    client: ClientMeta,
  ): Promise<GuardianDecisionView> {
    const request = await this.requireLinkRequest(token);
    return this.confirm(actor, request, client, 'link');
  }

  /** `GET /me/guardian-requests`: open requests naming the signed-in user's email. */
  async listForActor(actor: Actor, now = new Date()): Promise<GuardianRequestView[]> {
    const email = await this.verifiedEmail(actor);
    if (!email) {
      return [];
    }
    const rows = await this.prisma.guardianConsentRequest.findMany({
      where: {
        status: 'PENDING',
        expiresAt: { gt: now },
        guardian: { email, userId: null },
        student: { userId: { not: actor.userId } },
      },
      include: {
        student: { include: { user: { select: { fullName: true } } } },
        guardian: { include: { students: { select: { studentId: true, relation: true } } } },
      },
      orderBy: { createdAt: 'asc' },
      take: 20,
    });
    return rows.map((row) => ({
      id: row.id,
      learnerName: row.student.user.fullName,
      relation:
        row.guardian.students.find((link) => link.studentId === row.studentId)?.relation ??
        'GUARDIAN',
      requestedAt: row.createdAt.toISOString(),
      expiresAt: row.expiresAt.toISOString(),
    }));
  }

  async confirmById(actor: Actor, id: string, client: ClientMeta): Promise<GuardianDecisionView> {
    return this.confirm(actor, await this.requireAddressedRequest(actor, id), client, 'portal');
  }

  async declineById(actor: Actor, id: string, client: ClientMeta): Promise<GuardianDecisionView> {
    const request = await this.requireAddressedRequest(actor, id);
    return this.decline(request, actor.userId, { via: 'portal', ...client });
  }

  /** For the notifications module: null once the request is no longer open. */
  async invitation(requestId: string, now = new Date()): Promise<GuardianInvitation | null> {
    const request = await this.prisma.guardianConsentRequest.findUnique({
      where: { id: requestId },
      include: {
        guardian: true,
        student: {
          include: {
            user: { select: { fullName: true, preferredLanguage: true, timezone: true } },
          },
        },
      },
    });
    if (!request || stateOf(request, now) !== 'PENDING') {
      return null;
    }
    const account = request.guardian.email
      ? await this.prisma.user.findUnique({
          where: { email: request.guardian.email },
          select: { id: true, status: true },
        })
      : null;
    return {
      accountUserId:
        account && account.status === 'ACTIVE' && account.id !== request.student.userId
          ? account.id
          : null,
      email: request.guardian.email,
      phone: request.guardian.phone,
      locale: request.student.user.preferredLanguage,
      timeZone: request.student.user.timezone,
      learnerName: request.student.user.fullName,
      expiresAt: request.expiresAt,
      path: `/guardian-consent/${this.linkToken(request)}`,
    };
  }

  linkToken(request: { id: string; expiresAt: Date }): string {
    return buildLinkToken(
      request.id,
      this.crypto.blindIndex(LINK_PURPOSE, linkPayload(request.id, request.expiresAt)),
    );
  }

  // ── internals ────────────────────────────────────────────────────────────

  private assertMaySend(
    request: { sentCount: number; lastSentAt: Date | null; status: GuardianConsentRequestStatus },
    now: Date,
  ): void {
    const block = resendBlock(
      request.status === 'PENDING' ? request : { ...request, sentCount: 0 },
      now,
    );
    if (block?.code === 'too-soon') {
      throw new TooManyRequestsError(
        'guardian-resend-too-soon',
        'A link was sent a moment ago. Please wait before sending another.',
        { retryAt: block.retryAt.toISOString() },
      );
    }
    if (block?.code === 'limit') {
      throw new InvalidStateError(
        'guardian-resend-limit',
        'Too many links were sent for this request. Contact support for help.',
      );
    }
  }

  private async requireOwnPendingProfile(actor: Actor, tx: Tx) {
    const profile = await tx.studentProfile.findUnique({
      where: { userId: actor.userId },
      select: { id: true, guardianConsentStatus: true },
    });
    if (!profile || profile.guardianConsentStatus === 'NOT_REQUIRED') {
      throw new InvalidStateError(
        'guardian-not-required',
        'Your account does not need a guardian’s confirmation.',
      );
    }
    if (profile.guardianConsentStatus === 'GRANTED') {
      throw new InvalidStateError(
        'guardian-already-confirmed',
        'Your guardian has already confirmed your account.',
      );
    }
    return profile;
  }

  private async verifiedEmail(actor: Actor): Promise<string | null> {
    const user = await this.identity.findUser(actor.userId);
    return user?.email?.toLowerCase() ?? null;
  }

  private async requireLinkRequest(token: string) {
    const parsed = parseLinkToken(token);
    const invalid = () =>
      new NotFoundError('guardian-link-invalid', 'This confirmation link is not valid.');
    if (!parsed) {
      throw invalid();
    }
    const request = await this.loadRequest({ id: parsed.requestId });
    if (!request) {
      throw invalid();
    }
    const expected = this.crypto.blindIndex(
      LINK_PURPOSE,
      linkPayload(request.id, request.expiresAt),
    );
    if (!this.crypto.matches(expected, parsed.signature)) {
      throw invalid();
    }
    return request;
  }

  private async requireAddressedRequest(actor: Actor, id: string) {
    const email = await this.verifiedEmail(actor);
    const request = email
      ? await this.loadRequest({ id, guardian: { email, userId: null } })
      : null;
    if (!request) {
      throw new NotFoundError('guardian-request-not-found', 'The request does not exist.');
    }
    return request;
  }

  private async loadRequest(where: { id: string; guardian?: { email: string; userId: null } }) {
    const request = await this.prisma.guardianConsentRequest.findFirst({
      where,
      include: {
        guardian: true,
        student: { include: { user: { select: { id: true, fullName: true } } } },
      },
    });
    if (!request) {
      return null;
    }
    const link = await this.prisma.guardianStudent.findUnique({
      where: {
        guardianId_studentId: { guardianId: request.guardianId, studentId: request.studentId },
      },
      select: { relation: true },
    });
    return { ...request, relation: (link?.relation ?? 'GUARDIAN') as GuardianRelation };
  }

  private assertOpen(
    request: { status: GuardianConsentRequestStatus; expiresAt: Date },
    now: Date,
  ): void {
    const state: RequestState = stateOf(request, now);
    if (state === 'EXPIRED') {
      throw new InvalidStateError(
        'guardian-link-expired',
        'This link has expired. Ask the learner to send a new one.',
      );
    }
    if (state !== 'PENDING') {
      throw new InvalidStateError(
        'guardian-request-closed',
        'This request has already been answered.',
        { state },
      );
    }
  }

  private async confirm(
    actor: Actor,
    request: NonNullable<Awaited<ReturnType<GuardianConsentUseCases['loadRequest']>>>,
    client: ClientMeta,
    via: 'link' | 'portal',
  ): Promise<GuardianDecisionView> {
    // A staff account holding PARENT would mix staff powers with a family's
    // data; the guardian signs in with a personal account instead.
    if (actor.isStaff) {
      throw new ForbiddenError(
        'staff-cannot-be-guardian',
        'Staff accounts cannot act as a parent or guardian. Sign in with a personal account to confirm.',
      );
    }
    const now = new Date();
    this.assertOpen(request, now);
    const [adultAge, guardianVersion, monitoringVersion] = await Promise.all([
      this.settings.get('students.adultAge'),
      this.settings.get('legal.guardianConsentVersion'),
      this.settings.get('legal.monitoringVersion'),
    ]);
    await this.prisma.$transaction(async (tx) => {
      const user = await this.identity.findUser(actor.userId, tx);
      if (!user) {
        throw new NotFoundError('user-not-found', 'The user no longer exists.');
      }
      if (user.id === request.student.userId) {
        throw new ForbiddenError(
          'guardian-cannot-be-learner',
          'A parent or guardian must confirm this account, not the learner.',
        );
      }
      if (user.onboardedAt === null) {
        throw new InvalidStateError(
          'onboarding-required',
          'Finish setting up your account, then confirm.',
        );
      }
      if (!user.dateOfBirth || ageInYears(user.dateOfBirth, now) < adultAge) {
        throw new InvalidInputError(
          'adult-required',
          `Parents and guardians must be at least ${adultAge}.`,
        );
      }
      const claimed = await tx.guardianConsentRequest.updateMany({
        where: { id: request.id, status: 'PENDING', expiresAt: { gt: now } },
        data: { status: 'CONFIRMED', decidedAt: now, decidedById: actor.userId },
      });
      if (claimed.count === 0) {
        throw new ConflictError(
          'guardian-request-closed',
          'This request has already been answered.',
        );
      }
      const guardian = await this.students.ensureGuardianForUser(user, tx);
      if (guardian.id !== request.guardianId) {
        await tx.guardianStudent.deleteMany({
          where: { guardianId: request.guardianId, studentId: request.studentId },
        });
        await tx.guardianStudent.updateMany({
          where: {
            studentId: request.studentId,
            isPrimary: true,
            guardianId: { not: guardian.id },
          },
          data: { isPrimary: false },
        });
        await tx.guardianStudent.upsert({
          where: {
            guardianId_studentId: { guardianId: guardian.id, studentId: request.studentId },
          },
          create: {
            guardianId: guardian.id,
            studentId: request.studentId,
            relation: request.relation,
            isPrimary: true,
          },
          update: { isPrimary: true },
        });
      }
      await tx.studentProfile.update({
        where: { id: request.studentId },
        data: { guardianConsentStatus: 'GRANTED' },
      });
      await this.identity.grantRole(user.id, Role.Parent, null, tx);
      const base = { subjectUserId: request.student.userId, grantedById: user.id, ...client };
      await this.identity.recordConsents(
        [
          { ...base, type: 'GUARDIAN', version: guardianVersion },
          { ...base, type: 'CLASS_MONITORING', version: monitoringVersion },
        ],
        tx,
      );
      await this.audit.record(
        {
          actorId: user.id,
          action: 'guardian_consent.confirmed',
          entityType: 'student',
          entityId: request.studentId,
          metadata: { requestId: request.id, via },
        },
        tx,
      );
      await this.events.publish(tx, 'student.guardian_consent_decided', {
        requestId: request.id,
        studentId: request.studentId,
        studentUserId: request.student.userId,
        guardianUserId: user.id,
        granted: true,
      });
    });
    return { state: 'CONFIRMED', studentId: request.studentId };
  }

  private async decline(
    request: NonNullable<Awaited<ReturnType<GuardianConsentUseCases['loadRequest']>>>,
    actorId: string | null,
    metadata: { via: 'link' | 'portal'; ipAddress: string | null; userAgent: string | null },
  ): Promise<GuardianDecisionView> {
    const now = new Date();
    this.assertOpen(request, now);
    await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.guardianConsentRequest.updateMany({
        where: { id: request.id, status: 'PENDING', expiresAt: { gt: now } },
        data: { status: 'DECLINED', decidedAt: now, decidedById: actorId },
      });
      if (claimed.count === 0) {
        throw new ConflictError(
          'guardian-request-closed',
          'This request has already been answered.',
        );
      }
      await tx.studentProfile.updateMany({
        where: { id: request.studentId, guardianConsentStatus: 'PENDING' },
        data: { guardianConsentStatus: 'DECLINED' },
      });
      await this.audit.record(
        {
          actorId,
          action: 'guardian_consent.declined',
          entityType: 'student',
          entityId: request.studentId,
          metadata: { requestId: request.id, via: metadata.via, ipAddress: metadata.ipAddress },
        },
        tx,
      );
      await this.events.publish(tx, 'student.guardian_consent_decided', {
        requestId: request.id,
        studentId: request.studentId,
        studentUserId: request.student.userId,
        guardianUserId: actorId,
        granted: false,
      });
    });
    return { state: 'DECLINED', studentId: request.studentId };
  }
}
