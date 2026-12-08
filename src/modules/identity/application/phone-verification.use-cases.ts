import { Inject, Injectable, Logger } from '@nestjs/common';
import type { Actor } from '../../../common/auth/principal.js';
import {
  GoneError,
  InvalidInputError,
  TooManyRequestsError,
} from '../../../common/errors/domain-error.js';
import { FieldEncryption } from '../../../infrastructure/crypto/field-encryption.js';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service.js';
import {
  SecurityEvents,
  SecurityEventType,
} from '../../../infrastructure/security/security-events.js';
import { AuditFacade } from '../../audit/index.js';
import { SettingsFacade } from '../../settings/index.js';
import { generateOtp, otpMessage } from '../domain/otp.js';
import { UserRepository } from '../infrastructure/user.repository.js';
import { SMS_SENDER, type SmsSender } from './sms-sender.js';

const DAILY_LIMIT = 10;
const DAY_MS = 24 * 60 * 60_000;

export interface PhoneVerificationStarted {
  readonly expiresAt: Date;
  readonly resendAfter: Date;
}

/** Sends a one-time code to a phone number (PRD §5: phone OTP). */
@Injectable()
export class StartPhoneVerificationUseCase {
  private readonly logger = new Logger(StartPhoneVerificationUseCase.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly users: UserRepository,
    private readonly settings: SettingsFacade,
    private readonly crypto: FieldEncryption,
    private readonly security: SecurityEvents,
    @Inject(SMS_SENDER) private readonly sms: SmsSender,
  ) {}

  async execute(actor: Actor, phone: string): Promise<PhoneVerificationStarted> {
    const [ttlMinutes, resendSeconds] = await Promise.all([
      this.settings.get('otp.ttlMinutes'),
      this.settings.get('otp.resendSeconds'),
    ]);
    const now = new Date();
    const recent = await this.prisma.phoneVerification.findMany({
      where: { userId: actor.userId, createdAt: { gt: new Date(now.getTime() - DAY_MS) } },
      orderBy: { createdAt: 'desc' },
      select: { createdAt: true },
    });
    const last = recent[0];
    if (last) {
      const resendAt = new Date(last.createdAt.getTime() + resendSeconds * 1000);
      if (resendAt > now) {
        throw new TooManyRequestsError(
          'otp-resend-too-soon',
          'Wait before asking for a new code.',
          {
            retryAfterSeconds: Math.ceil((resendAt.getTime() - now.getTime()) / 1000),
          },
        );
      }
    }
    if (recent.length >= DAILY_LIMIT) {
      await this.security.record({
        type: SecurityEventType.OtpDailyLimit,
        userId: actor.userId,
        metadata: { codesToday: recent.length },
      });
      throw new TooManyRequestsError(
        'otp-daily-limit',
        'Too many codes today. Try again tomorrow.',
      );
    }

    const code = generateOtp();
    const expiresAt = new Date(now.getTime() + ttlMinutes * 60_000);
    const verification = await this.prisma.phoneVerification.create({
      data: {
        userId: actor.userId,
        phone,
        codeHash: this.hash(actor.userId, phone, code),
        expiresAt,
      },
    });

    const user = await this.users.findById(actor.userId);
    try {
      await this.sms.send(phone, otpMessage(code, ttlMinutes, user?.preferredLanguage ?? 'en'));
    } catch (error) {
      // No code reached the user, so do not make them wait for the cooldown.
      await this.prisma.phoneVerification.delete({ where: { id: verification.id } });
      this.logger.error({ err: error, userId: actor.userId }, 'Could not send phone code');
      throw error;
    }
    return { expiresAt, resendAfter: new Date(now.getTime() + resendSeconds * 1000) };
  }

  hash(userId: string, phone: string, code: string): string {
    return this.crypto.blindIndex('phone-otp', `${userId}:${phone}:${code}`);
  }
}

@Injectable()
export class ConfirmPhoneVerificationUseCase {
  constructor(
    private readonly prisma: PrismaService,
    private readonly users: UserRepository,
    private readonly settings: SettingsFacade,
    private readonly crypto: FieldEncryption,
    private readonly audit: AuditFacade,
    private readonly security: SecurityEvents,
  ) {}

  async execute(actor: Actor, code: string): Promise<void> {
    const maxAttempts = await this.settings.get('otp.maxAttempts');
    const verification = await this.prisma.phoneVerification.findFirst({
      where: { userId: actor.userId, verifiedAt: null },
      orderBy: { createdAt: 'desc' },
    });
    if (!verification) {
      throw new InvalidInputError('otp-not-requested', 'Ask for a code first.');
    }
    if (verification.expiresAt <= new Date()) {
      throw new GoneError('otp-expired', 'This code has expired. Ask for a new one.');
    }
    // Count the attempt before checking, atomically, so parallel guesses cannot exceed the limit.
    const counted = await this.prisma.phoneVerification.updateMany({
      where: { id: verification.id, attempts: { lt: maxAttempts } },
      data: { attempts: { increment: 1 } },
    });
    if (counted.count === 0) {
      await this.security.record({
        type: SecurityEventType.OtpLocked,
        userId: actor.userId,
        metadata: { verificationId: verification.id },
      });
      throw new TooManyRequestsError(
        'otp-too-many-attempts',
        'Too many wrong codes. Ask for a new one.',
      );
    }
    const expected = this.crypto.blindIndex(
      'phone-otp',
      `${actor.userId}:${verification.phone}:${code}`,
    );
    if (!this.crypto.matches(verification.codeHash, expected)) {
      const attemptsLeft = Math.max(0, maxAttempts - verification.attempts - 1);
      await this.security.record({
        type: SecurityEventType.OtpFailed,
        userId: actor.userId,
        metadata: { verificationId: verification.id, attemptsLeft },
      });
      throw new InvalidInputError('otp-invalid', 'The code is not correct.', { attemptsLeft });
    }

    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      await tx.phoneVerification.update({
        where: { id: verification.id },
        data: { verifiedAt: now },
      });
      await this.users.setVerifiedPhone(actor.userId, verification.phone, now, tx);
      await this.audit.record(
        {
          actorId: actor.userId,
          action: 'user.phone_verified',
          entityType: 'user',
          entityId: actor.userId,
        },
        tx,
      );
    });
  }
}
