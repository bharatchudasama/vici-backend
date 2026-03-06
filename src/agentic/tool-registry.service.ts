import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { DiscoveryService, MetadataScanner } from '@nestjs/core';
import { LlmRouterService } from '../llm/llm-router.service.js';
import { SupabaseService } from '../supabase/supabase.service.js';
import { SearchToolsTool } from './tools/registry/search-tools.tool.js';
import { UseToolTool } from './tools/registry/use-tool.tool.js';
import {
  AGENT_TOOL_PROVIDER_KEY,
  tagTool,
  type IAgentToolProvider,
} from './tools/agent-tool.decorator.js';
import {
  wrapToolParamNormalization,
  wrapToolWithPermissionGuard,
  wrapToolWithGuardrail,
  wrapToolWithBeforeCallHook,
  wrapToolWithResultTruncation,
  wrapToolWithAbortSignal,
  applyToolPolicyPipeline,
} from './tool-pipeline/index.js';
import {
  createLoopDetector,
  type ToolRecorder,
} from './tool-pipeline/tool-before-call-hook.js';
import { buildPendingApproval } from './tool-pipeline/tool-guardrail.js';
import type { AgentTool } from './tools/agent-tool.types.js';
import type {
  AgenticPermissions,
  AgentContext,
  AgentSessionRow,
  ToolCallHistoryEntry,
  PendingApprovalRequest,
} from './interfaces/agentic.interface.js';

@Injectable()
export class ToolRegistryService implements OnModuleInit {
  private readonly logger = new Logger(ToolRegistryService.name);
  /** All discovered tool instances (unwrapped) */
  private rawTools: AgentTool[] = [];

  constructor(
    private readonly discovery: DiscoveryService,
    private readonly metadataScanner: MetadataScanner,
    private readonly llm: LlmRouterService,
    private readonly supabase: SupabaseService,
    private readonly searchToolsTool: SearchToolsTool,
    private readonly useToolTool: UseToolTool,
  ) {}

  onModuleInit(): void {
    this.discoverTools();
    // Wire use_tool lookup so it can call registry tools
    const toolMap = new Map<string, AgentTool>(
      this.rawTools.map((t) => [t.name, t]),
    );
    this.useToolTool.setToolLookup((name) => toolMap.get(name));
    // Seed built-in tools to DB (fire-and-forget)
    void this.seedBuiltInTools();
  }

  /**
   * Scan all NestJS providers for @AgentToolProvider() decorated classes.
   * Calls getTools() on each to collect AgentTool instances.
   * Same pattern as openclaw's jiti plugin scanning, adapted for NestJS DI.
   */
  private discoverTools(): void {
    void this.metadataScanner; // ensure import used
    const providers = this.discovery.getProviders();

    for (const wrapper of providers) {
      const { metatype, instance } = wrapper;
      if (!metatype || !instance) continue;

      const meta = Reflect.getMetadata(AGENT_TOOL_PROVIDER_KEY, metatype);
      if (!meta) continue;

      const provider = instance as IAgentToolProvider;
      if (typeof provider.getTools !== 'function') continue;

      try {
        const tools = provider.getTools();
        for (const tool of tools) {
          tagTool(tool, meta);
          this.rawTools.push(tool);
        }
        this.logger.log(
          `Discovered ${tools.length} tool(s) from ${metatype.name}`,
        );
      } catch (err) {
        this.logger.error(`Failed to get tools from ${metatype.name}`, err);
      }
    }

    // Add meta-tools (not discovered via decorator since they don't use @AgentToolProvider)
    this.rawTools.push(this.searchToolsTool.getTool());
    this.rawTools.push(this.useToolTool.getTool());

    this.logger.log(`Total tools discovered: ${this.rawTools.length}`);
  }

  /**
   * Assemble + wrap tools for a specific agent run.
   * Same as openclaw's createOpenClawCodingTools() final assembly.
   *
   * Wrapping order (same as openclaw):
   *   1. wrapToolParamNormalization
   *   2. wrapToolWithPermissionGuard
   *   3. wrapToolWithGuardrail (non-reversible suspension)
   *   4. wrapToolWithBeforeCallHook (loop detection + recording)
   *   5. wrapToolWithResultTruncation
   *   6. wrapToolWithAbortSignal
   */
  assembleToolsForRun(
    permissions: AgenticPermissions,
    session: AgentSessionRow,
    onNonReversible: (pending: PendingApprovalRequest) => Promise<void>,
    signal?: AbortSignal,
  ): AgentTool[] {
    // Include meta-tools in the raw set
    const allRaw = [...this.rawTools];

    // Layer 1-3: policy filter
    const filtered = applyToolPolicyPipeline(allRaw, permissions);

    // Create shared loop detector (backed by session's tool_call_history array)
    const history: ToolCallHistoryEntry[] = session.tool_call_history ?? [];
    const loopDetector = createLoopDetector(history);

    // Supabase call recorder for quality metrics
    const recorder = this.createRecorder();

    return filtered.map((tool) =>
      wrapToolWithAbortSignal(
        wrapToolWithResultTruncation(
          wrapToolWithBeforeCallHook(
            wrapToolWithGuardrail(
              wrapToolWithPermissionGuard(
                wrapToolParamNormalization(tool),
                permissions,
              ),
              async (t, params, toolCallId, context: AgentContext) => {
                const pending = buildPendingApproval(
                  t,
                  params,
                  toolCallId,
                  context.sessionId,
                );
                await onNonReversible(pending);
              },
            ),
            { loopDetector, recorder },
          ),
          8000,
        ),
        signal,
      ),
    );
  }

  /** Get all raw tool names (for /tools endpoint) */
  getToolNames(): string[] {
    return this.rawTools.map((t) => t.name);
  }

  /** Execute a raw (unwrapped) tool by name — used by resume() to run approved tools directly. */
  async executeRawTool(
    name: string,
    toolCallId: string,
    params: Record<string, unknown>,
    context: import('./interfaces/agentic.interface.js').AgentContext,
  ): Promise<import('./tools/agent-tool.types.js').AgentToolResult> {
    const tool = this.rawTools.find((t) => t.name === name);
    if (!tool) {
      return {
        content: [{ type: 'text' as const, text: `Tool not found: ${name}` }],
        isError: true,
      };
    }
    return tool.execute(toolCallId, params, context, undefined);
  }

  /** Get tool info for listing */
  getToolInfoList(): Array<{
    name: string;
    description: string;
    riskTier: number;
    requiresPermission?: string;
  }> {
    return this.rawTools.map((t) => ({
      name: t.name,
      description: t.description,
      riskTier: t.riskTier,
      requiresPermission: t.requiresPermission,
    }));
  }

  /**
   * Semantic search over tool_registry using pgvector.
   * Falls back to keyword filter if embedding or DB call fails.
   */
  async searchTools(
    query: string,
    limit = 8,
  ): Promise<
    Array<{
      name: string;
      description: string;
      riskTier: number;
      similarity: number;
    }>
  > {
    try {
      const embedding = await this.llm.embed(query);
      const { data, error } = await this.supabase.admin.rpc('match_tools', {
        query_embedding: embedding,
        match_count: limit,
        threshold: 0.2,
      });
      if (error) throw new Error(error.message);
      const rows = (data ?? []) as Array<{
        tool_name: string;
        description: string;
        is_reversible: boolean;
        similarity: number;
      }>;
      // Enrich with in-memory riskTier (DB stores is_reversible as bool, not numeric tier)
      return rows.map((r) => {
        const inMem = this.rawTools.find((t) => t.name === r.tool_name);
        return {
          name: r.tool_name,
          description: r.description,
          riskTier: inMem?.riskTier ?? (r.is_reversible ? 0 : 2),
          similarity: r.similarity,
        };
      });
    } catch (err) {
      this.logger.warn(
        `searchTools embedding failed, falling back to keyword: ${(err as Error).message}`,
      );
      // Keyword fallback
      const q = query.toLowerCase();
      return this.rawTools
        .filter(
          (t) =>
            t.name.toLowerCase().includes(q) ||
            t.description.toLowerCase().includes(q),
        )
        .slice(0, limit)
        .map((t) => ({
          name: t.name,
          description: t.description,
          riskTier: t.riskTier,
          similarity: 0,
        }));
    }
  }

  /** Seed all raw tools to DB with embeddings (upsert). */
  private async seedBuiltInTools(): Promise<void> {
    this.logger.log('Seeding built-in tools to tool_registry…');
    let seeded = 0;

    for (const tool of this.rawTools) {
      try {
        const embeddingText = `${tool.name}\n${tool.description}`;
        const embedding = await this.llm.embed(embeddingText);

        await this.supabase.admin.from('tool_registry').upsert(
          {
            tool_name: tool.name,
            description: tool.description,
            input_schema: tool.inputSchema as unknown as Record<
              string,
              unknown
            >,
            execution_type: 'builtin',
            is_reversible: tool.riskTier < 2,
            requires_permission: tool.requiresPermission ?? null,
            embedding,
            is_active: true,
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'tool_name' },
        );

        seeded++;
      } catch (err) {
        this.logger.warn(
          `Failed to seed tool "${tool.name}": ${(err as Error).message}`,
        );
      }
    }

    this.logger.log(
      `Seeded ${seeded}/${this.rawTools.length} tools to tool_registry`,
    );
  }

  private createRecorder(): ToolRecorder {
    const supabase = this.supabase;
    const logger = this.logger;
    return {
      recordCall(_toolName: string, _params: Record<string, unknown>): void {
        // No-op in-memory; history is in loop detector
      },
      recordOutcome(toolName: string, success: boolean): void {
        supabase.admin
          .rpc('record_tool_used', {
            p_name: toolName,
            p_success: success,
          })
          .then(
            () => {},
            (err: unknown) => {
              logger.warn(`record_tool_used failed: ${(err as Error).message}`);
            },
          );
      },
    };
  }
}
