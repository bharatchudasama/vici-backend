import { LlmTaskType } from '../llm-task-type.enum.js';

/**
 * Standard (non-streaming) LLM completion request.
 * Used for Tier 1, 2, and 4 tasks.
 */
export interface LlmCompletionRequest {
  taskType: LlmTaskType;
  userMessage: string;
  systemPrompt?: string;
  /** Defaults to 2048. Use 1 for density-gating prompts. */
  maxTokens?: number;
}

/**
 * Streaming LLM request.
 * Reserved for Tier 3 tasks (GOAL_BREAKDOWN, PLAN_RESHUFFLE, GROWTH_SCORE_QUALITY).
 * Must be consumed via SSE on the controller layer.
 */
export interface LlmStreamRequest {
  taskType: LlmTaskType;
  userMessage: string;
  systemPrompt?: string;
}

/** Internal routing config resolved by LlmRouterService. */
export interface LlmModelConfig {
  provider: 'openai' | 'anthropic';
  model: string;
}
