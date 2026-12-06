import { Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service.js';
import { JUZ_STARTS, SURAHS } from '../domain/quran-data.js';
import type { SurahView } from '../learning.contracts.js';
import { toSurahView } from './views.js';

/**
 * Quran reference data. The code constants are the source; the tables are a
 * seeded copy for SQL reporting and integrity (ARCHITECTURE §5.10).
 */
@Injectable()
export class QuranService implements OnApplicationBootstrap {
  private readonly logger = new Logger(QuranService.name);

  constructor(private readonly prisma: PrismaService) {}

  async onApplicationBootstrap(): Promise<void> {
    const [surahs, juz] = await Promise.all([this.prisma.surah.count(), this.prisma.juz.count()]);
    if (surahs === SURAHS.length && juz === JUZ_STARTS.length) {
      return;
    }
    await this.prisma.$transaction(async (tx) => {
      // Several processes may boot at once; one seeds, the others wait and upsert nothing new.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('learning.quran-seed'))`;
      for (const surah of SURAHS) {
        await tx.surah.upsert({ where: { number: surah.number }, create: surah, update: surah });
      }
      for (const juz of JUZ_STARTS) {
        await tx.juz.upsert({ where: { number: juz.number }, create: juz, update: juz });
      }
    });
    this.logger.log('Seeded Quran reference data (114 surahs, 30 juz)');
  }

  listSurahs(): SurahView[] {
    return SURAHS.map(toSurahView);
  }

  listJuz() {
    return JUZ_STARTS.map((juz) => ({ ...juz }));
  }
}
