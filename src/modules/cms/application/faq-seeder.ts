import { Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service.js';
import { DEFAULT_FAQS } from '../domain/default-faqs.js';

/** Seeds the factual default FAQs once, when the table is empty. */
@Injectable()
export class FaqSeeder implements OnApplicationBootstrap {
  private readonly logger = new Logger(FaqSeeder.name);

  constructor(private readonly prisma: PrismaService) {}

  async onApplicationBootstrap(): Promise<void> {
    const seeded = await this.prisma.$transaction(async (tx) => {
      // One process seeds; others wait and then see rows.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('cms.faq-seed'))`;
      if ((await tx.faq.count()) > 0) {
        return 0;
      }
      const rows = DEFAULT_FAQS.flatMap((faq, index) => [
        { locale: 'en' as const, category: faq.category, sortOrder: index * 10, ...faq.en },
        { locale: 'ur' as const, category: faq.category, sortOrder: index * 10, ...faq.ur },
      ]);
      await tx.faq.createMany({ data: rows });
      return rows.length;
    });
    if (seeded > 0) {
      this.logger.log({ count: seeded }, 'Seeded default FAQs');
    }
  }
}
