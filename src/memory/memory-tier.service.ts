import { Injectable } from '@nestjs/common';
import type {
  MemoryTier,
  MemorySourceType,
  ExtractedFact,
} from './interfaces/memory.interface.js';

// Days until expiry per tier
const EXPIRY_DAYS: Record<Exclude<MemoryTier, 'core'>, number> = {
  active: 75,
  archived: 14,
};

@Injectable()
export class MemoryTierService {
  /**
   * Override LLM-assigned tier based on source type rules.
   * Identity/milestone sources always produce at least 'active' tier facts;
   * significant sources like 'milestone' and 'profile_update' promote to 'core'.
   */
  resolveTier(fact: ExtractedFact, sourceType: MemorySourceType): MemoryTier {
    // These sources always produce core or active facts — never archived
    if (
      sourceType === 'milestone' ||
      sourceType === 'profile_update' ||
      sourceType === 'goal_completed'
    ) {
      return fact.tier === 'archived' ? 'active' : fact.tier;
    }
    return fact.tier;
  }

  /**
   * Compute expiry timestamp. Returns null for core (never expires).
   */
  computeExpiry(tier: MemoryTier): Date | null {
    if (tier === 'core') return null;
    const d = new Date();
    d.setDate(d.getDate() + EXPIRY_DAYS[tier]);
    return d;
  }

  /**
   * Build tags array for a memory_store row.
   */
  buildTags(sourceType: MemorySourceType, goalId?: string): string[] {
    const tags: string[] = [sourceType];
    if (goalId) tags.push(`goal:${goalId}`);
    return tags;
  }

  /**
   * Rule-based density gate — avoids LLM cost for obviously low-value content.
   * Returns true (should skip) when content is trivial.
   */
  shouldSkip(
    content: string,
    sourceType: MemorySourceType,
  ): { skip: boolean; reason?: string } {
    // Always process these source types
    const alwaysProcess: MemorySourceType[] = [
      'goal_created',
      'milestone',
      'profile_update',
      'goal_completed',
    ];
    if (alwaysProcess.includes(sourceType)) return { skip: false };

    const wordCount = content.trim().split(/\s+/).length;
    if (wordCount < 10) {
      // Skip if short AND no numbers or named entities (capitalized words)
      const hasNumbers = /\d/.test(content);
      const hasNamedEntities = /[A-Z][a-z]/.test(content);
      if (!hasNumbers && !hasNamedEntities) {
        return { skip: true, reason: 'content too short and low-density' };
      }
    }

    return { skip: false };
  }
}
