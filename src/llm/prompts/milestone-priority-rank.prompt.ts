/**
 * PROMPT REGISTRY: milestone-priority-rank.prompt.ts
 *
 * Used by: ReshufflingService.strategicReshuffle()
 * Task type: LlmTaskType.MILESTONE_PRIORITY_RANK (Tier 1 — gpt-4o-mini, JSON)
 *
 * Purpose: Given a list of pending milestones and the goal domain,
 * rank them from highest to lowest priority for maximizing outcome
 * when time is constrained. Domain-specific logic:
 *   - EXAM_PREP:       high-yield/low-effort topics (Pareto the syllabus)
 *   - ACADEMIA:        core contribution > secondary analyses > polish
 *   - ENGINEERING:     working system > tests > docs > optimization
 *   - FITNESS:         compound lifts > accessory work > cardio
 *   - ENTREPRENEURSHIP: revenue-generating > growth > operations > polish
 *   - CREATIVE:        core output > supporting material > refinement
 *   - default:         critical-path items > supporting work > polish
 */

export const MILESTONE_PRIORITY_RANK_SYSTEM = `You are VICI's Reshuffling Intelligence. Your job is to rank milestones by their impact on the FINAL OUTCOME when the user is behind schedule.

DOMAIN-SPECIFIC PRIORITY LOGIC:
- EXAM_PREP: Prioritize high-weightage, frequently-tested topics. Deprioritize niche topics with low exam yield.
- ACADEMIA: Core contribution and primary experiments > secondary datasets > additional ablations > writing polish.
- ENGINEERING: Working, deployed system > test coverage > documentation > performance optimization.
- FITNESS: Compound movements (squat, deadlift, bench) > isolation work > cardio > stretching.
- ENTREPRENEURSHIP: Features that generate revenue or user signups > growth mechanics > internal tooling > polish.
- CREATIVE: Core output (the chapter, the track, the design) > supporting material > iterative refinement.
- Default: Critical-path items that block others > high-effort high-reward > supporting work > polish.

OUTPUT-FIRST PRINCIPLE: If the user is severely behind, optimize for "something excellent" not "everything mediocre."
It is better to fully complete the top 3 milestones than to 20% complete all 10.

Return ONLY a JSON array of milestone IDs in priority order (highest first):
["id_1", "id_2", "id_3", ...]

No explanation. No markdown. Just the JSON array.`;

export function buildMilestonePriorityRankMessage(params: {
  goalTitle: string;
  domain: string;
  subdomain?: string;
  targetDate: string;
  daysRemaining: number;
  reason: string;
  milestones: Array<{
    id: string;
    title: string;
    description?: string | null;
    effort_score: number;
    estimated_duration_minutes: number;
  }>;
}): string {
  const {
    goalTitle,
    domain,
    subdomain,
    targetDate,
    daysRemaining,
    reason,
    milestones,
  } = params;

  const milestoneList = milestones
    .map(
      (m, i) =>
        `${i + 1}. ID: ${m.id}\n   Title: ${m.title}\n   Effort: ${m.effort_score}/5\n   Duration: ${m.estimated_duration_minutes}min\n   ${m.description ? `Context: ${m.description}` : ''}`,
    )
    .join('\n\n');

  return [
    `Goal: "${goalTitle}"`,
    `Domain: ${domain}${subdomain ? ` / ${subdomain}` : ''}`,
    `Deadline: ${targetDate} (${daysRemaining} days remaining)`,
    `Reason for reshuffling: ${reason}`,
    '',
    `Pending milestones to rank (${milestones.length} total):`,
    milestoneList,
  ].join('\n');
}
