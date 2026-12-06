import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NotFoundError } from '../../../common/errors/domain-error.js';
import { type Page, toPage } from '../../../common/http/pagination.js';
import type { Env } from '../../../config/env.js';
import type { Prisma } from '../../../generated/prisma/client.js';
import { SettingsFacade } from '../../settings/index.js';
import { StorageFacade } from '../../storage/index.js';
import { TeacherRepository } from '../infrastructure/teacher.repository.js';
import type { CatalogQuery, TeacherCard, TeacherPublicProfile } from '../teachers.contracts.js';
import { type CardContext, toCard, toPublicProfile } from './views.js';

const MEDIA_URL_TTL_SECONDS = 60 * 60;

export function teacherNotFound(): NotFoundError {
  return new NotFoundError('teacher-not-found', 'This Ustad does not exist or is not available.');
}

/** The public marketplace: ACTIVE Ustads only (AC-05, AC-07). */
@Injectable()
export class CatalogQueries {
  private readonly apiPublicUrl: string;

  constructor(
    private readonly teachers: TeacherRepository,
    private readonly settings: SettingsFacade,
    private readonly storage: StorageFacade,
    config: ConfigService<Env, true>,
  ) {
    this.apiPublicUrl = config.get('API_PUBLIC_URL', { infer: true }).replace(/\/+$/, '');
  }

  async list(query: CatalogQuery): Promise<Page<TeacherCard>> {
    const context = await this.context();
    const where: Prisma.TeacherProfileWhereInput = {
      status: 'ACTIVE',
      ...(query.q ? { displayName: { contains: query.q, mode: 'insensitive' } } : {}),
      ...(query.specialization ? { specializations: { has: query.specialization } } : {}),
      ...(query.language ? { languages: { has: query.language } } : {}),
      ...(query.gender ? { gender: query.gender } : {}),
      ...(query.rank ? { rank: query.rank } : {}),
      ...(query.minExperience !== undefined
        ? { yearsExperience: { gte: query.minExperience } }
        : {}),
      ...(query.maxHourlyFeeMinor !== undefined
        ? { hourlyRateMinor: { lte: query.maxHourlyFeeMinor } }
        : {}),
      ...(query.maxMonthlyFeeMinor !== undefined
        ? { monthlyRateMinor: { lte: query.maxMonthlyFeeMinor } }
        : {}),
    };
    if (query.trial === true) {
      if (!context.trialEnabled) {
        return { items: [], nextCursor: null };
      }
      where.offersTrial = true;
    } else if (query.trial === false && context.trialEnabled) {
      where.offersTrial = false;
    }
    const rows = await this.teachers.list(where, query.cursor, query.limit);
    const page = toPage(rows, query.limit);
    return {
      items: page.items.map((teacher) => toCard(teacher, context)),
      nextCursor: page.nextCursor,
    };
  }

  async get(id: string): Promise<TeacherPublicProfile> {
    const teacher = await this.teachers.findActivePublic(id);
    if (!teacher) {
      throw teacherNotFound();
    }
    return toPublicProfile(teacher, await this.context());
  }

  /** A fresh short-lived URL for an ACTIVE Ustad's photo or introduction video. */
  async mediaUrl(id: string, kind: 'photo' | 'intro-video'): Promise<string> {
    const teacher = await this.teachers.findById(id);
    const fileId = kind === 'photo' ? teacher?.photoFileId : teacher?.introVideoFileId;
    if (!teacher || teacher.status !== 'ACTIVE' || !fileId) {
      throw teacherNotFound();
    }
    return this.storage.downloadUrl(fileId, MEDIA_URL_TTL_SECONDS);
  }

  private async context(): Promise<CardContext> {
    return {
      apiPublicUrl: this.apiPublicUrl,
      trialEnabled: await this.settings.get('trial.enabled'),
    };
  }
}
