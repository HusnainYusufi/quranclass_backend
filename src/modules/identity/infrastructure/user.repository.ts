import { Injectable } from '@nestjs/common';
import type { Principal } from '../../../common/auth/principal.js';
import type {
  AccountType,
  Gender,
  PreferredLanguage,
  Prisma,
  User,
} from '../../../generated/prisma/client.js';
import { PrismaService, type Tx } from '../../../infrastructure/prisma/prisma.service.js';

const withAccess = {
  roles: {
    select: {
      role: { select: { key: true, kind: true, permissions: { select: { permissionKey: true } } } },
    },
  },
} satisfies Prisma.UserInclude;

/** A user with their roles and each role's permission keys. */
export type UserWithAccess = Prisma.UserGetPayload<{ include: typeof withAccess }>;

export interface ProfileUpdate {
  readonly fullName?: string;
  readonly avatarFileId?: string | null;
  readonly accountType?: AccountType;
  readonly onboardedAt?: Date;
  readonly dateOfBirth?: Date;
  readonly country?: string;
  readonly city?: string | null;
  readonly gender?: Gender | null;
  readonly preferredLanguage?: PreferredLanguage;
  readonly timezone?: string;
}

export interface NewChild {
  readonly fullName: string;
  readonly dateOfBirth: Date;
  readonly gender: Gender;
  readonly preferredLanguage: PreferredLanguage;
  readonly timezone: string;
  readonly country: string | null;
}

export interface UserContact {
  readonly id: string;
  readonly email: string | null;
  /** Only a verified phone number; null otherwise. */
  readonly phone: string | null;
  readonly fullName: string;
  readonly preferredLanguage: PreferredLanguage;
  readonly timezone: string;
}

@Injectable()
export class UserRepository {
  constructor(private readonly prisma: PrismaService) {}

  findById(id: string, tx: Tx = this.prisma): Promise<User | null> {
    return tx.user.findUnique({ where: { id } });
  }

  findAccessByKeycloakId(keycloakId: string): Promise<UserWithAccess | null> {
    return this.prisma.user.findUnique({ where: { keycloakId }, include: withAccess });
  }

  findAccessById(id: string, tx: Tx = this.prisma): Promise<UserWithAccess | null> {
    return tx.user.findUnique({ where: { id }, include: withAccess });
  }

  /** May throw a unique violation (P2002) when another request created the row first. */
  createFromPrincipal(principal: Principal): Promise<UserWithAccess> {
    return this.prisma.user.create({
      data: {
        keycloakId: principal.keycloakId,
        email: principal.email,
        fullName: principal.fullName,
      },
      include: withAccess,
    });
  }

  async updateProfile(id: string, update: ProfileUpdate, tx: Tx): Promise<void> {
    await tx.user.update({ where: { id }, data: update });
  }

  createChild(child: NewChild, tx: Tx): Promise<User> {
    return tx.user.create({
      data: { ...child, accountType: 'CHILD', onboardedAt: new Date() },
    });
  }

  /** Keeps the stored email in step with Keycloak, where users change it. */
  async setEmail(id: string, email: string): Promise<void> {
    await this.prisma.user.update({ where: { id }, data: { email } });
  }

  async setVerifiedPhone(id: string, phone: string, at: Date, tx: Tx): Promise<void> {
    await tx.user.update({ where: { id }, data: { phone, phoneVerifiedAt: at } });
  }

  async findContacts(ids: readonly string[]): Promise<UserContact[]> {
    const rows = await this.prisma.user.findMany({
      where: { id: { in: [...ids] } },
      select: {
        id: true,
        email: true,
        phone: true,
        phoneVerifiedAt: true,
        fullName: true,
        preferredLanguage: true,
        timezone: true,
      },
    });
    return rows.map(({ phoneVerifiedAt, phone, ...rest }) => ({
      ...rest,
      phone: phoneVerifiedAt ? phone : null,
    }));
  }
}
