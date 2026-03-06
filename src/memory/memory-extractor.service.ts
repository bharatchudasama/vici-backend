import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MemoryClient } from 'mem0ai';
import { SupabaseService } from '../supabase/supabase.service.js';
import { LlmRouterService } from '../llm/llm-router.service.js';
import { LlmTaskType } from '../llm/llm-task-type.enum.js';
import { MemoryTierService } from './memory-tier.service.js';
import {
  MEMORY_EXTRACTION_SYSTEM,
  buildMemoryExtractionUserMessage,
} from './prompts/memory-extraction.prompt.js';
import type {
  StoreMemoryPayload,
  ExtractedFact,
  ExtractedFactsResponse,
  MemoryTier,
} from './interfaces/memory.interface.js';

interface Mem0AddResult {
  results?: Array<{ id?: string; memory?: string; event?: string }>;
}

interface FactStoreResult {
  fact: ExtractedFact;
  resolvedTier: MemoryTier;
  expiresAt: Date | null;
  tags: string[];
  mem0Id: string | null;
}

@Injectable()
export class MemoryExtractorService {
  private readonly logger = new Logger(MemoryExtractorService.name);
  private readonly mem0: MemoryClient;

  constructor(
    private readonly config: ConfigService,
    private readonly supabase: SupabaseService,
    private readonly llm: LlmRouterService,
    private readonly tierService: MemoryTierService,
  ) {
    this.mem0 = new MemoryClient({
      apiKey: this.config.getOrThrow<string>('MEM0_API_KEY'),
    });
  }

  /**
   * Main entry point. Called by feature modules after significant events.
   * Never throws — all failures are logged and the request is marked failed.
   * Fire-and-forget safe: caller should not await if non-blocking is desired.
   *
   * Scalability design:
   * - archived tier facts: shadow-written to memory_store only (not stored in mem0).
   *   mem0 is for meaningful context, not daily noise. expires_at handles local expiry.
   * - core + active facts: written to mem0 in parallel via Promise.allSettled.
   *   Individual failures are isolated — one bad fact doesn't abort the rest.
   * - No setTimeout or in-process timers. Cleanup is handled by expires_at + a future
   *   BullMQ cron job that prunes expired memory_store rows (Sprint 4).
   */
  async extractAndStore(payload: StoreMemoryPayload): Promise<void> {
    const { userId, sourceType, sourceId, content, goalId } = payload;
    const eventDate = new Date().toISOString().slice(0, 10);

    // ── 1. Create audit row ───────────────────────────────────────────────
    const { data: requestRow, error: reqErr } = await this.supabase.admin
      .from('memory_requests')
      .insert({
        user_id: userId,
        source_type: sourceType,
        source_id: sourceId ?? null,
        raw_content: content,
        status: 'pending',
      })
      .select('id')
      .single();

    if (reqErr || !requestRow) {
      this.logger.error(`memory_requests insert failed: ${reqErr?.message}`);
      return;
    }

    const requestId = (requestRow as { id: string }).id;

    // ── 2. Rule-based density gate ────────────────────────────────────────
    const { skip, reason } = this.tierService.shouldSkip(content, sourceType);
    if (skip) {
      await this.updateRequest(requestId, 'skipped', { skip_reason: reason });
      this.logger.debug(
        `[memory] skipped (${reason}): ${content.slice(0, 60)}`,
      );
      return;
    }

    // ── 3. LLM fact extraction (Tier 2 — gpt-4o-mini) ────────────────────
    let facts: ExtractedFact[] = [];
    try {
      const raw = await this.llm.complete({
        taskType: LlmTaskType.MEMORY_SYNTHESIS,
        systemPrompt: MEMORY_EXTRACTION_SYSTEM,
        userMessage: buildMemoryExtractionUserMessage(
          sourceType,
          content,
          eventDate,
        ),
        maxTokens: 512,
      });

      const jsonStr = raw
        .replace(/```json?\n?/g, '')
        .replace(/```/g, '')
        .trim();
      const parsed = JSON.parse(jsonStr) as ExtractedFactsResponse;
      facts = Array.isArray(parsed.facts) ? parsed.facts.slice(0, 5) : [];
    } catch (err) {
      this.logger.error(`Fact extraction LLM failed: ${String(err)}`);
      await this.updateRequest(requestId, 'failed', {});
      return;
    }

    if (facts.length === 0) {
      await this.updateRequest(requestId, 'skipped', {
        skip_reason: 'no facts extracted',
      });
      return;
    }

    // ── 4. Resolve tiers + store in parallel ─────────────────────────────
    // archived facts → local shadow only (never sent to mem0, no cleanup needed)
    // core + active facts → mem0 + local shadow, writes run in parallel

    const storeResults = await Promise.allSettled(
      facts.map((fact) =>
        this.storeSingleFact(fact, userId, sourceType, goalId),
      ),
    );

    const mem0Ids: string[] = [];
    for (const result of storeResults) {
      if (result.status === 'fulfilled' && result.value.mem0Id) {
        mem0Ids.push(result.value.mem0Id);
      } else if (result.status === 'rejected') {
        this.logger.error(`storeSingleFact rejected: ${String(result.reason)}`);
      }
    }

    // ── 5. Finalise audit row ─────────────────────────────────────────────
    await this.updateRequest(requestId, 'stored', {
      extracted_facts: facts,
      mem0_ids: mem0Ids,
    });

    this.logger.log(
      `[memory] stored ${facts.length} facts (${mem0Ids.length} to mem0) for user ${userId} (${sourceType})`,
    );
  }

  // ── Private helpers ───────────────────────────────────────────────────────

  private async storeSingleFact(
    fact: ExtractedFact,
    userId: string,
    sourceType: StoreMemoryPayload['sourceType'],
    goalId?: string,
  ): Promise<FactStoreResult> {
    const resolvedTier = this.tierService.resolveTier(fact, sourceType);
    const expiresAt = this.tierService.computeExpiry(resolvedTier);
    const tags = this.tierService.buildTags(sourceType, goalId);

    // archived tier: local shadow only — mem0 stays clean of noise
    let mem0Id: string | null = null;
    if (resolvedTier !== 'archived') {
      try {
        const result = (await this.mem0.add(
          [{ role: 'user', content: fact.content }],
          { user_id: userId },
        )) as Mem0AddResult;
        mem0Id = result?.results?.[0]?.id ?? null;
      } catch (err) {
        this.logger.warn(
          `mem0 add failed for "${fact.content}": ${String(err)}`,
        );
        // Shadow write still proceeds
      }
    }

    const { error: storeErr } = await this.supabase.admin
      .from('memory_store')
      .insert({
        user_id: userId,
        mem0_id: mem0Id,
        content: fact.content,
        tier: resolvedTier,
        source_type: sourceType,
        tags,
        goal_id: goalId ?? null,
        expires_at: expiresAt?.toISOString() ?? null,
      });

    if (storeErr) {
      this.logger.error(`memory_store insert failed: ${storeErr.message}`);
    }

    return { fact, resolvedTier, expiresAt, tags, mem0Id };
  }

  private async updateRequest(
    id: string,
    status: 'stored' | 'skipped' | 'failed',
    extra: Record<string, unknown>,
  ): Promise<void> {
    await this.supabase.admin
      .from('memory_requests')
      .update({ status, ...extra })
      .eq('id', id);
  }
}
