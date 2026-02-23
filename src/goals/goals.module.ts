import { Module } from '@nestjs/common';
import { GoalsController } from './goals.controller.js';
import { GoalsService } from './goals.service.js';
import { LlmModule } from '../llm/llm.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { MemoryModule } from '../memory/memory.module.js';

@Module({
  imports: [
    LlmModule,    // Provides LlmRouterService
    AuthModule,   // Provides SupabaseAuthGuard
    MemoryModule, // Provides MemoryService for post-breakdown extraction
  ],
  controllers: [GoalsController],
  providers: [GoalsService],
})
export class GoalsModule {}
