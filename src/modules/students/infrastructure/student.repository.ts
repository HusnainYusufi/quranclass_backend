import { Injectable } from '@nestjs/common';
import type {
  GuardianConsentStatus,
  GuardianRelation,
  Prisma,
} from '../../../generated/prisma/client.js';
import { PrismaService, type Tx } from '../../../infrastructure/prisma/prisma.service.js';
import type { LearnerInput } from '../students.contracts.js';

const childInclude = {
  student: {
    include: {
      user: {
        select: {
          id: true,
          fullName: true,
          dateOfBirth: true,
          gender: true,
          keycloakId: true,
          status: true,
        },
      },
    },
  },
} satisfies Prisma.GuardianStudentInclude;

export type ChildLink = Prisma.GuardianStudentGetPayload<{ include: typeof childInclude }>;

@Injectable()
export class StudentRepository {
  constructor(private readonly prisma: PrismaService) {}

  async createProfile(
    userId: string,
    learner: LearnerInput,
    guardianConsentStatus: GuardianConsentStatus,
    tx: Tx,
  ): Promise<{ id: string }> {
    return tx.studentProfile.create({
      data: { userId, ...learner, guardianConsentStatus },
      select: { id: true },
    });
  }

  /** The guardian profile of a user, created if missing. */
  async ensureGuardianForUser(
    user: { id: string; fullName: string; email: string | null; phone: string | null },
    tx: Tx,
  ): Promise<{ id: string }> {
    return tx.guardianProfile.upsert({
      where: { userId: user.id },
      create: { userId: user.id, fullName: user.fullName, email: user.email, phone: user.phone },
      update: {},
      select: { id: true },
    });
  }

  /** A guardian named by a minor, who may not have an account. */
  async createGuardianContact(
    contact: { fullName: string; email: string; phone: string },
    tx: Tx,
  ): Promise<{ id: string }> {
    return tx.guardianProfile.create({
      data: { fullName: contact.fullName, email: contact.email, phone: contact.phone },
      select: { id: true },
    });
  }

  async link(
    guardianId: string,
    studentId: string,
    relation: GuardianRelation,
    isPrimary: boolean,
    tx: Tx,
  ): Promise<void> {
    await tx.guardianStudent.create({ data: { guardianId, studentId, relation, isPrimary } });
  }

  listChildren(guardianUserId: string, tx: Tx = this.prisma): Promise<ChildLink[]> {
    return tx.guardianStudent.findMany({
      where: { guardian: { userId: guardianUserId } },
      include: childInclude,
      orderBy: { createdAt: 'asc' },
    });
  }

  /** Children counted against the limit: archived profiles do not count. */
  countChildren(guardianUserId: string, tx: Tx): Promise<number> {
    return tx.guardianStudent.count({
      where: { guardian: { userId: guardianUserId }, student: { archivedAt: null } },
    });
  }

  /** The link between a parent and one child (by the child's user ID), or null. */
  findChildLink(guardianUserId: string, childUserId: string, tx: Tx = this.prisma) {
    return tx.guardianStudent.findFirst({
      where: { guardian: { userId: guardianUserId }, student: { userId: childUserId } },
      include: childInclude,
    });
  }

  /**
   * Open bookings and requests for these learners. A read of booking tables:
   * the booking module depends on this one, so it cannot be called here.
   */
  async openBookingCount(
    studentIds: readonly string[],
    tx: Tx = this.prisma,
    payerUserId?: string,
  ): Promise<number> {
    if (studentIds.length === 0 && !payerUserId) {
      return 0;
    }
    const learners = { studentId: { in: [...studentIds] } };
    const [bookings, requests] = await Promise.all([
      tx.booking.count({
        where: {
          status: { in: ['AWAITING_PAYMENT', 'CONFIRMED', 'PAST_DUE'] },
          OR: [learners, ...(payerUserId ? [{ payerId: payerUserId }] : [])],
        },
      }),
      tx.bookingRequest.count({
        where: {
          status: 'PENDING',
          OR: [learners, ...(payerUserId ? [{ requestedById: payerUserId }] : [])],
        },
      }),
    ]);
    return bookings + requests;
  }

  /** True when the user is a guardian of the student user. */
  async isGuardianOf(guardianUserId: string, studentUserId: string): Promise<boolean> {
    const count = await this.prisma.guardianStudent.count({
      where: { guardian: { userId: guardianUserId }, student: { userId: studentUserId } },
    });
    return count > 0;
  }
}
