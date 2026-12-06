import { Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import type { Actor } from '../../../common/auth/principal.js';
import {
  ConflictError,
  InvalidInputError,
  NotFoundError,
} from '../../../common/errors/domain-error.js';
import type { Package, Prisma } from '../../../generated/prisma/client.js';
import { isUniqueViolation } from '../../../infrastructure/prisma/prisma-errors.js';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service.js';
import { AuditFacade } from '../../audit/index.js';
import type {
  CreatePackageBody,
  PackageResponse,
  UpdatePackageBody,
} from '../catalog.contracts.js';
import { DEFAULT_PACKAGES } from '../domain/default-packages.js';
import { PackageRepository } from '../infrastructure/package.repository.js';
import { toPackageResponse } from './views.js';

/** Package templates (PRD §8). Admins manage them; customers see active ones. */
@Injectable()
export class PackagesUseCases implements OnApplicationBootstrap {
  private readonly logger = new Logger(PackagesUseCases.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly packages: PackageRepository,
    private readonly audit: AuditFacade,
  ) {}

  /** Seeds the default packages once, on a fresh database. */
  async onApplicationBootstrap(): Promise<void> {
    if ((await this.packages.count()) > 0) {
      return;
    }
    const created = await this.packages.seed(DEFAULT_PACKAGES);
    if (created > 0) {
      this.logger.log({ created }, 'Seeded default packages');
    }
  }

  async listActive(): Promise<PackageResponse[]> {
    return (await this.packages.list({ active: true })).map(toPackageResponse);
  }

  async listAll(): Promise<PackageResponse[]> {
    return (await this.packages.list({})).map(toPackageResponse);
  }

  async create(actor: Actor, body: CreatePackageBody): Promise<PackageResponse> {
    try {
      const pkg = await this.prisma.$transaction(async (tx) => {
        const created = await this.packages.create(tx, {
          key: body.key,
          type: body.type,
          name: body.name,
          nameUr: body.nameUr ?? null,
          description: body.description ?? null,
          descriptionUr: body.descriptionUr ?? null,
          sessionsPerWeek: body.sessionsPerWeek,
          durationMinutes: body.durationMinutes,
          sessionCount: body.sessionCount,
          fixedPriceMinor: body.fixedPriceMinor ?? null,
          active: body.active,
          sortOrder: body.sortOrder,
        });
        await this.record(actor, 'package.created', created.id, tx, { key: body.key });
        return created;
      });
      return toPackageResponse(pkg);
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictError('package-key-taken', 'Another package already uses this key.');
      }
      throw error;
    }
  }

  async update(actor: Actor, packageId: string, body: UpdatePackageBody): Promise<PackageResponse> {
    const existing = await this.packages.findById(packageId);
    if (!existing) {
      throw new NotFoundError('package-not-found', 'The package does not exist.');
    }
    assertShape(existing, body);
    const pkg = await this.prisma.$transaction(async (tx) => {
      const updated = await this.packages.update(tx, packageId, body);
      await this.record(actor, 'package.updated', packageId, tx, {
        fields: Object.keys(body),
      });
      return updated;
    });
    return toPackageResponse(pkg);
  }

  private record(
    actor: Actor,
    action: string,
    packageId: string,
    tx: Prisma.TransactionClient,
    metadata: Prisma.InputJsonObject,
  ): Promise<void> {
    return this.audit.record(
      { actorId: actor.userId, action, entityType: 'package', entityId: packageId, metadata },
      tx,
    );
  }
}

/** The database checks these too; this gives a clear error instead of a 500. */
function assertShape(existing: Package, body: UpdatePackageBody): void {
  const sessionsPerWeek = body.sessionsPerWeek ?? existing.sessionsPerWeek;
  if ((existing.type === 'MONTHLY') !== sessionsPerWeek > 0) {
    throw new InvalidInputError(
      'package-shape-invalid',
      'Only monthly packages have classes per week, and they need at least one.',
    );
  }
  const fixed =
    body.fixedPriceMinor === undefined ? existing.fixedPriceMinor : body.fixedPriceMinor;
  if (existing.type === 'CUSTOM' && fixed === null) {
    throw new InvalidInputError('package-shape-invalid', 'A custom package needs a fixed price.');
  }
}
