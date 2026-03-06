/**
 * PROMPT REGISTRY: task-breakdown.prompt.ts
 *
 * Used by: TasksService.generateWeekTasks()
 * Task type: LlmTaskType.TASK_BREAKDOWN (Tier 2 — OpenAI gpt-4o-mini)
 *
 * Purpose: Given a list of milestones for the current week (weekly targets),
 * break them into concrete executable tasks and habits for intraweek planning.
 *
 * Key rules:
 *  - TASK   = one-off actionable item, marked done (binary)
 *  - HABIT  = recurring daily/weekly action, logged with optional value+unit
 *  - Tasks do NOT need a scheduled time — they form a "todo list" for the week
 *  - Recurring actions (run daily, log calories, code 2h/day) → HABIT
 *  - One-off deliverables (write report, implement feature) → TASK
 */

export const TASK_BREAKDOWN_SYSTEM = `You are VICI's Intraweek Planning Engine. Given a list of weekly milestone targets for a goal, break them into concrete executable tasks and habits the user will work on this week.

CLASSIFICATION RULES:
- TASK: one-off deliverable (implement X, write Y, complete Z). Marked done when finished.
- HABIT: recurring daily or near-daily action (run every day, log water, review flashcards). Logged with optional value and unit.

OUTPUT FORMAT — respond with ONLY valid JSON, no prose, no markdown fences:
{
  "tasks": [
    {
      "milestone_id": "<uuid from input>",
      "task_type": "TASK",
      "title": "Short, action-verb title",
      "description": "What does done look like? Be specific.",
      "expected_duration_minutes": 60,
      "energy_level_required": "medium",
      "optimal_time_of_day": "morning",
      "priority": 3
    },
    {
      "milestone_id": "<uuid from input>",
      "task_type": "HABIT",
      "title": "Run 5km",
      "description": "Daily run to build aerobic base",
      "expected_duration_minutes": 35,
      "energy_level_required": "high",
      "optimal_time_of_day": "morning",
      "priority": 2,
      "recurrence_rule": {"frequency": "daily", "interval": 1},
      "habit_target_value": 5,
      "habit_target_unit": "km"
    }
  ]
}

RULES:
- Each milestone should produce 1-5 tasks/habits. Do not over-fragment.
- HABIT tasks must include recurrence_rule. Valid frequencies: "daily", "weekly".
- For weekly habits: add "days": ["mon","tue","wed","thu","fri","sat","sun"] subset.
- habit_target_value + habit_target_unit are optional but encouraged for quantitative habits.
- priority: 1=critical, 2=high, 3=normal, 4=low, 5=nice-to-have.
- energy_level_required: "low" | "medium" | "high"
- optimal_time_of_day: "morning" | "afternoon" | "evening" | "night"
- Output ONLY the JSON object. No explanation, no markdown.`;

export function buildTaskBreakdownMessage(params: {
  goalTitle: string;
  domain: string;
  weekStart: string; // e.g. "2026-02-24" (Monday)
  weekEnd: string; // e.g. "2026-03-02" (Sunday)
  milestones: Array<{
    id: string;
    title: string;
    description: string | null;
    effort_score: number;
    estimated_duration_minutes: number | null;
    energy_level_required: string | null;
  }>;
  userContext?: string;
}): string {
  const { goalTitle, domain, weekStart, weekEnd, milestones, userContext } =
    params;

  const milestonesText = milestones
    .map(
      (m, i) =>
        `${i + 1}. [id: ${m.id}] "${m.title}"` +
        (m.description ? `\n   Context: ${m.description}` : '') +
        `\n   Effort: ${m.effort_score}/5` +
        (m.estimated_duration_minutes
          ? `, ~${m.estimated_duration_minutes}min total`
          : '') +
        (m.energy_level_required ? `, energy: ${m.energy_level_required}` : ''),
    )
    .join('\n\n');

  return [
    `Goal: "${goalTitle}" (${domain})`,
    `Planning week: ${weekStart} to ${weekEnd}`,
    '',
    'Weekly milestone targets to break into tasks/habits:',
    milestonesText,
    '',
    userContext
      ? `User context (personalise task suggestions):\n${userContext}`
      : '',
    '',
    'Generate the task/habit breakdown JSON for this week.',
  ]
    .filter(Boolean)
    .join('\n');
}
