import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { type Actor, CurrentActor } from '../../../common/auth/index.js';
import { ApiZodResponse } from '../../../common/http/api-zod-response.js';
import { type ClientMeta, CurrentClient } from '../../../common/http/client-meta.js';
import { type MeResponse, meSchema } from '../../identity/index.js';
import { OnboardUseCase } from '../application/onboard.use-case.js';
import { type OnboardingBody, onboardingSchema } from '../onboarding.contracts.js';

@ApiTags('me')
@ApiBearerAuth()
@Controller('me')
export class OnboardingController {
  constructor(private readonly onboard: OnboardUseCase) {}

  @Post('onboarding')
  @HttpCode(200)
  @ApiZodResponse(200, meSchema)
  complete(
    @CurrentActor() actor: Actor,
    @CurrentClient() client: ClientMeta,
    @Body({ schema: onboardingSchema }) body: OnboardingBody,
  ): Promise<MeResponse> {
    return this.onboard.execute(actor, body, client);
  }
}
