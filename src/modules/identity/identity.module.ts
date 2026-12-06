import { Module } from '@nestjs/common';
import { ACTOR_RESOLVER } from '../../common/auth/principal.js';
import { AuditModule } from '../audit/index.js';
import { SettingsModule } from '../settings/index.js';
import { AdminRolesController } from './api/admin-roles.controller.js';
import { AdminStaffDirectoryController } from './api/admin-staff-directory.controller.js';
import { AdminStaffController } from './api/admin-staff.controller.js';
import { MeController } from './api/me.controller.js';
import { IDENTITY_PROVIDER } from './application/identity-provider.js';
import {
  ConfirmPhoneVerificationUseCase,
  StartPhoneVerificationUseCase,
} from './application/phone-verification.use-cases.js';
import { ProfileLinksRegistry } from './application/profile-links.js';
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
import { UserRepository } from './infrastructure/user.repository.js';

@Module({
  imports: [AuditModule, SettingsModule],
  controllers: [
    MeController,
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
    { provide: SMS_SENDER, useClass: LogSmsSender },
    { provide: IDENTITY_PROVIDER, useClass: KeycloakIdentityProvider },
    { provide: ACTOR_RESOLVER, useExisting: IdentityFacade },
  ],
  exports: [IdentityFacade, ProfileLinksRegistry, ACTOR_RESOLVER, SMS_SENDER],
})
export class IdentityModule {}
