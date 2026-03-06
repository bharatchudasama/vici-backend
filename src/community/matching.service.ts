import {
  Injectable,
  Logger,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { SupabaseService } from '../supabase/supabase.service.js';
import { CircleService } from './circle.service.js';
import type {
  MatchRow,
  MatchSuggestion,
  MatchConnection,
  FeedConfig,
} from './interfaces/match.interface.js';
import type { TopSkillDomain } from './interfaces/match-profile.interface.js';

interface CandidateRow {
  user_id: string;
  completed_goal_domains: string[];
  completed_milestone_count: number;
  active_goal_domain: string | null;
  experience_tags: string[];
  top_skill_domains: TopSkillDomain[];
  similarity: number;
  // joined from public_profiles
  display_name: string;
  bio: string;
}

/**
 * MatchingService
 *
 * One-directional mentorship matching:
 *   seeker.needs_embedding  cosine-similar-to  candidate.expertise_embedding
 *
 * Three scoring components:
 *   1. similarity_score  — cosine similarity (from pgvector)
 *   2. skill_bonus       — candidate skill level > seeker skill level in same domain
 *   3. tag_bonus         — count of overlapping target_tags ∩ experience_tags
 */
@Injectable()
export class MatchingService {
  private readonly logger = new Logger(MatchingService.name);

  constructor(
    private readonly supabase: SupabaseService,
    private readonly circleService: CircleService,
  ) {}

  async findMatches(
    userId: string,
    limit: number = 2,
  ): Promise<MatchSuggestion[]> {
    // ── 1. Expire stale suggestions — track just-expired to avoid immediate re-suggestion ──
    const justExpiredMatchedIds = await this.expireStaleSuggestions(userId);

    // ── 2. Get seeker's match_profile ────────────────────────────────────────
    const { data: seekerProfile, error: spErr } = await this.supabase.admin
      .from('match_profiles')
      .select(
        'needs_embedding, active_goal_domain, target_tags, top_skill_domains',
      )
      .eq('user_id', userId)
      .maybeSingle();

    if (spErr || !seekerProfile) {
      this.logger.warn(`No match profile for seeker ${userId}`);
      return [];
    }

    const needsEmbedding = seekerProfile.needs_embedding as string | null;
    if (!needsEmbedding) {
      this.logger.warn(
        `Seeker ${userId} has no needs_embedding (no active goal)`,
      );
      return [];
    }

    const seekerDomain = seekerProfile.active_goal_domain as string | null;
    const seekerTargetTags = (seekerProfile.target_tags as string[]) ?? [];
    const seekerTopSkills =
      (seekerProfile.top_skill_domains as TopSkillDomain[]) ?? [];

    // ── 3. Read config from feed_config table ────────────────────────────────
    const config = await this.loadFeedConfig();
    const minSimilarity = config.min_match_similarity;
    const skillBonusWeight = config.skill_bonus_weight;
    const tagOverlapWeight = config.tag_overlap_weight;

    // ── 4. SQL filter + pgvector ranking ─────────────────────────────────────
    // Fetch limit*5 candidates so we can re-rank with skill bonus + tag overlap
    const fetchLimit = limit * 5;

    const { data: candidates, error: candErr } = await this.supabase.admin.rpc(
      'find_match_candidates',
      {
        p_seeker_id: userId,
        p_needs_embedding: needsEmbedding,
        p_min_similarity: minSimilarity,
        p_domain_filter: seekerDomain ?? null,
        p_fetch_limit: fetchLimit,
      },
    );

    if (candErr) {
      // Fallback: raw SQL query if RPC not available
      this.logger.warn(
        `find_match_candidates RPC failed, using fallback: ${candErr.message}`,
      );
      return this.findMatchesFallback(
        userId,
        limit,
        needsEmbedding,
        seekerDomain,
        seekerTargetTags,
        seekerTopSkills,
        minSimilarity,
        skillBonusWeight,
        tagOverlapWeight,
        justExpiredMatchedIds,
      );
    }

    if (!candidates || candidates.length === 0) {
      return [];
    }

    // ── 5. Post-process: compute final_score ─────────────────────────────────
    const scored = (candidates as CandidateRow[]).map((c) => {
      const similarityScore = c.similarity;

      // skill_bonus: candidate skill in seeker's domain > seeker's skill
      let skillBonus = 0;
      if (seekerTopSkills.length > 0 && c.top_skill_domains) {
        const seekerBestSkill = seekerTopSkills.find(
          (s) => s.domain === seekerDomain,
        );
        const candidateBestSkill = c.top_skill_domains.find(
          (s) => s.domain === seekerDomain,
        );
        if (
          seekerBestSkill &&
          candidateBestSkill &&
          candidateBestSkill.level > seekerBestSkill.level
        ) {
          skillBonus =
            (skillBonusWeight *
              (candidateBestSkill.level - seekerBestSkill.level)) /
            100;
        }
      }

      // tag_bonus: count overlapping target_tags ∩ experience_tags
      const overlappingTags = seekerTargetTags.filter((t) =>
        (c.experience_tags ?? []).includes(t),
      );
      const tagBonus = overlappingTags.length * tagOverlapWeight;

      const finalScore = similarityScore + skillBonus + tagBonus;

      return {
        ...c,
        similarityScore,
        skillBonus,
        tagBonus,
        finalScore,
        overlappingTags,
      };
    });

    // ── 6. Apply threshold + re-sort + take top limit ─────────────────────────
    const topCandidates = scored
      .filter((c) => c.similarityScore >= minSimilarity)
      .sort((a, b) => b.finalScore - a.finalScore)
      .slice(0, limit);

    if (topCandidates.length === 0) {
      return [];
    }

    // ── 7. Fetch public profiles for display ──────────────────────────────────
    const candidateIds = topCandidates.map((c) => c.user_id);
    const { data: publicProfiles } = await this.supabase.admin
      .from('public_profiles')
      .select('user_id, profile_document')
      .in('user_id', candidateIds);

    const profileMap = new Map<string, Record<string, unknown>>();
    for (const p of (publicProfiles ?? []) as Array<{
      user_id: string;
      profile_document: Record<string, unknown>;
    }>) {
      profileMap.set(p.user_id, p.profile_document);
    }

    // ── 8. Insert match rows with status='suggested' ──────────────────────────
    const matchInserts = topCandidates.map((c) => ({
      seeker_id: userId,
      matched_id: c.user_id,
      similarity_score: Math.min(
        1,
        Math.max(0, Math.round(c.similarityScore * 10000) / 10000),
      ),
      skill_bonus: Math.min(
        1,
        Math.max(0, Math.round(c.skillBonus * 10000) / 10000),
      ),
      tag_bonus: Math.min(
        1,
        Math.max(0, Math.round(c.tagBonus * 10000) / 10000),
      ),
      final_score: Math.min(
        1,
        Math.max(0, Math.round(c.finalScore * 10000) / 10000),
      ),
      match_reason: this.buildMatchReason(c),
      overlapping_tags: c.overlappingTags,
      status: 'suggested',
      expires_at: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
    }));

    const { data: insertedMatches, error: insertErr } =
      await this.supabase.admin
        .from('matches')
        .upsert(matchInserts, { onConflict: 'seeker_id,matched_id' })
        .select();

    if (insertErr) {
      this.logger.error(`Match insert failed: ${insertErr.message}`);
    }

    const matchIdMap = new Map<string, string>();
    for (const m of (insertedMatches ?? []) as Array<{
      match_id: string;
      matched_id: string;
    }>) {
      matchIdMap.set(m.matched_id, m.match_id);
    }

    // ── 9. Build response ─────────────────────────────────────────────────────
    return topCandidates.map((c) => {
      const doc = profileMap.get(c.user_id) ?? {};
      const displayName =
        (doc['display_name'] as string) ??
        (doc['name'] as string) ??
        'Anonymous';
      const bio = (doc['bio'] as string) ?? '';

      return {
        match_id: matchIdMap.get(c.user_id) ?? '',
        similarity_score: c.similarityScore,
        skill_bonus: c.skillBonus,
        tag_bonus: c.tagBonus,
        final_score: c.finalScore,
        match_reason: this.buildMatchReason(c),
        overlapping_tags: c.overlappingTags,
        status: 'suggested',
        matched_user: {
          user_id: c.user_id,
          display_name: displayName,
          bio,
          experience_tags: c.experience_tags ?? [],
          top_skill_domains: c.top_skill_domains ?? [],
          completed_goal_domains: c.completed_goal_domains ?? [],
          completed_milestone_count: c.completed_milestone_count ?? 0,
          active_goal_domain: c.active_goal_domain,
        },
      } satisfies MatchSuggestion;
    });
  }

  async acceptMatch(
    matchId: string,
    seekerId: string,
  ): Promise<{ message: string; status: string }> {
    const match = await this.getMatchOrThrow(matchId);

    if (match.seeker_id !== seekerId) {
      throw new NotFoundException(`Match ${matchId} not found`);
    }
    if (match.status !== 'suggested') {
      throw new BadRequestException(
        `Match is in status '${match.status}' — can only accept 'suggested' matches`,
      );
    }

    const { error } = await this.supabase.admin
      .from('matches')
      .update({ status: 'pending', responded_at: new Date().toISOString() })
      .eq('match_id', matchId);

    if (error) {
      throw new BadRequestException(`Failed to accept match: ${error.message}`);
    }

    this.logger.log(
      `Match ${matchId}: seeker ${seekerId} accepted → status=pending`,
    );
    // TODO Day 18: send notification to matched_id
    return { message: 'Match accepted', status: 'pending' };
  }

  async rejectSuggestion(
    matchId: string,
    seekerId: string,
  ): Promise<{ message: string; status: string }> {
    const match = await this.getMatchOrThrow(matchId);

    if (match.seeker_id !== seekerId) {
      throw new NotFoundException(`Match ${matchId} not found`);
    }
    if (match.status !== 'suggested') {
      throw new BadRequestException(
        `Match is in status '${match.status}' — can only reject 'suggested' matches`,
      );
    }

    const { error } = await this.supabase.admin
      .from('matches')
      .update({ status: 'rejected', responded_at: new Date().toISOString() })
      .eq('match_id', matchId);

    if (error) {
      throw new BadRequestException(`Failed to reject match: ${error.message}`);
    }

    return { message: 'Match rejected', status: 'rejected' };
  }

  async respondToRequest(
    matchId: string,
    matchedUserId: string,
    accept: boolean,
  ): Promise<{ message: string; status: string }> {
    const match = await this.getMatchOrThrow(matchId);

    if (match.matched_id !== matchedUserId) {
      throw new NotFoundException(`Match ${matchId} not found`);
    }
    if (match.status !== 'pending') {
      throw new BadRequestException(
        `Match is in status '${match.status}' — can only respond to 'pending' matches`,
      );
    }

    const newStatus = accept ? 'accepted' : 'rejected';

    const { error } = await this.supabase.admin
      .from('matches')
      .update({
        status: newStatus,
        matched_responded_at: new Date().toISOString(),
      })
      .eq('match_id', matchId);

    if (error) {
      throw new BadRequestException(
        `Failed to respond to match: ${error.message}`,
      );
    }

    this.logger.log(
      `Match ${matchId}: matched user ${matchedUserId} ${accept ? 'accepted' : 'declined'} → status=${newStatus}`,
    );

    // Day 13: auto-create DM Circle on mutual acceptance
    if (accept) {
      setImmediate(() => {
        void this.circleService
          .createDmFromMatch(match.match_id, match.seeker_id, match.matched_id)
          .catch((err: unknown) => {
            this.logger.error(
              `Circle creation failed for match ${matchId}: ${String(err)}`,
            );
          });
      });
    }

    return {
      message: accept ? 'Connection accepted' : 'Connection declined',
      status: newStatus,
    };
  }

  async getConnections(userId: string): Promise<MatchConnection[]> {
    const { data, error } = await this.supabase.admin
      .from('matches')
      .select(
        'match_id, seeker_id, matched_id, final_score, matched_responded_at',
      )
      .or(`seeker_id.eq.${userId},matched_id.eq.${userId}`)
      .eq('status', 'accepted')
      .order('matched_responded_at', { ascending: false });

    if (error) {
      this.logger.error(`getConnections failed: ${error.message}`);
      return [];
    }

    const rows = (data ?? []) as Array<{
      match_id: string;
      seeker_id: string;
      matched_id: string;
      final_score: number;
      matched_responded_at: string | null;
    }>;

    // Fetch other user profiles
    const otherIds = rows.map((r) =>
      r.seeker_id === userId ? r.matched_id : r.seeker_id,
    );
    const { data: profiles } = await this.supabase.admin
      .from('public_profiles')
      .select('user_id, profile_document')
      .in('user_id', otherIds);

    const profileMap = new Map<string, Record<string, unknown>>();
    for (const p of (profiles ?? []) as Array<{
      user_id: string;
      profile_document: Record<string, unknown>;
    }>) {
      profileMap.set(p.user_id, p.profile_document);
    }

    return rows.map((r) => {
      const otherId = r.seeker_id === userId ? r.matched_id : r.seeker_id;
      const doc = profileMap.get(otherId) ?? {};
      return {
        match_id: r.match_id,
        other_user: {
          user_id: otherId,
          display_name: (doc['display_name'] as string) ?? 'Anonymous',
          bio: (doc['bio'] as string) ?? '',
        },
        role: r.seeker_id === userId ? 'seeker' : 'mentor',
        final_score: r.final_score,
        accepted_at: r.matched_responded_at,
      } satisfies MatchConnection;
    });
  }

  async getPendingRequests(userId: string): Promise<MatchRow[]> {
    const { data, error } = await this.supabase.admin
      .from('matches')
      .select('*')
      .eq('matched_id', userId)
      .eq('status', 'pending')
      .order('responded_at', { ascending: false });

    if (error) {
      this.logger.error(`getPendingRequests failed: ${error.message}`);
      return [];
    }

    return (data ?? []) as MatchRow[];
  }

  async expireStaleSuggestions(seekerId?: string): Promise<Set<string>> {
    let query = this.supabase.admin
      .from('matches')
      .update({ status: 'expired' })
      .eq('status', 'suggested')
      .lt('expires_at', new Date().toISOString());

    if (seekerId) {
      query = query.eq('seeker_id', seekerId);
    }

    const { data, error } = await query.select('matched_id');

    if (error) {
      this.logger.warn(`expireStaleSuggestions failed: ${error.message}`);
      return new Set();
    }

    const expired = new Set(
      (data ?? []).map((m: { matched_id: string }) => m.matched_id),
    );
    if (expired.size > 0)
      this.logger.log(
        `Expired ${expired.size} stale match suggestions for seeker ${seekerId ?? 'all'}`,
      );
    return expired;
  }

  // ── Private helpers ────────────────────────────────────────────────────────

  private async getMatchOrThrow(matchId: string): Promise<MatchRow> {
    const { data, error } = await this.supabase.admin
      .from('matches')
      .select('*')
      .eq('match_id', matchId)
      .maybeSingle();

    if (error || !data) {
      throw new NotFoundException(`Match ${matchId} not found`);
    }

    return data as MatchRow;
  }

  private buildMatchReason(c: {
    completed_goal_domains: string[];
    completed_milestone_count: number;
    overlappingTags?: string[];
  }): string {
    const reasons: string[] = [];

    if (c.completed_goal_domains?.length > 0) {
      reasons.push(`Completed a goal in ${c.completed_goal_domains[0]}`);
    }

    if (c.completed_milestone_count >= 10) {
      reasons.push(`completed ${c.completed_milestone_count} milestones`);
    }

    if (c.overlappingTags && c.overlappingTags.length > 0) {
      reasons.push(
        `shares experience with ${c.overlappingTags.slice(0, 3).join(', ')}`,
      );
    }

    return reasons.length > 0
      ? reasons.join(' · ')
      : 'Relevant experience in your goal area';
  }

  private async loadFeedConfig(): Promise<FeedConfig> {
    const { data } = await this.supabase.admin
      .from('feed_config')
      .select('key, value');

    const config: Record<string, number> = {};
    for (const row of (data ?? []) as Array<{ key: string; value: number }>) {
      config[row.key] = Number(row.value);
    }

    return {
      sigmoid_k: config['sigmoid_k'] ?? 0.05,
      sigmoid_midpoint: config['sigmoid_midpoint'] ?? 50,
      max_relevance_cap: config['max_relevance_cap'] ?? 0.8,
      lookback_days: config['lookback_days'] ?? 14,
      min_match_similarity: config['min_match_similarity'] ?? 0.4,
      skill_bonus_weight: config['skill_bonus_weight'] ?? 0.1,
      tag_overlap_weight: config['tag_overlap_weight'] ?? 0.15,
      signal_decay_lambda: config['signal_decay_lambda'] ?? 0.03,
    };
  }

  /**
   * Fallback matching when the RPC is not available.
   * Loads all valid candidates and does in-memory scoring.
   */
  private async findMatchesFallback(
    userId: string,
    limit: number,
    needsEmbedding: string,
    seekerDomain: string | null,
    seekerTargetTags: string[],
    seekerTopSkills: TopSkillDomain[],
    minSimilarity: number,
    skillBonusWeight: number,
    tagOverlapWeight: number,
    justExpiredMatchedIds: Set<string> = new Set(),
  ): Promise<MatchSuggestion[]> {
    // Query candidates with basic filters.
    // Domain filter uses completed_goal_domains (not active_goal_domain) because
    // mentors have no active goals — their expertise is in what they've completed.
    let query = this.supabase.admin
      .from('match_profiles')
      .select(
        'user_id, completed_goal_domains, completed_milestone_count, active_goal_domain, experience_tags, top_skill_domains, expertise_embedding',
      )
      .neq('user_id', userId)
      .not('expertise_embedding', 'is', null)
      .gte('completed_milestone_count', 3)
      .gt(
        'last_active_at',
        new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString(),
      );

    if (seekerDomain) {
      query = query.contains('completed_goal_domains', [seekerDomain]);
    }

    const { data: candidates, error } = await query.limit(limit * 10);

    if (error || !candidates) {
      this.logger.error(
        `Fallback candidate query failed: ${String(error?.message)}`,
      );
      return [];
    }

    // Parse seeker embedding
    const seekerVec = this.parseEmbeddingString(needsEmbedding);
    if (!seekerVec) return [];

    // Exclude already-matched (suggested/pending/accepted) pairs
    const { data: existingMatches } = await this.supabase.admin
      .from('matches')
      .select('matched_id')
      .eq('seeker_id', userId)
      .in('status', ['suggested', 'pending', 'accepted', 'rejected']);

    const excludedIds = new Set(
      (existingMatches ?? []).map((m: { matched_id: string }) => m.matched_id),
    );
    // Also exclude pairs just expired in this call — don't immediately re-suggest
    for (const id of justExpiredMatchedIds) excludedIds.add(id);

    // Score candidates
    const scored = (
      candidates as Array<{
        user_id: string;
        completed_goal_domains: string[];
        completed_milestone_count: number;
        active_goal_domain: string | null;
        experience_tags: string[];
        top_skill_domains: TopSkillDomain[];
        expertise_embedding: string | null;
      }>
    )
      .filter((c) => !excludedIds.has(c.user_id))
      .map((c) => {
        const candidateVec = this.parseEmbeddingString(
          c.expertise_embedding ?? '',
        );
        if (!candidateVec) return null;

        const similarityScore = this.cosineSimilarity(seekerVec, candidateVec);
        if (similarityScore < minSimilarity) return null;

        const seekerBestSkill = seekerTopSkills.find(
          (s) => s.domain === seekerDomain,
        );
        const candidateBestSkill = (c.top_skill_domains ?? []).find(
          (s) => s.domain === seekerDomain,
        );
        let skillBonus = 0;
        if (
          seekerBestSkill &&
          candidateBestSkill &&
          candidateBestSkill.level > seekerBestSkill.level
        ) {
          skillBonus =
            (skillBonusWeight *
              (candidateBestSkill.level - seekerBestSkill.level)) /
            100;
        }

        const overlappingTags = seekerTargetTags.filter((t) =>
          (c.experience_tags ?? []).includes(t),
        );
        const tagBonus = overlappingTags.length * tagOverlapWeight;
        const finalScore = similarityScore + skillBonus + tagBonus;

        return {
          ...c,
          similarity: similarityScore,
          similarityScore,
          skillBonus,
          tagBonus,
          finalScore,
          overlappingTags,
        };
      })
      .filter((c): c is NonNullable<typeof c> => c !== null)
      .sort((a, b) => b.finalScore - a.finalScore)
      .slice(0, limit);

    if (scored.length === 0) return [];

    // Fetch public profiles
    const candidateIds = scored.map((c) => c.user_id);
    const { data: publicProfiles } = await this.supabase.admin
      .from('public_profiles')
      .select('user_id, profile_document')
      .in('user_id', candidateIds);

    const profileMap = new Map<string, Record<string, unknown>>();
    for (const p of (publicProfiles ?? []) as Array<{
      user_id: string;
      profile_document: Record<string, unknown>;
    }>) {
      profileMap.set(p.user_id, p.profile_document);
    }

    // Insert matches
    const matchInserts = scored.map((c) => ({
      seeker_id: userId,
      matched_id: c.user_id,
      similarity_score: Math.min(
        1,
        Math.max(0, Math.round(c.similarityScore * 10000) / 10000),
      ),
      skill_bonus: Math.min(
        1,
        Math.max(0, Math.round(c.skillBonus * 10000) / 10000),
      ),
      tag_bonus: Math.min(
        1,
        Math.max(0, Math.round(c.tagBonus * 10000) / 10000),
      ),
      final_score: Math.min(
        1,
        Math.max(0, Math.round(c.finalScore * 10000) / 10000),
      ),
      match_reason: this.buildMatchReason(c),
      overlapping_tags: c.overlappingTags,
      status: 'suggested',
      expires_at: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
    }));

    const { data: insertedMatches } = await this.supabase.admin
      .from('matches')
      .upsert(matchInserts, { onConflict: 'seeker_id,matched_id' })
      .select();

    const matchIdMap = new Map<string, string>();
    for (const m of (insertedMatches ?? []) as Array<{
      match_id: string;
      matched_id: string;
    }>) {
      matchIdMap.set(m.matched_id, m.match_id);
    }

    return scored.map((c) => {
      const doc = profileMap.get(c.user_id) ?? {};
      const displayName =
        (doc['display_name'] as string) ??
        (doc['name'] as string) ??
        'Anonymous';
      const bio = (doc['bio'] as string) ?? '';

      return {
        match_id: matchIdMap.get(c.user_id) ?? '',
        similarity_score: c.similarityScore,
        skill_bonus: c.skillBonus,
        tag_bonus: c.tagBonus,
        final_score: c.finalScore,
        match_reason: this.buildMatchReason(c),
        overlapping_tags: c.overlappingTags,
        status: 'suggested',
        matched_user: {
          user_id: c.user_id,
          display_name: displayName,
          bio,
          experience_tags: c.experience_tags ?? [],
          top_skill_domains: c.top_skill_domains ?? [],
          completed_goal_domains: c.completed_goal_domains ?? [],
          completed_milestone_count: c.completed_milestone_count ?? 0,
          active_goal_domain: c.active_goal_domain,
        },
      } satisfies MatchSuggestion;
    });
  }

  private parseEmbeddingString(str: string): number[] | null {
    if (!str) return null;
    try {
      // pgvector format: [dim0,dim1,...] or standard JSON array
      const cleaned = str.startsWith('[') ? str : `[${str}]`;
      return JSON.parse(cleaned) as number[];
    } catch {
      return null;
    }
  }

  private cosineSimilarity(a: number[], b: number[]): number {
    if (a.length !== b.length) return 0;
    let dot = 0,
      normA = 0,
      normB = 0;
    for (let i = 0; i < a.length; i++) {
      dot += a[i] * b[i];
      normA += a[i] * a[i];
      normB += b[i] * b[i];
    }
    const denom = Math.sqrt(normA) * Math.sqrt(normB);
    return denom === 0 ? 0 : dot / denom;
  }
}
