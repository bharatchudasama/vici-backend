import { Module } from '@nestjs/common';
import { BehavioralSignalService } from './behavioral-signal.service.js';
import { BehavioralMemoryService } from './behavioral-memory.service.js';
import { BehavioralController } from './behavioral.controller.js';
import { LlmModule } from '../llm/llm.module.js';
import { MemoryModule } from '../memory/memory.module.js';

@Module({
  imports: [LlmModule, MemoryModule],
  controllers: [BehavioralController],
  providers: [BehavioralSignalService, BehavioralMemoryService],
  exports: [BehavioralSignalService, BehavioralMemoryService],
})
export class BehavioralModule {}
