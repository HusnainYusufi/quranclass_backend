import { Injectable } from '@nestjs/common';
import { NotFoundError } from '../../../common/errors/domain-error.js';
import { type Page, toPage } from '../../../common/http/pagination.js';
import type { Prisma } from '../../../generated/prisma/client.js';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service.js';
import { IdentityFacade } from '../../identity/index.js';
import type {
  AgreementRegisterQuery,
  RegisteredAgreementDetailView,
  RegisteredAgreementView,
  TeacherAgreementRecordView,
} from '../agreements-register.contracts.js';

const withParties = {
  acceptances: { orderBy: { acceptedAt: 'asc' } },
  booking: {
    select: {
      status: true,
      payerId: true,
      teacherId: true,
      studentId: true,
      teacher: { select: { displayName: true } },
      student: { select: { userId: true } },
    },
  },
} satisfies Prisma.AgreementInclude;
type AgreementRow = Prisma.AgreementGetPayload<{ include: typeof withParties }>;

/**
 * The agreements register (PRD §18): every booking agreement with who
 * accepted it and when, and every Ustad agreement acceptance. Read only.
 */
@Injectable()
export class AgreementsRegisterQueries {
  constructor(
    private readonly prisma: PrismaService,
    private readonly identity: IdentityFacade,
  ) {}

  async listBookingAgreements(
    query: AgreementRegisterQuery,
  ): Promise<Page<RegisteredAgreementView>> {
    let search: Prisma.AgreementWhereInput = {};
    if (query.q) {
      const userIds = await this.identity.findUserIdsMatching(query.q);
      search = {
        booking: {
          OR: [
            { payerId: { in: userIds } },
            { student: { userId: { in: userIds } } },
            { teacher: { userId: { in: userIds } } },
            { teacher: { displayName: { contains: query.q, mode: 'insensitive' } } },
          ],
        },
      };
    }
    const rows = await this.prisma.agreement.findMany({
      where: { ...search, ...(query.cursor ? { id: { lt: query.cursor } } : {}) },
      include: withParties,
      orderBy: { id: 'desc' },
      take: query.limit + 1,
    });
    const page = toPage(rows, query.limit);
    const names = await this.names(page.items.flatMap(partyUserIds));
    return {
      items: page.items.map((row) => toRegistered(row, names)),
      nextCursor: page.nextCursor,
    };
  }

  /** One agreement with its stored terms snapshot and the acceptance records. */
  async getBookingAgreement(agreementId: string): Promise<RegisteredAgreementDetailView> {
    const row = await this.prisma.agreement.findUnique({
      where: { id: agreementId },
      include: withParties,
    });
    if (!row) {
      throw new NotFoundError('agreement-not-found', 'The agreement does not exist.');
    }
    const names = await this.names([
      ...partyUserIds(row),
      ...row.acceptances.map((acceptance) => acceptance.userId),
    ]);
    return {
      ...toRegistered(row, names),
      terms: isRecord(row.terms) ? row.terms : {},
      acceptances: row.acceptances.map((acceptance) => ({
        party: acceptance.party,
        userId: acceptance.userId,
        name: names.get(acceptance.userId) ?? null,
        version: acceptance.version,
        acceptedAt: acceptance.acceptedAt.toISOString(),
        ipAddress: acceptance.ipAddress,
        userAgent: acceptance.userAgent,
      })),
    };
  }

  /** Ustad agreement acceptances recorded at application and approval. */
  async listTeacherAgreements(
    query: AgreementRegisterQuery,
  ): Promise<Page<TeacherAgreementRecordView>> {
    const userIds = query.q ? await this.identity.findUserIdsMatching(query.q) : undefined;
    const rows = await this.identity.listConsentRecords({
      type: 'TEACHER_AGREEMENT',
      userIds,
      cursor: query.cursor,
      limit: query.limit,
    });
    const page = toPage(rows, query.limit);
    const contacts = await this.identity.findContacts(page.items.map((row) => row.subjectUserId));
    return {
      items: page.items.map((row) => {
        const contact = contacts.get(row.subjectUserId);
        return {
          id: row.id,
          userId: row.subjectUserId,
          name: contact?.fullName ?? null,
          email: contact?.email ?? null,
          version: row.version,
          acceptedAt: row.createdAt.toISOString(),
          ipAddress: row.ipAddress,
          userAgent: row.userAgent,
          revokedAt: row.revokedAt?.toISOString() ?? null,
        };
      }),
      nextCursor: page.nextCursor,
    };
  }

  private async names(userIds: readonly string[]): Promise<ReadonlyMap<string, string>> {
    const contacts = await this.identity.findContacts([...new Set(userIds)]);
    return new Map([...contacts].map(([id, contact]) => [id, contact.fullName]));
  }
}

function partyUserIds(row: AgreementRow): string[] {
  return [row.booking.payerId, row.booking.student.userId];
}

function toRegistered(
  row: AgreementRow,
  names: ReadonlyMap<string, string>,
): RegisteredAgreementView {
  const parties = new Set(row.acceptances.map((acceptance) => acceptance.party));
  return {
    id: row.id,
    bookingId: row.bookingId,
    bookingStatus: row.booking.status,
    version: row.templateVersion,
    payer: { id: row.booking.payerId, name: names.get(row.booking.payerId) ?? null },
    ustad: { id: row.booking.teacherId, name: row.booking.teacher.displayName },
    learner: {
      id: row.booking.studentId,
      name: names.get(row.booking.student.userId) ?? null,
    },
    acceptances: row.acceptances.map((acceptance) => ({
      party: acceptance.party,
      acceptedAt: acceptance.acceptedAt.toISOString(),
    })),
    complete: parties.has('PAYER') && parties.has('USTAD'),
    createdAt: row.createdAt.toISOString(),
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
