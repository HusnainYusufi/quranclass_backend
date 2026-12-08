import { Body, Controller, Get, HttpCode, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { z } from 'zod';
import { CurrentActor } from '../../../common/auth/decorators.js';
import type { Actor } from '../../../common/auth/principal.js';
import { ApiZodResponse } from '../../../common/http/api-zod-response.js';
import {
  ConfirmPhoneVerificationUseCase,
  type PhoneVerificationStarted,
  StartPhoneVerificationUseCase,
} from '../application/phone-verification.use-cases.js';
import { ProfileUseCases } from '../application/profile.use-cases.js';
import { IdentityFacade } from '../identity.facade.js';
import {
  type MeResponse,
  meSchema,
  phoneSchema,
  type UpdateProfileBody,
  updateProfileSchema,
} from '../identity.contracts.js';

const startSchema = z.strictObject({ phone: phoneSchema });
const confirmSchema = z.strictObject({
  code: z.string().regex(/^\d{6}$/, 'Enter the 6-digit code.'),
});
const startedSchema = z.object({ expiresAt: z.iso.datetime(), resendAfter: z.iso.datetime() });

@ApiTags('me')
@ApiBearerAuth()
@Controller('me')
export class MeController {
  constructor(
    private readonly identity: IdentityFacade,
    private readonly startPhone: StartPhoneVerificationUseCase,
    private readonly confirmPhone: ConfirmPhoneVerificationUseCase,
    private readonly profile: ProfileUseCases,
  ) {}

  @Get()
  @ApiZodResponse(200, meSchema)
  get(@CurrentActor() actor: Actor): Promise<MeResponse> {
    return this.identity.getMe(actor.userId);
  }

  /** Name, place, language, time zone and photo. Email and password live in Keycloak. */
  @Patch()
  @ApiZodResponse(200, meSchema)
  update(
    @CurrentActor() actor: Actor,
    @Body({ schema: updateProfileSchema }) body: UpdateProfileBody,
  ): Promise<MeResponse> {
    return this.profile.update(actor, body);
  }

  /** Sends a 6-digit code by SMS. */
  @Post('phone/verification')
  @HttpCode(202)
  @Throttle({ default: { ttl: 60_000, limit: 5 } })
  @ApiZodResponse(202, startedSchema)
  async startPhoneVerification(
    @CurrentActor() actor: Actor,
    @Body({ schema: startSchema }) body: z.infer<typeof startSchema>,
  ): Promise<{ expiresAt: string; resendAfter: string }> {
    const started: PhoneVerificationStarted = await this.startPhone.execute(actor, body.phone);
    return {
      expiresAt: started.expiresAt.toISOString(),
      resendAfter: started.resendAfter.toISOString(),
    };
  }

  @Post('phone/verification/confirm')
  @HttpCode(200)
  @Throttle({ default: { ttl: 60_000, limit: 10 } })
  @ApiZodResponse(200, meSchema)
  async confirmPhoneVerification(
    @CurrentActor() actor: Actor,
    @Body({ schema: confirmSchema }) body: z.infer<typeof confirmSchema>,
  ): Promise<MeResponse> {
    await this.confirmPhone.execute(actor, body.code);
    return this.identity.getMe(actor.userId);
  }
}
