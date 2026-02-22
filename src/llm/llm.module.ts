import { Module } from '@nestjs/common';
import { LlmRouterService } from './llm-router.service.js';

/**
 * LlmModule — exports LlmRouterService as the single LLM gateway.
 *
 * Import this module into any feature module that needs LLM capabilities.
 * Feature modules MUST use LlmRouterService; they MUST NOT import
 * @anthropic-ai/sdk or openai directly.
 */
@Module({
  providers: [LlmRouterService],
  exports: [LlmRouterService],
})
export class LlmModule {}
