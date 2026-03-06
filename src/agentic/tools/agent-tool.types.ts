import type {
  AgentArtifact,
  AgentContext,
} from '../interfaces/agentic.interface.js';

/**
 * Risk tiers for the 4-tier approval layer.
 *
 * 0 — Informational: read, search, analyze → auto-execute silently
 * 1 — Reversible action: write file, create doc → auto-execute + audit log
 * 2 — External side-effect: send email, post to API → stage + auto-approve after delay (or explicit)
 * 3 — Financial/legal/destructive → always require explicit user approval
 */
export type RiskTier = 0 | 1 | 2 | 3;

/**
 * AgentTool — the core tool interface, adapted from openclaw's AgentTool shape.
 * Every tool the agent can call must implement this interface.
 */
export interface AgentTool {
  name: string;
  description: string;
  inputSchema: {
    type: 'object';
    properties: Record<string, unknown>;
    required?: string[];
  };
  /**
   * 4-tier risk model (replaces binary isReversible).
   * riskTier >= 2 triggers the approval guardrail.
   */
  riskTier: RiskTier;
  /** If set, user must have this permission flag enabled */
  requiresPermission?: string;
  execute: (
    toolCallId: string,
    params: Record<string, unknown>,
    context: AgentContext,
    signal?: AbortSignal,
  ) => Promise<AgentToolResult>;
}

/**
 * AgentToolResult — what a tool returns to the agent loop.
 */
export interface AgentToolResult {
  content: Array<
    | { type: 'text'; text: string }
    | { type: 'image'; data: string; mimeType: string }
  >;
  isError?: boolean;
  details?: unknown;
  artifact?: AgentArtifact;
  /** If set, critic should verify this artifact against intent before continuing */
  needsCriticCheck?: boolean;
}

/** Helper: simple text result */
export function textResult(text: string): AgentToolResult {
  return { content: [{ type: 'text', text }] };
}

/** Helper: error result */
export function errorResult(
  message: string,
  details?: unknown,
): AgentToolResult {
  return {
    content: [{ type: 'text', text: `Error: ${message}` }],
    isError: true,
    details,
  };
}

/** Helper: artifact result (triggers critic check) */
export function artifactResult(
  artifact: AgentArtifact,
  summary: string,
): AgentToolResult {
  return {
    content: [{ type: 'text', text: summary }],
    artifact,
    needsCriticCheck: true,
  };
}

/** Anthropic tool_use API shape */
export interface AnthropicToolDef {
  name: string;
  description: string;
  input_schema: {
    type: 'object';
    properties: Record<string, unknown>;
    required?: string[];
  };
}

/** Convert AgentTool[] → Anthropic API tool definitions */
export function toAnthropicTools(tools: AgentTool[]): AnthropicToolDef[] {
  return tools.map((t) => ({
    name: t.name,
    description: t.description,
    input_schema: t.inputSchema,
  }));
}
