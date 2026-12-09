import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NotFoundError } from '../../../common/errors/domain-error.js';
import type { Page } from '../../../common/http/pagination.js';
import type { Env } from '../../../config/env.js';
import type { Prisma } from '../../../generated/prisma/client.js';
import { SettingsFacade } from '../../settings/index.js';
import { StorageFacade } from '../../storage/index.js';
import {
  matchesSchedule,
  meetsMinRating,
  pageAfter,
  type ScheduleFilter,
  sortCandidates,
  weekdayNumber,
} from '../domain/catalog-search.js';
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
    if (query.trial === true && !context.trialEnabled) {
      return { items: [], nextCursor: null };
    }
    // With reviews off, ratings neither filter, sort nor weigh the order.
    const minRating = context.reviewsEnabled ? query.minRating : undefined;
    const sort = !context.reviewsEnabled && query.sort === 'rating' ? 'recommended' : query.sort;
    const scheduled = Boolean(query.days?.length || query.times?.length);
    const found = await this.teachers.catalogCandidates(
      catalogWhere({ ...query, minRating }, context.trialEnabled),
      scheduled,
    );
    const candidates = context.reviewsEnabled
      ? found
      : found.map((candidate) => ({ ...candidate, ratingSum: 0, ratingCount: 0 }));
    const schedule: ScheduleFilter = {
      weekdays: (query.days ?? []).map(weekdayNumber),
      parts: query.times ?? [],
      timeZone: query.tz,
    };
    const now = new Date();
    const matching = candidates.filter(
      (candidate) =>
        (minRating === undefined || meetsMinRating(candidate, minRating)) &&
        (!scheduled ||
          matchesSchedule(
            'availabilityRules' in candidate ? candidate.availabilityRules : [],
            schedule,
            now,
          )),
    );
    const page = pageAfter(sortCandidates(matching, sort), query.cursor, query.limit);
    const rows = new Map(
      (await this.teachers.findManyByIds(page.items.map((item) => item.id))).map((row) => [
        row.id,
        row,
      ]),
    );
    return {
      items: page.items.flatMap((item) => {
        const row = rows.get(item.id);
        return row ? [toCard(row, context)] : [];
      }),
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
    const [trialEnabled, reviewsEnabled] = await Promise.all([
      this.settings.get('trial.enabled'),
      this.settings.isEnabled('reviews'),
    ]);
    return { apiPublicUrl: this.apiPublicUrl, trialEnabled, reviewsEnabled };
  }
}

/** The database part of a marketplace search: ACTIVE Ustads and the plain column filters. */
export function catalogWhere(
  query: CatalogQuery,
  trialEnabled: boolean,
): Prisma.TeacherProfileWhereInput {
  const range = (min: number | undefined, max: number | undefined) =>
    min === undefined && max === undefined
      ? undefined
      : { ...(min !== undefined ? { gte: min } : {}), ...(max !== undefined ? { lte: max } : {}) };
  const hourly = range(query.minHourlyFeeMinor, query.maxHourlyFeeMinor);
  const monthly = range(query.minMonthlyFeeMinor, query.maxMonthlyFeeMinor);
  return {
    status: 'ACTIVE',
    ...(query.q ? { displayName: { contains: query.q, mode: 'insensitive' } } : {}),
    ...(query.specialization ? { specializations: { has: query.specialization } } : {}),
    ...(query.language ? { languages: { has: query.language } } : {}),
    ...(query.gender ? { gender: query.gender } : {}),
    ...(query.rank ? { rank: query.rank } : {}),
    ...(query.minExperience !== undefined ? { yearsExperience: { gte: query.minExperience } } : {}),
    ...(hourly ? { hourlyRateMinor: hourly } : {}),
    ...(monthly ? { monthlyRateMinor: monthly } : {}),
    ...(query.minRating !== undefined ? { ratingCount: { gt: 0 } } : {}),
    ...(query.trial === true ? { offersTrial: true } : {}),
    ...(query.trial === false && trialEnabled ? { offersTrial: false } : {}),
  };
}
