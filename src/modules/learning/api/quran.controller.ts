import { Controller, Get, Header, Param } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { Public } from '../../../common/auth/index.js';
import { ApiZodResponse } from '../../../common/http/api-zod-response.js';
import { QuranReaderUseCases } from '../application/quran-reader.use-cases.js';
import { QuranService } from '../application/quran.service.js';
import {
  juzSchema,
  mushafEditionListSchema,
  type MushafEditionView,
  mushafPageSchema,
  type MushafPageView,
  surahSchema,
  type SurahView,
} from '../learning.contracts.js';

/** Quran reference data: references only, no text (PRD §13). */
@ApiTags('quran')
@Public()
@Controller('quran')
export class QuranController {
  constructor(
    private readonly quran: QuranService,
    private readonly reader: QuranReaderUseCases,
  ) {}

  @Get('surahs')
  @Header('Cache-Control', 'public, max-age=86400')
  @ApiZodResponse(200, z.array(surahSchema))
  surahs(): SurahView[] {
    return this.quran.listSurahs();
  }

  @Get('juz')
  @Header('Cache-Control', 'public, max-age=86400')
  @ApiZodResponse(200, z.array(juzSchema))
  juz(): z.infer<typeof juzSchema>[] {
    return this.quran.listJuz();
  }

  /** Licensed, verified Mushaf editions (empty until a licensed text is imported and verified). */
  @Get('editions')
  @ApiZodResponse(200, mushafEditionListSchema)
  editions(): Promise<{ items: MushafEditionView[] }> {
    return this.reader.editions(null);
  }

  /** One page of a verified edition; 404 mushaf-text-unavailable otherwise. */
  @Get('editions/:key/pages/:page')
  @Header('Cache-Control', 'public, max-age=3600')
  @ApiZodResponse(200, mushafPageSchema)
  page(
    @Param('key', { schema: z.string().regex(/^[a-z0-9-]{1,60}$/) }) key: string,
    @Param('page', { schema: z.coerce.number().int().min(1).max(2000) }) page: number,
  ): Promise<MushafPageView> {
    return this.reader.page(key, page);
  }
}
