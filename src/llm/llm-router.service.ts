import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Anthropic from '@anthropic-ai/sdk';
import OpenAI from 'openai';
import { LlmTaskType } from './llm-task-type.enum.js';
import type {
  LlmCompletionRequest,
  LlmModelConfig,
  LlmStreamRequest,
  AgenticCompletionRequest,
  AgenticStepResult,
  AssistantContentBlock,
} from './interfaces/llm-request.interface.js';

// ── Model identifiers (locked in architecture) ────────────────────────────
const OPENAI_CHAT_MODEL = 'gpt-4o-mini'; // Tier 1 & 2
const OPENAI_QUALITY_MODEL = 'gpt-4o'; // Tier 3: complex reasoning (goal breakdown, reshuffle)
const OPENAI_REASONING_MODEL = 'o4-mini'; // Planning + code reasoning
const OPENAI_VISION_MODEL = 'gpt-4o'; // Vision: image/plot analysis
const ANTHROPIC_CHAT_MODEL = 'claude-haiku-4-5-20251001'; // kept for fallback reference only
const OPENAI_EMBEDDING_MODEL = 'text-embedding-3-small'; // Embeddings

// ── Agentic step routing ─────────────────────────────────────────────────
// 'openai' uses gpt-4o-mini with OpenAI tool_calls format.
// 'anthropic' uses claude-haiku with Anthropic tool_use format.
const AGENTIC_PROVIDER: 'openai' | 'anthropic' = 'openai';

// ── Routing sets ─────────────────────────────────────────────────────────
const OPENAI_TASK_TYPES = new Set<LlmTaskType>([
  LlmTaskType.MEMORY_DENSITY_GATE,
  LlmTaskType.INTENT_CLASSIFY,
  LlmTaskType.TASK_CLASSIFY,
  LlmTaskType.CAPTURE_CLASSIFY,
  LlmTaskType.NUDGE_TEXT,
  LlmTaskType.SKILL_LEVEL_EVAL,
  LlmTaskType.MILESTONE_PRIORITY_RANK,
  LlmTaskType.TAG_EXTRACTION,
  LlmTaskType.CHAT_RESPONSE,
  LlmTaskType.MEMORY_SYNTHESIS,
  LlmTaskType.INSIGHT_GENERATION,
  LlmTaskType.EMAIL_DRAFT,
  LlmTaskType.DAILY_SCHEDULE,
  LlmTaskType.CHAT_ASSIST,
  LlmTaskType.TASK_BREAKDOWN,
  // Agentic planning — fast structured outputs
  LlmTaskType.INTENT_PARSE,
  LlmTaskType.CRITIC_CHECK,
  LlmTaskType.DISCOVERY_QUERY,
  LlmTaskType.PLAYBOOK_GENERATE,
  LlmTaskType.EXECUTION_REPORT,
  // Formerly Anthropic Tier 3 (simple evals) — gpt-4o-mini is sufficient
  LlmTaskType.GROWTH_SCORE_QUALITY,
  LlmTaskType.AGENTIC_EMAIL,
  LlmTaskType.AGENTIC_DOCUMENT,
  LlmTaskType.AGENTIC_RESEARCH,
  // Phase 5: behavioral pattern synthesis
  LlmTaskType.BEHAVIORAL_SYNTHESIS,
]);

// gpt-4o: complex reasoning tasks that need quality output (streaming)
const GPT4O_TASK_TYPES = new Set<LlmTaskType>([
  LlmTaskType.GOAL_BREAKDOWN,   // multi-phase goal planning — quality matters
  LlmTaskType.PLAN_RESHUFFLE,   // adaptive replanning — quality matters
]);

// o4-mini: planning & code-heavy tasks requiring deep reasoning
const O4_MINI_TASK_TYPES = new Set<LlmTaskType>([
  LlmTaskType.GRAPH_PLAN,
  LlmTaskType.AGENT_PROMPT_PLAN,
]);

// Anthropic no longer used — kept empty so existing code paths compile
const ANTHROPIC_TASK_TYPES = new Set<LlmTaskType>();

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
    // Anthropic is no longer used for production routing.
    // Client is initialised with a dummy key when ANTHROPIC_API_KEY is absent
    // so existing code paths that reference this.anthropic still compile.
    this.anthropic = new Anthropic({
      apiKey: this.config.get<string>('ANTHROPIC_API_KEY') ?? 'not-configured',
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

  /**
   * Vision: analyze an image (chart, plot, photo) using GPT-4o.
   * Used by the analyze_image agent tool to interpret plots before report writing.
   *
   * @param imageUrl  Public or signed URL of the image
   * @param question  Optional specific question (defaults to full description + insight extraction)
   */
  async analyzeImage(imageUrl: string, question?: string): Promise<string> {
    this.logger.debug(`[analyzeImage] url=${imageUrl.slice(0, 80)}`);
    const prompt =
      question ??
      'Describe this image in detail. If it is a chart or plot: state the chart type, ' +
        'what the axes/labels mean, key trends, peaks, distributions, outliers, class imbalances, ' +
        'or performance metrics visible. What conclusions can be drawn from it? ' +
        'Be specific with numbers you can read from the chart.';
    const response = await this.openai.chat.completions.create({
      model: OPENAI_VISION_MODEL,
      max_tokens: 1024,
      messages: [
        {
          role: 'user',
          content: [
            { type: 'image_url', image_url: { url: imageUrl, detail: 'high' } },
            { type: 'text', text: prompt },
          ],
        },
      ],
    });
    return response.choices[0]?.message?.content ?? 'Could not analyze image.';
  }

  /**
   * Single step of a Tier 4 agentic multi-turn tool-use conversation.
   *
   * ProactiveService manages the outer loop. This method keeps ALL Anthropic
   * SDK usage inside LlmRouterService per architecture rules.
   *
   * @param request - Current messages, tool definitions, and system prompt
   * @returns Structured step result (text OR tool call requests)
   */
  async completeAgenticStep(
    request: AgenticCompletionRequest,
  ): Promise<AgenticStepResult> {
    this.logger.debug(
      `[completeAgenticStep] provider=${AGENTIC_PROVIDER} messages=${request.messages.length} tools=${request.tools.length}`,
    );

    if (AGENTIC_PROVIDER === 'openai') {
      return this.openaiAgenticStep(request);
    }
    return this.anthropicAgenticStep(request);
  }

  // ── Private: Anthropic agentic step ─────────────────────────────────────────

  private async anthropicAgenticStep(
    request: AgenticCompletionRequest,
  ): Promise<AgenticStepResult> {
    const response = await this.anthropic.messages.create({
      model: ANTHROPIC_CHAT_MODEL,
      max_tokens: request.maxTokens ?? 4096,
      system: request.systemPrompt,

      messages: request.messages as any,

      tools: request.tools as any,
    });

    const inputTokens = response.usage?.input_tokens ?? 0;
    const outputTokens = response.usage?.output_tokens ?? 0;

    const assistantContent: AssistantContentBlock[] = response.content.map(
      (block) => {
        if (block.type === 'text')
          return { type: 'text' as const, text: block.text };
        if (block.type === 'tool_use') {
          return {
            type: 'tool_use' as const,
            id: block.id,
            name: block.name,
            input: block.input as Record<string, unknown>,
          };
        }
        return { type: 'text' as const };
      },
    );

    if (response.stop_reason === 'tool_use') {
      const toolCalls = response.content
        .filter((b) => b.type === 'tool_use')
        .map((b) => ({
          id: (
            b as { type: 'tool_use'; id: string; name: string; input: unknown }
          ).id,
          name: (
            b as { type: 'tool_use'; id: string; name: string; input: unknown }
          ).name,
          input: (
            b as { type: 'tool_use'; id: string; name: string; input: unknown }
          ).input as Record<string, unknown>,
        }));
      return {
        stop_reason: 'tool_use',
        tool_calls: toolCalls,
        assistant_content: assistantContent,
        input_tokens: inputTokens,
        output_tokens: outputTokens,
      };
    }

    const textBlock = response.content.find((b) => b.type === 'text');
    const text = textBlock?.type === 'text' ? textBlock.text : '';
    return {
      stop_reason:
        response.stop_reason === 'max_tokens' ? 'max_tokens' : 'end_turn',
      text,
      assistant_content: assistantContent,
      input_tokens: inputTokens,
      output_tokens: outputTokens,
    };
  }

  // ── Private: OpenAI agentic step ─────────────────────────────────────────────
  //
  // Converts Anthropic message format ↔ OpenAI message format transparently.
  // Messages are stored in Anthropic format in DB; conversion is in-flight only.

  private async openaiAgenticStep(
    request: AgenticCompletionRequest,
  ): Promise<AgenticStepResult> {
    // 1. Convert Anthropic tool definitions → OpenAI function tools
    const openaiTools = request.tools.map((t) => ({
      type: 'function' as const,
      function: {
        name: t.name,
        description: t.description,
        parameters: t.input_schema,
      },
    }));

    // 2. Convert Anthropic messages → OpenAI messages
    const openaiMessages: OpenAI.Chat.ChatCompletionMessageParam[] = [];
    if (request.systemPrompt) {
      openaiMessages.push({ role: 'system', content: request.systemPrompt });
    }

    for (const msg of request.messages) {
      if (msg.role === 'user') {
        if (typeof msg.content === 'string') {
          openaiMessages.push({ role: 'user', content: msg.content });
        } else {
          // Tool result blocks → individual OpenAI tool messages
          const blocks = msg.content;
          for (const block of blocks) {
            if (block.type === 'tool_result') {
              const text = Array.isArray(block.content)
                ? (block.content as Array<{ text?: string }>)
                    .map((c) => c.text ?? '')
                    .join('\n')
                : typeof block.content === 'string'
                  ? block.content
                  : '';
              openaiMessages.push({
                role: 'tool',
                tool_call_id: block.tool_use_id ?? block.id ?? 'unknown',
                content: text,
              });
            } else if (block.type === 'text' && block.text) {
              openaiMessages.push({ role: 'user', content: block.text });
            }
          }
        }
      } else if (msg.role === 'assistant') {
        const rawContent = msg.content;
        const blocks: AssistantContentBlock[] = typeof rawContent === 'string'
          ? [{ type: 'text', text: rawContent }]
          : (rawContent as AssistantContentBlock[]);
        const textParts = blocks
          .filter((b) => b.type === 'text' && b.text)
          .map((b) => b.text ?? '')
          .join('');
        const toolUseBlocks = blocks.filter(
          (b) => b.type === 'tool_use',
        ) as Array<{
          type: 'tool_use';
          id: string;
          name: string;
          input: Record<string, unknown>;
        }>;

        if (toolUseBlocks.length > 0) {
          openaiMessages.push({
            role: 'assistant',
            content: textParts || null,
            tool_calls: toolUseBlocks.map((b) => ({
              id: b.id,
              type: 'function' as const,
              function: { name: b.name, arguments: JSON.stringify(b.input) },
            })),
          });
        } else {
          openaiMessages.push({ role: 'assistant', content: textParts });
        }
      }
    }

    // 3. Call OpenAI
    const response = await this.openai.chat.completions.create({
      model: OPENAI_CHAT_MODEL,
      max_tokens: request.maxTokens ?? 4096,
      messages: openaiMessages,
      ...(openaiTools.length > 0
        ? { tools: openaiTools, tool_choice: 'auto' as const }
        : {}),
    });

    const choice = response.choices[0];
    if (!choice) throw new Error('OpenAI returned no choices for agentic step');

    const inputTokens = response.usage?.prompt_tokens ?? 0;
    const outputTokens = response.usage?.completion_tokens ?? 0;

    // 4. Convert OpenAI response → Anthropic-format AssistantContentBlock[] (for DB storage)
    const assistantContent: AssistantContentBlock[] = [];
    if (choice.message.content) {
      assistantContent.push({ type: 'text', text: choice.message.content });
    }
    if (choice.message.tool_calls) {
      for (const tc of choice.message.tool_calls) {
        const fn = (tc as any).function as
          | { name: string; arguments: string }
          | undefined;
        if (!fn) continue;
        let input: Record<string, unknown> = {};
        try {
          input = JSON.parse(fn.arguments) as Record<string, unknown>;
        } catch {
          /* ignore */
        }
        assistantContent.push({
          type: 'tool_use',
          id: tc.id,
          name: fn.name,
          input,
        });
      }
    }

    // 5. Build result
    if (choice.finish_reason === 'tool_calls') {
      const toolCalls = (choice.message.tool_calls ?? []).map((tc) => {
        const fn = (tc as any).function as
          | { name: string; arguments: string }
          | undefined;
        let input: Record<string, unknown> = {};
        try {
          input = JSON.parse(fn?.arguments ?? '{}') as Record<string, unknown>;
        } catch {
          /* ignore */
        }
        return { id: tc.id, name: fn?.name ?? 'unknown', input };
      });
      return {
        stop_reason: 'tool_use',
        tool_calls: toolCalls,
        assistant_content: assistantContent,
        input_tokens: inputTokens,
        output_tokens: outputTokens,
      };
    }

    const text = choice.message.content ?? '';
    return {
      stop_reason:
        choice.finish_reason === 'length' ? 'max_tokens' : 'end_turn',
      text,
      assistant_content: assistantContent,
      input_tokens: inputTokens,
      output_tokens: outputTokens,
    };
  }

  // ── Private helpers ──────────────────────────────────────────────────────

  private async openaiComplete(
    request: LlmCompletionRequest,
    model: string,
  ): Promise<string> {
    // o4-mini (reasoning model) uses max_completion_tokens, not max_tokens
    const isReasoning = model === OPENAI_REASONING_MODEL;
    const response = await this.openai.chat.completions.create({
      model,
      ...(isReasoning
        ? { max_completion_tokens: request.maxTokens ?? 4096 }
        : { max_tokens: request.maxTokens ?? 2048 }),
      // json_object response_format not supported on reasoning models — use text
      ...(!isReasoning && request.jsonMode
        ? { response_format: { type: 'json_object' as const } }
        : {}),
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
      max_tokens: request.maxTokens ?? 4096,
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
      max_tokens: request.maxTokens ?? 4096,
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
    if (O4_MINI_TASK_TYPES.has(taskType)) {
      return { provider: 'openai', model: OPENAI_REASONING_MODEL };
    }
    if (GPT4O_TASK_TYPES.has(taskType)) {
      return { provider: 'openai', model: OPENAI_QUALITY_MODEL };
    }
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
