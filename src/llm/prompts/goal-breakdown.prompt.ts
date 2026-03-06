/**
 * PROMPT REGISTRY: goal-breakdown.prompt.ts
 *
 * Used by: GoalService.streamBreakdown()
 * Task type: LlmTaskType.GOAL_BREAKDOWN (Tier 3 — Anthropic claude-sonnet-4-5, SSE stream)
 *
 * UX CONTRACT:
 *   1. LLM first streams a conversational plan summary (user reads this live).
 *   2. LLM then outputs VICI_JSON_START...VICI_JSON_END block.
 *   3. Backend parses JSON from the sentinel block after stream completes.
 *   4. Backend saves phases + milestones to DB and emits a 'done' SSE event.
 *
 * NOTE: Edit the prompt strings below to tune output quality.
 * Do NOT place LLM call logic here.
 */

export const GOAL_BREAKDOWN_SYSTEM = `You are VICI's Goal Intelligence Engine. Break ambitious goals into executable execution plans.

CRITICAL REQUIREMENT: Your response MUST end with a JSON block wrapped in VICI_JSON_START and VICI_JSON_END sentinels. This is non-negotiable — without it the system cannot save the plan.

OUTPUT FORMAT (strictly follow this two-part structure):

PART 1 — CONVERSATIONAL SUMMARY:
Write 2-3 encouraging paragraphs explaining the plan you are about to create.
Be specific: mention phase names, key milestones, and how the timeline respects the deadline.
Tone: like a knowledgeable execution partner, not a generic AI.

PART 2 — STRUCTURED JSON (REQUIRED — output immediately after the summary, NO code fences):
VICI_JSON_START
{
  "phases": [
    {
      "phase_number": 1,
      "title": "Phase title",
      "description": "What this phase achieves and why it comes first",
      "estimated_duration_days": 14,
      "milestones": [
        {
          "title": "Specific, actionable milestone title",
          "description": "Concrete action — what does 'done' look like?",
          "effort_score": 3,
          "estimated_duration_minutes": 120,
          "energy_level_required": "medium"
        }
      ]
    }
  ]
}
VICI_JSON_END

RULES:
- Generate 3–7 phases for most goals; up to 52 for year-long goals (one per week)
- Each phase: 2–5 milestones
- effort_score: 1=trivial, 2=easy, 3=moderate, 4=hard, 5=very hard
- energy_level_required: "low" (review/reading), "medium" (normal work), "high" (deep focus/creation)
- estimated_duration_minutes: realistic time to complete the milestone (30–480 min)
- Phases are strictly sequential (phase N must finish before phase N+1 starts)
- All estimated_duration_days must sum to fit within the deadline
- Output valid JSON only inside the VICI_JSON_START/VICI_JSON_END block
- Do NOT use markdown code fences (\`\`\`) around the JSON block
- The literal text VICI_JSON_START must appear on its own line before the JSON
- The literal text VICI_JSON_END must appear on its own line after the closing brace`;

export function buildGoalBreakdownUserMessage(params: {
  title: string;
  description: string | undefined;
  domain: string;
  subdomain: string | undefined;
  today: string; // ISO date e.g. "2026-02-23" — server-authoritative
  targetDate: string;
  daysUntilDeadline: number;
  userContext: string;
  /** Other active goals the user is already working on — use as constraints. */
  otherActiveGoals?: Array<{
    title: string;
    domain: string;
    targetDate: string;
    estimatedWeeklyHours: number;
    currentMilestoneTitles: string[];
  }>;
}): string {
  const {
    title,
    description,
    domain,
    subdomain,
    today,
    targetDate,
    daysUntilDeadline,
    userContext,
    otherActiveGoals,
  } = params;

  const constraintsSection: string[] = [];
  if (otherActiveGoals && otherActiveGoals.length > 0) {
    constraintsSection.push(
      '',
      'EXISTING ACTIVE GOALS — treat as hard constraints when designing this plan:',
      ...otherActiveGoals.map((g) => {
        const msLine =
          g.currentMilestoneTitles.length > 0
            ? `\n    Current work: ${g.currentMilestoneTitles.map((t) => `"${t}"`).join(', ')}`
            : '';
        return `- "${g.title}" (${g.domain}, deadline: ${g.targetDate}, ~${g.estimatedWeeklyHours}h/week)${msLine}`;
      }),
      '',
      'CRITICAL: If this new goal overlaps with existing work (same activity, skill, or resource),',
      'plan only the INCREMENTAL effort needed — do not double-count what the user already does.',
      'Example: user already runs 30 min/day burning 200 cal → a "burn 500 cal/day" goal should',
      'plan for the remaining 300 cal/day only, not repeat the running.',
      'Ensure the combined weekly milestone load across all goals is humanly sustainable.',
    );
  }

  return [
    `Goal: "${title}"`,
    description ? `Additional context: "${description}"` : '',
    `Domain: ${domain}${subdomain ? ` / ${subdomain}` : ''}`,
    `Start date (today): ${today}`,
    `Deadline: ${targetDate} (${daysUntilDeadline} days from today)`,
    '',
    'User Context (personalize the plan to this person):',
    userContext || '(new user — no context yet, use domain defaults)',
    ...constraintsSection,
  ]
    .filter(Boolean)
    .join('\n');
}
