import { Injectable } from '@nestjs/common';
import type { Actor } from '../../../common/auth/principal.js';
import {
  InvalidInputError,
  InvalidStateError,
  NotFoundError,
} from '../../../common/errors/domain-error.js';
import { type Page, toPage } from '../../../common/http/pagination.js';
import type { Announcement, AnnouncementStatus, Prisma } from '../../../generated/prisma/client.js';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service.js';
import { AuditFacade } from '../../audit/index.js';
import type {
  AdminAnnouncementQuery,
  AnnouncementView,
  CreateAnnouncementBody,
  MyAnnouncementQuery,
  MyAnnouncementView,
  UpdateAnnouncementBody,
} from '../announcements.contracts.js';
import { audiencesFor, windowProblem } from '../domain/audience.js';

/** The most a dashboard shows at once; pinned first, then newest. */
const DASHBOARD_LIMIT = 20;

export type AnnouncementAction = 'publish' | 'archive';

function toView(a: Announcement): AnnouncementView {
  return {
    id: a.id,
    title: a.title,
    titleUr: a.titleUr,
    body: a.body,
    bodyUr: a.bodyUr,
    audience: a.audience,
    locale: a.locale === 'en' || a.locale === 'ur' ? a.locale : null,
    status: a.status,
    pinned: a.pinned,
    startsAt: a.startsAt?.toISOString() ?? null,
    endsAt: a.endsAt?.toISOString() ?? null,
    publishedAt: a.publishedAt?.toISOString() ?? null,
    createdAt: a.createdAt.toISOString(),
    updatedAt: a.updatedAt.toISOString(),
  };
}

/**
 * Dashboard announcements (PRD §16): staff with cms.manage write them in
 * English and Urdu for an audience and a window; signed-in users read the
 * ones meant for their roles. Every staff change is audited.
 */
@Injectable()
export class AnnouncementUseCases {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditFacade,
  ) {}

  async adminList(query: AdminAnnouncementQuery): Promise<Page<AnnouncementView>> {
    const rows = await this.prisma.announcement.findMany({
      where: {
        ...(query.status ? { status: query.status } : {}),
        ...(query.audience ? { audience: query.audience } : {}),
        ...(query.cursor ? { id: { lt: query.cursor } } : {}),
      },
      orderBy: { id: 'desc' },
      take: query.limit + 1,
    });
    return toPage(rows.map(toView), query.limit);
  }

  async get(id: string): Promise<AnnouncementView> {
    return toView(await this.find(id));
  }

  async create(actor: Actor, body: CreateAnnouncementBody): Promise<AnnouncementView> {
    this.checkWindow(body.startsAt ?? null, body.endsAt ?? null);
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.announcement.create({
        data: {
          title: body.title,
          titleUr: body.titleUr ?? null,
          body: body.body,
          bodyUr: body.bodyUr ?? null,
          audience: body.audience,
          locale: body.locale ?? null,
          pinned: body.pinned,
          startsAt: body.startsAt ?? null,
          endsAt: body.endsAt ?? null,
          createdById: actor.userId,
        },
      });
      await this.audit.record(
        {
          actorId: actor.userId,
          action: 'announcement.created',
          entityType: 'announcement',
          entityId: row.id,
          metadata: { audience: row.audience },
        },
        tx,
      );
      return toView(row);
    });
  }

  async update(actor: Actor, id: string, body: UpdateAnnouncementBody): Promise<AnnouncementView> {
    const current = await this.find(id);
    if (current.status === 'ARCHIVED') {
      throw new InvalidStateError(
        'announcement-archived',
        'An archived announcement cannot change.',
      );
    }
    const startsAt = body.startsAt === undefined ? current.startsAt : body.startsAt;
    const endsAt = body.endsAt === undefined ? current.endsAt : body.endsAt;
    this.checkWindow(startsAt, endsAt);
    const data: Prisma.AnnouncementUpdateInput = { updatedById: actor.userId };
    if (body.title !== undefined) data.title = body.title;
    if (body.titleUr !== undefined) data.titleUr = body.titleUr;
    if (body.body !== undefined) data.body = body.body;
    if (body.bodyUr !== undefined) data.bodyUr = body.bodyUr;
    if (body.audience !== undefined) data.audience = body.audience;
    if (body.locale !== undefined) data.locale = body.locale;
    if (body.pinned !== undefined) data.pinned = body.pinned;
    if (body.startsAt !== undefined) data.startsAt = body.startsAt;
    if (body.endsAt !== undefined) data.endsAt = body.endsAt;
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.announcement.update({ where: { id }, data });
      await this.audit.record(
        {
          actorId: actor.userId,
          action: 'announcement.updated',
          entityType: 'announcement',
          entityId: id,
          metadata: { fields: Object.keys(body) },
        },
        tx,
      );
      return toView(row);
    });
  }

  async transition(
    actor: Actor,
    id: string,
    action: AnnouncementAction,
  ): Promise<AnnouncementView> {
    const current = await this.find(id);
    const target: AnnouncementStatus = action === 'publish' ? 'PUBLISHED' : 'ARCHIVED';
    if (current.status === 'ARCHIVED') {
      throw new InvalidStateError(
        'announcement-archived',
        'An archived announcement cannot change.',
      );
    }
    if (current.status === target) return toView(current);
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.announcement.update({
        where: { id },
        data: {
          status: target,
          updatedById: actor.userId,
          ...(target === 'PUBLISHED' && !current.publishedAt ? { publishedAt: new Date() } : {}),
        },
      });
      await this.audit.record(
        {
          actorId: actor.userId,
          action: `announcement.${action === 'publish' ? 'published' : 'archived'}`,
          entityType: 'announcement',
          entityId: id,
        },
        tx,
      );
      return toView(row);
    });
  }

  /** Published, in-window notices for the actor's roles and language. */
  async mine(
    actor: Actor,
    query: MyAnnouncementQuery,
    now = new Date(),
  ): Promise<{
    items: MyAnnouncementView[];
  }> {
    const rows = await this.prisma.announcement.findMany({
      where: {
        status: 'PUBLISHED',
        audience: { in: audiencesFor(actor.roles) },
        AND: [
          { OR: [{ locale: null }, { locale: query.locale }] },
          { OR: [{ startsAt: null }, { startsAt: { lte: now } }] },
          { OR: [{ endsAt: null }, { endsAt: { gt: now } }] },
        ],
      },
      orderBy: [{ pinned: 'desc' }, { publishedAt: 'desc' }],
      take: DASHBOARD_LIMIT,
    });
    const urdu = query.locale === 'ur';
    return {
      items: rows.map((a) => ({
        id: a.id,
        title: (urdu ? a.titleUr : null) ?? a.title,
        body: (urdu ? a.bodyUr : null) ?? a.body,
        audience: a.audience,
        pinned: a.pinned,
        publishedAt: a.publishedAt?.toISOString() ?? null,
        endsAt: a.endsAt?.toISOString() ?? null,
      })),
    };
  }

  private checkWindow(startsAt: Date | null, endsAt: Date | null): void {
    const problem = windowProblem({ startsAt, endsAt });
    if (problem) throw new InvalidInputError('announcement-window-invalid', problem);
  }

  private async find(id: string): Promise<Announcement> {
    const row = await this.prisma.announcement.findUnique({ where: { id } });
    if (!row) throw new NotFoundError('announcement-not-found', 'Announcement not found.');
    return row;
  }
}
