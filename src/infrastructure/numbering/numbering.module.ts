import { Global, Module } from '@nestjs/common';
import { NumberSequences } from './number-sequences.js';

@Global()
@Module({ providers: [NumberSequences], exports: [NumberSequences] })
export class NumberingModule {}
