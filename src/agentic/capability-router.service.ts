import { Injectable, Logger } from '@nestjs/common';
import { LlmRouterService } from '../llm/llm-router.service.js';
import { SupabaseService } from '../supabase/supabase.service.js';
import type { RouteDecision } from './interfaces/agentic.interface.js';

// Thresholds
const BUILTIN_THRESHOLD = 0.7; // > 0.70 → use builtin/registry tool directly
const DISCOVERY_THRESHOLD = 0.4; // 0.40–0.70 → run discovery engine
// < 0.40 → fallback_llm

@Injectable()
export class CapabilityRouterService {
  private readonly logger = new Logger(CapabilityRouterService.name);

  constructor(
    private readonly llm: LlmRouterService,
    private readonly supabase: SupabaseService,
  ) {}

  /**
   * Route a capability requirement to the best execution strategy.
   *
   * Pipeline:
   * 1. Embed the capability query
   * 2. Search capability_wins cache (recent successful resolutions)
   * 3. Search tool_registry (semantic + quality score)
   * 4. Apply threshold decision:
   *    > 0.70 → builtin/registry tool
   *    0.40–0.70 → discovery engine needed
   *    < 0.40 → fallback to LLM (no tool)
   */
  async route(capability: string, taskContext: string): Promise<RouteDecision> {
    this.logger.debug(`[CapabilityRouter] routing: "${capability}"`);

    // Step 1: embed the capability
    let embedding: number[];
    try {
      embedding = await this.llm.embed(`${capability} ${taskContext}`);
    } catch (err) {
      this.logger.warn(
        `[CapabilityRouter] embed failed: ${(err as Error).message}`,
      );
      return { type: 'fallback_llm', reason: 'Embedding unavailable' };
    }

    // Step 2: Check capability_wins cache first (fastest path)
    const cachedWin = await this.searchCapabilityWins(embedding, capability);
    if (cachedWin) {
      this.logger.debug(
        `[CapabilityRouter] cache hit: ${cachedWin.tool_name} (${cachedWin.similarity.toFixed(3)})`,
      );
      return {
        type: 'builtin',
        tool_name: cachedWin.tool_name,
        confidence: cachedWin.similarity,
      };
    }

    // Step 3: Search tool_registry
    const registryMatch = await this.searchToolRegistry(embedding);
    if (registryMatch) {
      if (registryMatch.final_score >= BUILTIN_THRESHOLD) {
        this.logger.debug(
          `[CapabilityRouter] registry: ${registryMatch.tool_name} (${registryMatch.final_score.toFixed(3)})`,
        );
        return {
          type:
            registryMatch.execution_type === 'builtin' ? 'builtin' : 'registry',
          tool_name: registryMatch.tool_name,
          confidence: registryMatch.final_score,
        };
      }

      if (registryMatch.final_score >= DISCOVERY_THRESHOLD) {
        this.logger.debug(
          `[CapabilityRouter] below threshold (${registryMatch.final_score.toFixed(3)}) → discovery`,
        );
        return { type: 'discovery', query: capability };
      }
    }

    this.logger.debug(`[CapabilityRouter] no match → fallback_llm`);
    return {
      type: 'fallback_llm',
      reason: `No tool found for: "${capability}"`,
    };
  }

  /** Record a successful capability→tool resolution to the wins cache */
  async recordWin(
    capability: string,
    toolName: string,
    source: 'builtin' | 'registry' | 'discovery' | 'llm',
    probeOutput?: string,
  ): Promise<void> {
    try {
      const embedding = await this.llm.embed(capability);
      await this.supabase.admin.from('capability_wins').insert({
        query: capability,
        query_embedding: JSON.stringify(embedding),
        tool_name: toolName,
        source,
        success: true,
        probe_output: probeOutput?.slice(0, 500) ?? null,
      });
    } catch (err) {
      this.logger.warn(
        `[CapabilityRouter] recordWin failed: ${(err as Error).message}`,
      );
    }
  }

  private async searchCapabilityWins(
    embedding: number[],
    _capability: string,
  ): Promise<{ tool_name: string; similarity: number } | null> {
    try {
      const { data, error } = await this.supabase.admin.rpc(
        'match_capability_wins',
        {
          query_embedding: JSON.stringify(embedding),
          match_count: 1,
          threshold: BUILTIN_THRESHOLD,
        },
      );

      if (error || !data || (data as unknown[]).length === 0) return null;

      const row = (data as Array<{ tool_name: string; similarity: number }>)[0];
      return row;
    } catch {
      return null;
    }
  }

  private async searchToolRegistry(embedding: number[]): Promise<{
    tool_name: string;
    final_score: number;
    execution_type: string;
  } | null> {
    try {
      const { data, error } = await this.supabase.admin.rpc('match_tools', {
        query_embedding: JSON.stringify(embedding),
        match_count: 1,
        threshold: DISCOVERY_THRESHOLD,
      });

      if (error || !data || (data as unknown[]).length === 0) return null;

      const row = (
        data as Array<{
          tool_name: string;
          final_score: number;
          execution_type: string;
        }>
      )[0];
      return row;
    } catch {
      return null;
    }
  }
}
