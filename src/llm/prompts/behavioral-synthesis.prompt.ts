/**
 * BEHAVIORAL_SYNTHESIS prompt
 *
 * Converts raw behavioral_profiles data + recent analytics into
 * 3–5 natural-language facts suitable for Mem0 storage.
 *
 * These facts let the agent answer queries like:
 *   "When does this user work best?"
 *   "Are they ahead or behind schedule?"
 *   "Which days should I avoid scheduling hard tasks?"
 */

export interface BehavioralSynthesisInput {
  preferred_hours: number[];
  skip_hours: number[];
  skip_days: number[];
  high_energy_viable: boolean;
  avg_completion_day_offset: number;
  habit_streaks: Record<string, number>;
  sample_size: number;
  /** Last 30 days of analytics summary (optional) */
  analytics?: Array<{
    date: string;
    task_completion_rate: number;
    streak_days: number;
    growth_score: number;
  }>;
}

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function fmtHour(h: number): string {
  if (h === 0) return '12am';
  if (h === 12) return '12pm';
  return h < 12 ? `${h}am` : `${h - 12}pm`;
}

export function buildBehavioralSynthesisMessage(input: BehavioralSynthesisInput): string {
  const skipHourStr = input.skip_hours.length > 0
    ? input.skip_hours.map(fmtHour).join(', ')
    : 'none';
  const peakHourStr = input.preferred_hours.length > 0
    ? input.preferred_hours.map(fmtHour).join(', ')
    : 'none identified';
  const skipDayStr = input.skip_days.length > 0
    ? input.skip_days.map((d) => DAY_NAMES[d]).join(', ')
    : 'none';
  const offsetStr = input.avg_completion_day_offset < 0
    ? `${Math.abs(input.avg_completion_day_offset).toFixed(1)} days ahead of plan on average`
    : input.avg_completion_day_offset > 0
    ? `${input.avg_completion_day_offset.toFixed(1)} days behind plan on average`
    : 'on schedule on average';

  const activeStreaks = Object.entries(input.habit_streaks)
    .filter(([, v]) => v >= 3)
    .sort(([, a], [, b]) => b - a)
    .slice(0, 3);

  const analyticsNote = input.analytics && input.analytics.length > 0
    ? `\nRecent analytics (last ${input.analytics.length} days):
- Avg task completion rate: ${(input.analytics.reduce((s, r) => s + r.task_completion_rate, 0) / input.analytics.length * 100).toFixed(0)}%
- Avg growth score: ${(input.analytics.reduce((s, r) => s + r.growth_score, 0) / input.analytics.length).toFixed(1)}
- Max streak seen: ${Math.max(...input.analytics.map((r) => r.streak_days))} days`
    : '';

  return `You are generating behavioral memory facts for a productivity AI.
Based on the user's task completion data (${input.sample_size} data points), produce EXACTLY 3–5 concise facts.

Raw data:
- Peak productive hours: ${peakHourStr}
- Low-productivity hours (skip): ${skipHourStr}
- Low-productivity days: ${skipDayStr}
- Schedule pace: ${offsetStr}
- High-energy tasks viable: ${input.high_energy_viable ? 'yes' : 'no (user struggles with high-energy tasks)'}
- Habit streaks (3+ days): ${activeStreaks.length > 0 ? activeStreaks.map(([id, s]) => `habit ${id.slice(0, 8)}: ${s} days`).join(', ') : 'none currently active'}${analyticsNote}

Rules:
1. Each fact must be a standalone sentence a scheduling AI can act on.
2. Use concrete numbers and times — do NOT be vague.
3. Do NOT mention task IDs — describe habits by their streak length only.
4. Do NOT add any preamble, JSON, or markdown — output one fact per line.
5. Output ONLY the facts, nothing else.

Example output:
User consistently skips tasks scheduled before 8am (skip rate > 70%).
Peak productivity window is 9am–11am; schedule deep work there.
User completes milestones 1.8 days ahead of plan on average.
User struggles to complete high-energy tasks — prefer medium-energy scheduling.
User has maintained a 14-day daily habit streak.`;
}
