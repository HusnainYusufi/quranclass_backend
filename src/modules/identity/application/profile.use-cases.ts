import { Injectable } from '@nestjs/common';
import type { Actor } from '../../../common/auth/principal.js';
import { NotFoundError } from '../../../common/errors/domain-error.js';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service.js';
import { AuditFacade } from '../../audit/index.js';
import { StorageFacade } from '../../storage/index.js';
import type { MeResponse, UpdateProfileBody } from '../identity.contracts.js';
import { IdentityFacade } from '../identity.facade.js';
import { UserRepository } from '../infrastructure/user.repository.js';

/** `PATCH /me`: a person updates their own details (PRD §5, STU-02 Settings). */
@Injectable()
export class ProfileUseCases {
  constructor(
    private readonly prisma: PrismaService,
    private readonly users: UserRepository,
    private readonly identity: IdentityFacade,
    private readonly storage: StorageFacade,
    private readonly audit: AuditFacade,
  ) {}

  async update(actor: Actor, body: UpdateProfileBody): Promise<MeResponse> {
    if (body.avatarFileId) {
      await this.storage.requireAttachable(body.avatarFileId, actor.userId, 'AVATAR');
    }
    await this.prisma.$transaction(async (tx) => {
      const user = await this.users.findById(actor.userId, tx);
      if (!user) {
        throw new NotFoundError('user-not-found', 'The user no longer exists.');
      }
      await this.users.updateProfile(actor.userId, body, tx);
      await this.audit.record(
        {
          actorId: actor.userId,
          action: 'profile.updated',
          entityType: 'user',
          entityId: actor.userId,
          // Field names only: the values are personal data.
          metadata: { fields: Object.keys(body).sort() },
        },
        tx,
      );
    });
    return this.identity.getMe(actor.userId);
  }
}
