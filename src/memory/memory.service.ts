import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MemoryClient } from 'mem0ai';
import { SupabaseService } from '../supabase/supabase.service.js';
import { MemoryExtractorService } from './memory-extractor.service.js';
import type {
  StoreMemoryPayload,
  MemoryStoreRow,
  MemoryTier,
} from './interfaces/memory.interface.js';

interface Mem0SearchResult {
  results?: Array<{ id?: string; memory?: string; score?: number }>;
}

/** Only memories whose semantic similarity exceeds this threshold are injected
 *  into prompts. 0.5 balances relevance vs. recall for text-embedding-3-small. */
const MEMORY_SIMILARITY_THRESHOLD = 0.5;

@Injectable()
export class MemoryService {
  private readonly logger = new Logger(MemoryService.name);
  private readonly mem0: MemoryClient;

  constructor(
    private readonly config: ConfigService,
    private readonly supabase: SupabaseService,
    private readonly extractor: MemoryExtractorService,
  ) {
    this.mem0 = new MemoryClient({
      apiKey: this.config.getOrThrow<string>('MEM0_API_KEY'),
    });
  }

  // ── Write ─────────────────────────────────────────────────────────────────

  /**
   * Proxy to MemoryExtractorService.extractAndStore().
   * Call this from any module that wants to trigger memory extraction.
   */
  async extractAndStore(payload: StoreMemoryPayload): Promise<void> {
    return this.extractor.extractAndStore(payload);
  }

  // ── Retrieval ─────────────────────────────────────────────────────────────

  /**
   * Retrieve memory context for LLM prompt injection.
   * Queries mem0 for semantic search, then filters against local memory_store
   * to exclude expired/deleted/archived entries.
   * Degrades gracefully to local DB if mem0 is unavailable.
   *
   * Returns a flat array of compressed fact strings ready for prompt injection.
   * Rule: always inject ALL core + active facts (cross-goal), never archive tier.
   */
  async retrieveForContext(
    userId: string,
    options?: {
      goalId?: string;
      tiers?: MemoryTier[];
      limit?: number;
      query?: string;
    },
  ): Promise<string[]> {
    const tiers = options?.tiers ?? ['core', 'active'];
    const limit = options?.limit ?? 20;

    // ── Primary: mem0 semantic search ─────────────────────────────────────
    try {
      const query = options?.query ?? 'user profile goals habits preferences';
      const mem0Result = (await this.mem0.search(query, {
        user_id: userId,
      })) as Mem0SearchResult;
      const mem0Ids = (mem0Result?.results ?? [])
        .filter((r) => (r.score ?? 0) >= MEMORY_SIMILARITY_THRESHOLD)
        .slice(0, limit)
        .map((r) => r.id)
        .filter((id): id is string => !!id);
      this.logger.debug(
        `mem0 search: ${(mem0Result?.results ?? []).length} results → ${mem0Ids.length} above threshold ${MEMORY_SIMILARITY_THRESHOLD}`,
      );

      if (mem0Ids.length > 0) {
        // Filter against local store to exclude expired/deleted/archived
        const { data } = await this.supabase.admin
          .from('memory_store')
          .select('content, tier')
          .eq('user_id', userId)
          .eq('is_deleted', false)
          .in('tier', tiers)
          .in('mem0_id', mem0Ids)
          .or(`expires_at.is.null,expires_at.gt.${new Date().toISOString()}`)
          .limit(limit);

        if (data && data.length > 0) {
          return (data as Pick<MemoryStoreRow, 'content' | 'tier'>[]).map(
            (r) => r.content,
          );
        }
      }
    } catch (err) {
      this.logger.warn(
        `mem0 search unavailable, degrading to local store: ${String(err)}`,
      );
    }

    // ── Degraded mode: query local memory_store directly ──────────────────
    return this.retrieveLocal(userId, tiers, limit, options?.goalId);
  }

  // ── CRUD for controller ───────────────────────────────────────────────────

  async listForUser(userId: string): Promise<MemoryStoreRow[]> {
    const { data, error } = await this.supabase.admin
      .from('memory_store')
      .select('*')
      .eq('user_id', userId)
      .eq('is_deleted', false)
      .neq('tier', 'archived')
      .or(`expires_at.is.null,expires_at.gt.${new Date().toISOString()}`)
      .order('created_at', { ascending: false });

    if (error) {
      this.logger.error(`listForUser failed: ${error.message}`);
      return [];
    }

    return (data ?? []) as MemoryStoreRow[];
  }

  async softDelete(
    userId: string,
    memoryId: string,
  ): Promise<{ deleted: boolean; reason?: string }> {
    // Fetch the row first to check tier
    const { data, error } = await this.supabase.admin
      .from('memory_store')
      .select('id, tier, mem0_id')
      .eq('id', memoryId)
      .eq('user_id', userId)
      .single();

    if (error || !data) {
      return { deleted: false, reason: 'Memory not found' };
    }

    const row = data as Pick<MemoryStoreRow, 'id' | 'tier' | 'mem0_id'>;

    // Core tier: soft-delete only, never hard delete
    const { error: updateErr } = await this.supabase.admin
      .from('memory_store')
      .update({ is_deleted: true })
      .eq('id', memoryId)
      .eq('user_id', userId);

    if (updateErr) {
      this.logger.error(`softDelete failed: ${updateErr.message}`);
      return { deleted: false, reason: 'Delete failed' };
    }

    // Also remove from mem0 (non-core only — core stays in mem0 for recovery)
    if (row.tier !== 'core' && row.mem0_id) {
      void this.mem0.delete(row.mem0_id).catch((err: unknown) => {
        this.logger.warn(
          `mem0 delete failed for ${row.mem0_id}: ${String(err)}`,
        );
      });
    }

    const coreNote =
      row.tier === 'core'
        ? 'Core memory soft-deleted (flagged for review)'
        : undefined;
    return { deleted: true, ...(coreNote ? { reason: coreNote } : {}) };
  }

  async getContextDebug(
    userId: string,
  ): Promise<{ facts: string[]; source: string }> {
    const facts = await this.retrieveForContext(userId);
    return {
      facts,
      source: facts.length > 0 ? 'mem0+local' : 'none',
    };
  }

  // ── Private helpers ───────────────────────────────────────────────────────

  private async retrieveLocal(
    userId: string,
    tiers: MemoryTier[],
    limit: number,
    goalId?: string,
  ): Promise<string[]> {
    const query = this.supabase.admin
      .from('memory_store')
      .select('content')
      .eq('user_id', userId)
      .eq('is_deleted', false)
      .in('tier', tiers)
      .or(`expires_at.is.null,expires_at.gt.${new Date().toISOString()}`)
      .order('created_at', { ascending: false })
      .limit(limit);

    if (goalId) {
      // Cross-goal is intentional — do NOT filter by goal_id for context retrieval.
      // goalId is only used as a boost hint here if we want future ranking.
      void goalId;
    }

    const { data, error } = await query;
    if (error) {
      this.logger.error(`local memory retrieval failed: ${error.message}`);
      return [];
    }

    return (data ?? []).map((r: { content: string }) => r.content);
  }
}
