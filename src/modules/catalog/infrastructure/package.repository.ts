import { Injectable } from '@nestjs/common';
import type { Package, Prisma } from '../../../generated/prisma/client.js';
import { PrismaService, type Tx } from '../../../infrastructure/prisma/prisma.service.js';

const ORDER = [
  { sortOrder: 'asc' },
  { createdAt: 'asc' },
] satisfies Prisma.PackageOrderByWithRelationInput[];

@Injectable()
export class PackageRepository {
  constructor(private readonly prisma: PrismaService) {}

  list(where: Prisma.PackageWhereInput): Promise<Package[]> {
    return this.prisma.package.findMany({ where, orderBy: ORDER });
  }

  findById(id: string, tx?: Tx): Promise<Package | null> {
    return (tx ?? this.prisma).package.findUnique({ where: { id } });
  }

  findByIds(ids: readonly string[]): Promise<Package[]> {
    return this.prisma.package.findMany({ where: { id: { in: [...new Set(ids)] } } });
  }

  count(): Promise<number> {
    return this.prisma.package.count();
  }

  create(tx: Tx, data: Prisma.PackageCreateInput): Promise<Package> {
    return tx.package.create({ data });
  }

  update(tx: Tx, id: string, data: Prisma.PackageUpdateInput): Promise<Package> {
    return tx.package.update({ where: { id }, data });
  }

  async seed(data: readonly Prisma.PackageCreateManyInput[]): Promise<number> {
    const result = await this.prisma.package.createMany({ data: [...data], skipDuplicates: true });
    return result.count;
  }
}
