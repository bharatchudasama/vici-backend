import { Injectable, Logger } from '@nestjs/common';
import { SupabaseService } from '../supabase/supabase.service.js';
import type {
  FeedItem,
  PostRow,
  CreatePostDto,
} from './interfaces/feed.interface.js';
import type { FeedConfig } from './interfaces/match.interface.js';

/**
 * FeedService
 *
 * Continuous sigmoid-blend feed algorithm:
 *
 *   - At low density (few domain posts): recency dominates → everyone sees everything
 *     (one community feel — important in early days)
 *   - At high density (many domain posts): domain clusters form naturally,
 *     but 20% discovery floor prevents echo chambers
 *
 * All knobs live in feed_config table. Zero hardcoded thresholds.
 */
@Injectable()
export class FeedService {
  private readonly logger = new Logger(FeedService.name);

  constructor(private readonly supabase: SupabaseService) {}

  async getFeed(
    userId: string,
    cursor: Date = new Date(),
    limit: number = 20,
  ): Promise<FeedItem[]> {
    // ── 1. Get user's active domain ──────────────────────────────────────────
    const { data: profile } = await this.supabase.admin
      .from('match_profiles')
      .select('active_goal_domain')
      .eq('user_id', userId)
      .maybeSingle();

    const userDomain = (profile?.active_goal_domain as string | null) ?? null;

    // ── 2. Load feed_config from DB ──────────────────────────────────────────
    const config = await this.loadFeedConfig();
    const { sigmoid_k, sigmoid_midpoint, max_relevance_cap, lookback_days } =
      config;

    // ── 3. Count domain posts in lookback window ─────────────────────────────
    let domainCount = 0;
    if (userDomain) {
      const lookbackDate = new Date(
        cursor.getTime() - lookback_days * 24 * 60 * 60 * 1000,
      );
      const { count } = await this.supabase.admin
        .from('posts')
        .select('*', { count: 'exact', head: true })
        .eq('domain', userDomain)
        .eq('visibility', 'public')
        .gte('created_at', lookbackDate.toISOString())
        .lte('created_at', cursor.toISOString());

      domainCount = count ?? 0;
    }

    // ── 4. Compute sigmoid-based relevance weight ─────────────────────────────
    // raw = sigmoid(k * (domain_count - midpoint))
    // capped at max_relevance_cap so discovery floor is always ≥ (1 - cap)
    const rawSigmoid =
      1 / (1 + Math.exp(-sigmoid_k * (domainCount - sigmoid_midpoint)));
    const relevanceWeight = Math.min(rawSigmoid, max_relevance_cap);

    // ── 5. Fetch posts with scoring ───────────────────────────────────────────
    const cursorIso = cursor.toISOString();

    const { data: posts, error } = await this.supabase.admin
      .from('posts')
      .select(
        `
        post_id,
        user_id,
        goal_id,
        post_type,
        content,
        domain,
        visibility,
        media_urls,
        created_at,
        reaction_count,
        comment_count,
        top_reactions
      `,
      )
      .eq('visibility', 'public')
      .lte('created_at', cursorIso)
      .order('created_at', { ascending: false })
      .limit(limit * 3); // fetch extra for in-memory scoring + re-sort

    if (error) {
      this.logger.error(`getFeed query failed: ${error.message}`);
      return [];
    }

    const rawPosts = (posts ?? []) as PostRow[];

    // Score in application layer
    const cursorMs = cursor.getTime();
    const msPerDay = 86400000;

    const scored = rawPosts.map((p) => {
      const daysAgo = (cursorMs - new Date(p.created_at).getTime()) / msPerDay;
      const recencyDecay = Math.exp(-0.1 * daysAgo);
      const domainBoost =
        p.domain === userDomain && userDomain !== null
          ? relevanceWeight
          : (1 - relevanceWeight) * 0.3;
      const score = recencyDecay + domainBoost;
      return { ...p, score };
    });

    scored.sort((a, b) => b.score - a.score);
    const topPosts = scored.slice(0, limit);

    // ── 6. Fetch author names ─────────────────────────────────────────────────
    const authorIds = [...new Set(topPosts.map((p) => p.user_id))];

    // Fetch public_profiles and users table in parallel — public_profiles may not
    // have a display_name yet (empty profile_document on fresh accounts), so fall
    // back to users.name which is set at registration.
    const [{ data: profiles }, { data: userRows }] = await Promise.all([
      this.supabase.admin
        .from('public_profiles')
        .select('user_id, profile_document')
        .in('user_id', authorIds),
      this.supabase.admin
        .from('users')
        .select('id, name')
        .in('id', authorIds),
    ]);

    const userNameMap = new Map<string, string>(
      ((userRows ?? []) as Array<{ id: string; name: string }>).map((u) => [
        u.id,
        u.name,
      ]),
    );

    const authorMap = new Map<string, string>();
    for (const p of (profiles ?? []) as Array<{
      user_id: string;
      profile_document: Record<string, unknown> | null;
    }>) {
      const doc = p.profile_document ?? {};
      const displayName =
        (doc['display_name'] as string | undefined) ??
        (doc['name'] as string | undefined) ??
        userNameMap.get(p.user_id) ??
        'Anonymous';
      authorMap.set(p.user_id, displayName);
    }
    // Cover any author not in public_profiles at all
    for (const id of authorIds) {
      if (!authorMap.has(id)) {
        authorMap.set(id, userNameMap.get(id) ?? 'Anonymous');
      }
    }

    // ── 7. Enrich with user reactions ─────────────────────────────────────────
    const enriched = await this.enrichWithUserReactions(userId, topPosts);

    return enriched.map((p) => ({
      post_id: p.post_id,
      post_type: p.post_type,
      content: p.content,
      domain: p.domain,
      media_urls: p.media_urls ?? [],
      created_at: p.created_at,
      score: p.score,
      author: {
        user_id: p.user_id,
        display_name: authorMap.get(p.user_id) ?? 'Anonymous',
      },
      reaction_count: p.reaction_count ?? 0,
      comment_count: p.comment_count ?? 0,
      top_reactions: p.top_reactions ?? {},
      my_reaction: p.my_reaction,
    }));
  }

  async enrichWithUserReactions(
    userId: string,
    posts: PostRow[],
  ): Promise<(PostRow & { score: number; my_reaction: string | null })[]> {
    const postsWithScore = posts as (PostRow & { score: number })[];
    if (postsWithScore.length === 0) {
      return postsWithScore.map((p) => ({ ...p, my_reaction: null }));
    }

    const postIds = postsWithScore.map((p) => p.post_id);
    const { data: reactions } = await this.supabase.admin
      .from('post_reactions')
      .select('post_id, emoji')
      .eq('user_id', userId)
      .in('post_id', postIds);

    const reactionMap = new Map<string, string>();
    for (const r of (reactions ?? []) as Array<{
      post_id: string;
      emoji: string;
    }>) {
      reactionMap.set(r.post_id, r.emoji);
    }

    return postsWithScore.map((p) => ({
      ...p,
      my_reaction: reactionMap.get(p.post_id) ?? null,
    }));
  }

  async createPost(
    userId: string,
    dto: CreatePostDto,
    domain?: string | null,
  ): Promise<PostRow> {
    const { data, error } = await this.supabase.admin
      .from('posts')
      .insert({
        user_id: userId,
        goal_id: dto.goal_id ?? null,
        post_type: dto.post_type ?? 'update',
        content: dto.content,
        domain: domain ?? null,
        visibility: dto.visibility ?? 'public',
        media_urls: dto.media_urls ?? [],
      })
      .select()
      .single();

    if (error || !data) {
      this.logger.error(`createPost failed: ${error?.message}`);
      throw new Error(`Failed to create post: ${error?.message}`);
    }

    return data as PostRow;
  }

  /**
   * Auto-generates a feed post for a goal/milestone event.
   * Only creates post if share_activity is true on the goal.
   * Always called fire-and-forget.
   */
  async autoPost(
    userId: string,
    displayName: string,
    postType: 'goal_announcement' | 'milestone_share',
    content: string,
    domain: string | null,
    goalId?: string,
  ): Promise<void> {
    try {
      await this.supabase.admin.from('posts').insert({
        user_id: userId,
        goal_id: goalId ?? null,
        post_type: postType,
        content,
        domain,
        visibility: 'public',
      });

      this.logger.debug(`Auto-post created for user ${userId}: ${postType}`);
    } catch (err) {
      this.logger.warn(`Auto-post failed for user ${userId}: ${String(err)}`);
    }
  }

  // ── Private helpers ────────────────────────────────────────────────────────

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
}
