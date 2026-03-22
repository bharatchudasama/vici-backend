import { LlmTaskType } from '../llm-task-type.enum.js';

// ── Tier 4: Agentic tool-use types ──────────────────────────────────────────

/** Anthropic tool definition (schema for one callable tool). */
export interface ToolDefinition {
  name: string;
  description: string;
  input_schema: {
    type: 'object';
    properties: Record<string, unknown>;
    required?: string[];
  };
}

/** Outbound message in an agentic multi-turn conversation. */
export interface AgenticMessage {
  role: 'user' | 'assistant';
  /** Text content OR an array of tool-use/tool-result content blocks. */
  content: string | AssistantContentBlock[];
}

/** A single tool-use request from the LLM. */
export interface AgenticToolCall {
  id: string;
  name: string;
  input: Record<string, unknown>;
}

/** A single content block in an assistant message (for multi-turn tool-use). */
export interface AssistantContentBlock {
  type: 'tool_use' | 'tool_result' | 'text';
  id?: string;
  name?: string;
  input?: Record<string, unknown>;
  tool_use_id?: string;
  content?: string;
  text?: string;
}

/** Result of a single step in the agentic multi-turn loop. */
export interface AgenticStepResult {
  /** 'tool_use' means the model wants to call tools. 'end_turn' means it's done. */
  stop_reason: 'tool_use' | 'end_turn' | 'max_tokens';
  /** Populated when stop_reason === 'end_turn' */
  text?: string;
  /** Populated when stop_reason === 'tool_use' */
  tool_calls?: AgenticToolCall[];
  /** Content blocks to append to the conversation messages array. */
  assistant_content: AssistantContentBlock[];
  input_tokens: number;
  output_tokens: number;
}

/** Full agentic completion request for Tier 4 tasks. */
export interface AgenticCompletionRequest {
  systemPrompt: string;
  messages: AgenticMessage[];
  tools: ToolDefinition[];
  maxTokens?: number;
}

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
  /**
   * When true, sets response_format: {type:'json_object'} on OpenAI calls.
   * Guarantees the response is valid JSON — eliminates markdown-fence wrapping.
   * No-op for Anthropic (Anthropic doesn't support this parameter).
   */
  jsonMode?: boolean;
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
  maxTokens?: number;
}

/** Internal routing config resolved by LlmRouterService. */
export interface LlmModelConfig {
  provider: 'openai' | 'anthropic';
  model: string;
}
