import { Injectable } from '@nestjs/common';
import type { Actor } from '../../../common/auth/principal.js';
import { Role } from '../../../common/auth/role.js';
import {
  ConflictError,
  InvalidInputError,
  InvalidStateError,
  NotFoundError,
} from '../../../common/errors/domain-error.js';
import type { ClientMeta } from '../../../common/http/client-meta.js';
import { ageInYears } from '../../../common/time/age.js';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service.js';
import { AuditFacade } from '../../audit/index.js';
import { IdentityFacade, type MeResponse, type NewConsent } from '../../identity/index.js';
import { SettingsFacade } from '../../settings/index.js';
import { StudentsFacade } from '../../students/index.js';
import type { OnboardingBody } from '../onboarding.contracts.js';

/**
 * Completes registration after Keycloak sign-up (PRD §5): profile, consents
 * and the student or parent role. Ustad applicants get no role here; they
 * continue to the teacher application.
 */
@Injectable()
export class OnboardUseCase {
  constructor(
    private readonly prisma: PrismaService,
    private readonly identity: IdentityFacade,
    private readonly students: StudentsFacade,
    private readonly settings: SettingsFacade,
    private readonly audit: AuditFacade,
  ) {}

  async execute(actor: Actor, body: OnboardingBody, client: ClientMeta): Promise<MeResponse> {
    const [adultAge, minimumAge] = await Promise.all([
      this.settings.get('students.adultAge'),
      this.settings.get('students.minSelfRegistrationAge'),
    ]);
    const age = ageInYears(body.dateOfBirth, new Date());
    const isAdult = age >= adultAge;
    if (body.accountType !== 'STUDENT' && !isAdult) {
      throw new InvalidInputError(
        'adult-required',
        `Parents and Ustads must be at least ${adultAge}.`,
      );
    }
    if (body.accountType === 'STUDENT' && age < minimumAge) {
      throw new InvalidInputError(
        'below-minimum-age',
        `Learners under ${minimumAge} are added by a parent from the parent's account.`,
        { minimumAge },
      );
    }
    if (body.accountType === 'STUDENT' && !isAdult && !body.guardian) {
      throw new InvalidInputError(
        'guardian-required',
        `Learners under ${adultAge} must give guardian details.`,
        {
          adultAge,
        },
      );
    }
    const [termsVersion, privacyVersion, monitoringVersion] = await Promise.all([
      this.settings.get('legal.termsVersion'),
      this.settings.get('legal.privacyVersion'),
      this.settings.get('legal.monitoringVersion'),
    ]);

    await this.prisma.$transaction(async (tx) => {
      const user = await this.identity.findUser(actor.userId, tx);
      if (!user) {
        throw new NotFoundError('user-not-found', 'The user no longer exists.');
      }
      if (user.onboardedAt !== null || actor.isStaff) {
        throw new ConflictError('already-onboarded', 'This account has already completed sign-up.');
      }
      // Sign-up order is email, then phone, then profile (PRD §5, AC-01).
      if (user.phoneVerifiedAt === null) {
        throw new InvalidStateError(
          'phone-not-verified',
          'Verify your mobile number before completing sign-up.',
        );
      }
      if (body.guardian && user.email && body.guardian.email === user.email.toLowerCase()) {
        throw new InvalidInputError(
          'guardian-email-is-yours',
          'Enter your parent’s or guardian’s email address, not your own.',
        );
      }
      await this.identity.updateProfile(
        actor.userId,
        {
          accountType: body.accountType,
          onboardedAt: new Date(),
          dateOfBirth: body.dateOfBirth,
          country: body.country,
          city: body.city ?? null,
          gender: body.gender ?? null,
          preferredLanguage: body.preferredLanguage,
          timezone: body.timezone,
        },
        tx,
      );
      const consent = (type: NewConsent['type'], version: string): NewConsent => ({
        subjectUserId: actor.userId,
        grantedById: actor.userId,
        type,
        version,
        ...client,
      });
      await this.identity.recordConsents(
        [
          consent('TERMS', termsVersion),
          consent('PRIVACY', privacyVersion),
          consent('CLASS_MONITORING', monitoringVersion),
        ],
        tx,
      );

      if (body.accountType === 'STUDENT' && body.learner) {
        await this.students.createLearner(
          actor.userId,
          body.learner,
          isAdult ? undefined : body.guardian,
          tx,
        );
        await this.identity.grantRole(actor.userId, Role.Student, null, tx);
      } else if (body.accountType === 'PARENT') {
        await this.students.ensureParent(user, tx);
        await this.identity.grantRole(actor.userId, Role.Parent, null, tx);
      }

      await this.audit.record(
        {
          actorId: actor.userId,
          action: 'account.onboarded',
          entityType: 'user',
          entityId: actor.userId,
          metadata: { accountType: body.accountType },
        },
        tx,
      );
    });

    return this.identity.getMe(actor.userId);
  }
}
