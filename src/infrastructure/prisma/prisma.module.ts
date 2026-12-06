import { Global, Module } from '@nestjs/common';
import { PrismaService } from './prisma.service.js';

/** Global: every module's repositories need the database. */
@Global()
@Module({
  providers: [PrismaService],
  exports: [PrismaService],
})
export class PrismaModule {}
