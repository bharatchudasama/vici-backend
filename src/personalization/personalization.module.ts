import { Module } from '@nestjs/common';
import { LlmModule } from '../llm/llm.module.js';
import { MemoryModule } from '../memory/memory.module.js';
import { SystemPromptBuilderService } from './system-prompt-builder.service.js';
import { SkillTrackerService } from './skill-tracker.service.js';

/**
 * PersonalizationModule — Sprint 2 Day 8-9
 *
 * Provides:
 *   SystemPromptBuilderService — assembles profile + goal + memory into system prompt
 *   SkillTrackerService        — milestone completion → skill level update pipeline
 *
 * Import this module into any feature module that needs personalized LLM prompts
 * or skill level tracking.
 */
@Module({
  imports: [
    LlmModule,    // Provides LlmRouterService for SKILL_LEVEL_EVAL
    MemoryModule, // Provides MemoryService for context retrieval
  ],
  providers: [SystemPromptBuilderService, SkillTrackerService],
  exports: [SystemPromptBuilderService, SkillTrackerService],
})
export class PersonalizationModule {}
