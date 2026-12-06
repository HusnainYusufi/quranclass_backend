import { Controller, Get, Header } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { Public } from '../../../common/auth/index.js';
import { ApiZodResponse } from '../../../common/http/api-zod-response.js';
import { QuranService } from '../application/quran.service.js';
import { juzSchema, surahSchema, type SurahView } from '../learning.contracts.js';

/** Quran reference data: references only, no text (PRD §13). */
@ApiTags('quran')
@Public()
@Controller('quran')
export class QuranController {
  constructor(private readonly quran: QuranService) {}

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
}
