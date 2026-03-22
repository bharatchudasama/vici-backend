import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bull';
import { LlmModule } from '../llm/llm.module.js';
import { AgenticModule } from '../agentic/agentic.module.js';
import { CaptureController } from './capture.controller.js';
import { CaptureService } from './capture.service.js';

@Module({
  imports: [
    LlmModule,
    AgenticModule,
    BullModule.registerQueue({ name: 'proactive' }),
  ],
  controllers: [CaptureController],
  providers: [CaptureService],
  exports: [CaptureService],
})
export class CaptureModule {}
