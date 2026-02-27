import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Anthropic from '@anthropic-ai/sdk';
import OpenAI from 'openai';
import { LlmTaskType } from './llm-task-type.enum.js';
import type {
  LlmCompletionRequest,
  LlmModelConfig,
  LlmStreamRequest,
} from './interfaces/llm-request.interface.js';

// ── Model identifiers (locked in architecture) ────────────────────────────
const OPENAI_CHAT_MODEL = 'gpt-4o-mini'; // Tier 1 & 2
// TODO(prod): switch back to 'claude-sonnet-4-5' before launch
const ANTHROPIC_CHAT_MODEL = 'claude-haiku-4-5-20251001'; // Tier 3 & 4 (Haiku for testing)
const OPENAI_EMBEDDING_MODEL = 'text-embedding-3-small'; // Embeddings

// ── Routing sets ─────────────────────────────────────────────────────────
const OPENAI_TASK_TYPES = new Set<LlmTaskType>([
  LlmTaskType.MEMORY_DENSITY_GATE,
  LlmTaskType.INTENT_CLASSIFY,
  LlmTaskType.NUDGE_TEXT,
  LlmTaskType.SKILL_LEVEL_EVAL,
  LlmTaskType.MILESTONE_PRIORITY_RANK,
  LlmTaskType.TAG_EXTRACTION,
  LlmTaskType.CHAT_RESPONSE,
  LlmTaskType.MEMORY_SYNTHESIS,
  LlmTaskType.INSIGHT_GENERATION,
  LlmTaskType.EMAIL_DRAFT,
  LlmTaskType.DAILY_SCHEDULE,
  LlmTaskType.CHAT_ASSIST, // Tier 2: VICI in-chat contextual assistant (OpenAI streaming)
  LlmTaskType.TASK_BREAKDOWN, // Tier 2: milestone → tasks + habits for intraweek planning
]);

const ANTHROPIC_TASK_TYPES = new Set<LlmTaskType>([
  LlmTaskType.GOAL_BREAKDOWN,
  LlmTaskType.PLAN_RESHUFFLE,
  LlmTaskType.GROWTH_SCORE_QUALITY,
  LlmTaskType.AGENTIC_EMAIL,
  LlmTaskType.AGENTIC_DOCUMENT,
  LlmTaskType.AGENTIC_RESEARCH,
]);

/**
 * LlmRouterService — the single gateway for all LLM calls.
 *
 * RULE: Feature modules MUST inject this service and MUST NOT import
 *       @anthropic-ai/sdk or openai directly.
 */
@Injectable()
export class LlmRouterService {
  private readonly logger = new Logger(LlmRouterService.name);
  private readonly openai: OpenAI;
  private readonly anthropic: Anthropic;

  constructor(private readonly config: ConfigService) {
    this.openai = new OpenAI({
      apiKey: this.config.getOrThrow<string>('OPENAI_API_KEY'),
    });
    this.anthropic = new Anthropic({
      apiKey: this.config.getOrThrow<string>('ANTHROPIC_API_KEY'),
    });
  }

  /**
   * Standard (non-streaming) completion.
   * Use for Tier 1, 2, and 4 tasks.
   */
  async complete(request: LlmCompletionRequest): Promise<string> {
    const modelCfg = this.resolveModel(request.taskType);
    this.logger.debug(
      `[complete] taskType=${request.taskType} → ${modelCfg.provider}/${modelCfg.model}`,
    );

    if (modelCfg.provider === 'openai') {
      return this.openaiComplete(request, modelCfg.model);
    }
    return this.anthropicComplete(request, modelCfg.model);
  }

  /**
   * Streaming completion via AsyncGenerator.
   * Use for Tier 3 tasks (GOAL_BREAKDOWN, PLAN_RESHUFFLE, GROWTH_SCORE_QUALITY).
   * Wire into a NestJS SSE endpoint so the client receives live tokens.
   */
  async *stream(
    request: LlmStreamRequest,
  ): AsyncGenerator<string, void, unknown> {
    const modelCfg = this.resolveModel(request.taskType);
    this.logger.debug(
      `[stream] taskType=${request.taskType} → ${modelCfg.provider}/${modelCfg.model}`,
    );

    if (modelCfg.provider === 'anthropic') {
      yield* this.anthropicStream(request, modelCfg.model);
      return;
    }
    yield* this.openaiStream(request, modelCfg.model);
  }

  /**
   * Embeddings — always via OpenAI text-embedding-3-small.
   * Used for memory retrieval and community similarity matching.
   */
  async embed(text: string): Promise<number[]> {
    this.logger.debug(`[embed] model=${OPENAI_EMBEDDING_MODEL}`);
    const response = await this.openai.embeddings.create({
      model: OPENAI_EMBEDDING_MODEL,
      input: text,
    });
    return response.data[0]?.embedding ?? [];
  }

  /**
   * Memory Density Gate — Tier 1 (max_tokens:1).
   * Returns true if the message contains goals/preferences/constraints worth
   * persisting in Mem0. Returns false for small talk ("hi", "ok", "thanks").
   */
  async densityGate(userMessage: string): Promise<boolean> {
    this.logger.debug(`[densityGate] evaluating memory density`);
    const response = await this.openai.chat.completions.create({
      model: OPENAI_CHAT_MODEL,
      max_tokens: 1,
      messages: [
        {
          role: 'system',
          content:
            'You are a memory density filter. Output exactly "1" if the user message contains goals, preferences, constraints, facts, or decisions worth remembering long-term. Output exactly "0" for small talk, greetings, acknowledgements, or low-information content.',
        },
        { role: 'user', content: userMessage },
      ],
    });
    const output = response.choices[0]?.message?.content?.trim();
    return output === '1';
  }

  // ── Private helpers ──────────────────────────────────────────────────────

  private async openaiComplete(
    request: LlmCompletionRequest,
    model: string,
  ): Promise<string> {
    const response = await this.openai.chat.completions.create({
      model,
      max_tokens: request.maxTokens ?? 2048,
      messages: [
        ...(request.systemPrompt
          ? [{ role: 'system' as const, content: request.systemPrompt }]
          : []),
        { role: 'user' as const, content: request.userMessage },
      ],
    });
    return response.choices[0]?.message?.content ?? '';
  }

  private async anthropicComplete(
    request: LlmCompletionRequest,
    model: string,
  ): Promise<string> {
    const response = await this.anthropic.messages.create({
      model,
      max_tokens: request.maxTokens ?? 2048,
      ...(request.systemPrompt ? { system: request.systemPrompt } : {}),
      messages: [{ role: 'user', content: request.userMessage }],
    });
    const block = response.content[0];
    return block?.type === 'text' ? block.text : '';
  }

  private async *anthropicStream(
    request: LlmStreamRequest,
    model: string,
  ): AsyncGenerator<string, void, unknown> {
    const stream = this.anthropic.messages.stream({
      model,
      max_tokens: 4096,
      ...(request.systemPrompt ? { system: request.systemPrompt } : {}),
      messages: [{ role: 'user', content: request.userMessage }],
    });
    for await (const event of stream) {
      if (
        event.type === 'content_block_delta' &&
        event.delta.type === 'text_delta'
      ) {
        yield event.delta.text;
      }
    }
  }

  private async *openaiStream(
    request: LlmStreamRequest,
    model: string,
  ): AsyncGenerator<string, void, unknown> {
    const stream = await this.openai.chat.completions.create({
      model,
      stream: true,
      messages: [
        ...(request.systemPrompt
          ? [{ role: 'system' as const, content: request.systemPrompt }]
          : []),
        { role: 'user' as const, content: request.userMessage },
      ],
    });
    for await (const chunk of stream) {
      const delta = chunk.choices[0]?.delta?.content;
      if (delta) yield delta;
    }
  }

  private resolveModel(taskType: LlmTaskType): LlmModelConfig {
    if (OPENAI_TASK_TYPES.has(taskType)) {
      return { provider: 'openai', model: OPENAI_CHAT_MODEL };
    }
    if (ANTHROPIC_TASK_TYPES.has(taskType)) {
      return { provider: 'anthropic', model: ANTHROPIC_CHAT_MODEL };
    }
    throw new Error(
      `LlmRouterService: no routing rule for task type "${taskType}"`,
    );
  }
}
