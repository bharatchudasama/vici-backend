import { Module } from '@nestjs/common';
import { LlmModule } from '../llm/llm.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { MemoryController } from './memory.controller.js';
import { MemoryService } from './memory.service.js';
import { MemoryExtractorService } from './memory-extractor.service.js';
import { MemoryTierService } from './memory-tier.service.js';

@Module({
  imports: [
    LlmModule,   // Provides LlmRouterService for fact extraction
    AuthModule,  // Provides SupabaseAuthGuard
  ],
  controllers: [MemoryController],
  providers: [MemoryService, MemoryExtractorService, MemoryTierService],
  exports: [MemoryService], // GoalsModule + future modules inject MemoryService
})
export class MemoryModule {}
