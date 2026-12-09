import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ACTOR_RESOLVER } from '../../common/auth/principal.js';
import type { Env } from '../../config/env.js';
import { AuditModule } from '../audit/index.js';
import { SettingsModule } from '../settings/index.js';
import { StorageModule } from '../storage/index.js';
import { AdminRolesController } from './api/admin-roles.controller.js';
import { AdminStaffDirectoryController } from './api/admin-staff-directory.controller.js';
import { AdminStaffController } from './api/admin-staff.controller.js';
import { MeConsentsController } from './api/me-consents.controller.js';
import { MeController } from './api/me.controller.js';
import { IDENTITY_PROVIDER } from './application/identity-provider.js';
import {
  ConfirmPhoneVerificationUseCase,
  StartPhoneVerificationUseCase,
} from './application/phone-verification.use-cases.js';
import { ConsentsUseCases } from './application/consents.use-cases.js';
import { ProfileLinksRegistry } from './application/profile-links.js';
import { ProfileUseCases } from './application/profile.use-cases.js';
import { RbacBootstrap } from './application/rbac-bootstrap.js';
import { RolesUseCases } from './application/roles.use-cases.js';
import { SMS_SENDER } from './application/sms-sender.js';
import { StaffUseCases } from './application/staff.use-cases.js';
import { IdentityFacade } from './identity.facade.js';
import { ConsentRepository } from './infrastructure/consent.repository.js';
import { KeycloakIdentityProvider } from './infrastructure/keycloak-identity-provider.js';
import { LogSmsSender } from './infrastructure/log-sms-sender.js';
import { RbacRepository } from './infrastructure/rbac.repository.js';
import { StaffRepository } from './infrastructure/staff.repository.js';
import { TwilioSmsSender } from './infrastructure/twilio-sms-sender.js';
import { UserRepository } from './infrastructure/user.repository.js';

@Module({
  imports: [AuditModule, SettingsModule, StorageModule],
  controllers: [
    MeController,
    MeConsentsController,
    AdminStaffController,
    AdminStaffDirectoryController,
    AdminRolesController,
  ],
  providers: [
    UserRepository,
    RbacRepository,
    ConsentRepository,
    IdentityFacade,
    RbacBootstrap,
    StartPhoneVerificationUseCase,
    ConfirmPhoneVerificationUseCase,
    StaffRepository,
    StaffUseCases,
    RolesUseCases,
    ProfileLinksRegistry,
    ProfileUseCases,
    ConsentsUseCases,
    {
      // SMS_PROVIDER picks the adapter; the env schema refuses "log" in production.
      provide: SMS_SENDER,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) =>
        config.get('SMS_PROVIDER', { infer: true }) === 'twilio'
          ? new TwilioSmsSender(config)
          : new LogSmsSender(),
    },
    { provide: IDENTITY_PROVIDER, useClass: KeycloakIdentityProvider },
    { provide: ACTOR_RESOLVER, useExisting: IdentityFacade },
  ],
  exports: [
    IdentityFacade,
    ProfileLinksRegistry,
    ConsentsUseCases,
    RolesUseCases,
    ACTOR_RESOLVER,
    SMS_SENDER,
    IDENTITY_PROVIDER,
  ],
})
export class IdentityModule {}
