import { Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { ALL_PERMISSIONS, PERMISSION_DESCRIPTIONS } from '../../../common/auth/permissions.js';
import { SYSTEM_ROLES } from '../domain/system-roles.js';
import { RbacRepository } from '../infrastructure/rbac.repository.js';

/** Syncs the permission catalogue and system roles from code on every start. */
@Injectable()
export class RbacBootstrap implements OnApplicationBootstrap {
  private readonly logger = new Logger(RbacBootstrap.name);

  constructor(private readonly rbac: RbacRepository) {}

  async onApplicationBootstrap(): Promise<void> {
    const { createdRoles } = await this.rbac.syncCatalogue(
      ALL_PERMISSIONS.map((key) => ({ key, description: PERMISSION_DESCRIPTIONS[key] })),
      SYSTEM_ROLES,
    );
    if (createdRoles.length > 0) {
      this.logger.log({ createdRoles }, 'Created system roles');
    }
  }
}
