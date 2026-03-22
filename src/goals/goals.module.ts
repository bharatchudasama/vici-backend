import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bull';
import { GoalsController } from './goals.controller.js';
import { GoalsService } from './goals.service.js';
import { LlmModule } from '../llm/llm.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { MemoryModule } from '../memory/memory.module.js';
import { PersonalizationModule } from '../personalization/personalization.module.js';
import { CommunityModule } from '../community/community.module.js';

@Module({
  imports: [
    LlmModule, // Provides LlmRouterService
    AuthModule, // Provides SupabaseAuthGuard
    MemoryModule, // Provides MemoryService for post-breakdown extraction
    PersonalizationModule, // Provides SkillTrackerService + SystemPromptBuilderService
    CommunityModule, // Provides MatchProfileBuilderService + FeedService
    BullModule.registerQueue({ name: 'proactive' }), // For triggering agent research after goal creation
  ],
  controllers: [GoalsController],
  providers: [GoalsService],
})
export class GoalsModule {}
