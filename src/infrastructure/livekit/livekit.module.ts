import { Global, Module } from '@nestjs/common';
import { LiveKitService } from './livekit.service.js';

@Global()
@Module({ providers: [LiveKitService], exports: [LiveKitService] })
export class LiveKitModule {}
