import { Injectable } from '@nestjs/common';
import type { PreferredLanguage } from '../../../generated/prisma/client.js';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service.js';
import type { TemplateOverrides } from '../domain/template-overrides.js';

/** How long one process trusts its copy; another instance's save shows within this time. */
const CACHE_TTL_MS = 30_000;

interface LatestRow {
  template_key: string;
  locale: PreferredLanguage;
  title: string | null;
  body: string | null;
  reset: boolean;
}

/**
 * The staff text in force for each template: the newest version per template
 * and language, unless that version is a reset. Cached briefly, because every
 * notification reads it.
 */
@Injectable()
export class TemplateOverridesService {
  private cache: { at: number; map: Map<string, TemplateOverrides> } | null = null;

  constructor(private readonly prisma: PrismaService) {}

  async forTemplate(key: string): Promise<TemplateOverrides | undefined> {
    return (await this.all()).get(key);
  }

  async all(): Promise<ReadonlyMap<string, TemplateOverrides>> {
    if (this.cache && Date.now() - this.cache.at < CACHE_TTL_MS) {
      return this.cache.map;
    }
    const rows = await this.prisma.$queryRaw<LatestRow[]>`
      SELECT DISTINCT ON (template_key, locale) template_key, locale, title, body, reset
      FROM notification_template_overrides
      ORDER BY template_key, locale, version DESC`;
    const map = new Map<string, TemplateOverrides>();
    for (const row of rows) {
      if (row.reset || row.title === null || row.body === null) {
        continue;
      }
      map.set(row.template_key, {
        ...map.get(row.template_key),
        [row.locale]: { title: row.title, body: row.body },
      });
    }
    this.cache = { at: Date.now(), map };
    return map;
  }

  /** Called after a save in this process, so the next message uses the new text. */
  invalidate(): void {
    this.cache = null;
  }
}
