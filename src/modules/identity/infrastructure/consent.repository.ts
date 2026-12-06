import { Injectable } from '@nestjs/common';
import type { ConsentType } from '../../../generated/prisma/client.js';
import type { Tx } from '../../../infrastructure/prisma/prisma.service.js';

export interface NewConsent {
  readonly subjectUserId: string;
  readonly grantedById: string;
  readonly type: ConsentType;
  readonly version: string;
  readonly ipAddress?: string | null;
  readonly userAgent?: string | null;
}

@Injectable()
export class ConsentRepository {
  async record(consents: readonly NewConsent[], tx: Tx): Promise<void> {
    if (consents.length > 0) {
      await tx.consentRecord.createMany({ data: [...consents] });
    }
  }
}
