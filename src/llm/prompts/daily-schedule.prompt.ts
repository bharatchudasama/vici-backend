/**
 * PROMPT REGISTRY: daily-schedule.prompt.ts
 *
 * Used by: ReshufflingService.planWeek()
 * Task type: LlmTaskType.DAILY_SCHEDULE (Tier 2 — gpt-4o-mini, JSON)
 *
 * Purpose: Schedule a week's milestones into specific calendar time slots.
 * Applies productivity principles and energy matching.
 */

export const DAILY_SCHEDULE_SYSTEM = `You are VICI's Daily Scheduling Engine. Schedule weekly targets into specific time slots.

PRODUCTIVITY PRINCIPLES (always apply):
1. Deep work (high energy_level_required) → schedule during the user's peak energy window
2. Light work (low energy_level_required) → afternoon/evening after peak hours
3. Max 90 minutes continuous work on any one task (split longer tasks across days)
4. 15-minute buffer between consecutive tasks
5. Never schedule work in busy/blocked slots
6. Respect the user's declared working hours
7. Spread work across available days — avoid cramming everything on one day
8. If a task is 'high' energy and the user has low sleep energy → schedule it on the best available day, not today

ENERGY MATCHING:
- User energy_patterns: {"morning": "high"|"medium"|"low", "afternoon": ..., "evening": ...}
- "morning" = 6:00–12:00, "afternoon" = 12:00–17:00, "evening" = 17:00–22:00
- Schedule high-effort tasks in the user's high-energy window

OUTPUT FORMAT (JSON array, no markdown, no explanation):
[
  {
    "milestone_id": "uuid",
    "milestone_title": "...",
    "date": "YYYY-MM-DD",
    "start_time": "HH:MM",
    "end_time": "HH:MM",
    "duration_minutes": 90,
    "energy_level": "high",
    "reason": "One sentence: why this slot was chosen"
  }
]

Rules:
- Every milestone in the input must appear in the output at least once
- A milestone may be split across multiple sessions if duration_minutes > 90
- Never schedule outside available slots
- Use 24-hour time format (HH:MM)`;

export interface FreeSlot {
  date: string;
  start_time: string;
  end_time: string;
  duration_minutes: number;
}

export function buildDailyScheduleMessage(params: {
  weekStart: string;
  weekEnd: string;
  milestones: Array<{
    id: string;
    title: string;
    description?: string | null;
    effort_score: number;
    estimated_duration_minutes: number;
    energy_level_required: string;
  }>;
  freeSlots: FreeSlot[];
  energyPatterns: Record<string, string>;
  workingHours: { start: string; end: string };
}): string {
  const {
    weekStart,
    weekEnd,
    milestones,
    freeSlots,
    energyPatterns,
    workingHours,
  } = params;

  const milestoneList = milestones
    .map(
      (m) =>
        `- ${m.title} (ID: ${m.id}, ${m.estimated_duration_minutes}min, energy: ${m.energy_level_required}, effort: ${m.effort_score}/5)${m.description ? `\n  Context: ${m.description}` : ''}`,
    )
    .join('\n');

  const slotList = freeSlots
    .map(
      (s) =>
        `- ${s.date} ${s.start_time}–${s.end_time} (${s.duration_minutes} min free)`,
    )
    .join('\n');

  const energyStr = Object.entries(energyPatterns)
    .map(([period, level]) => `${period}: ${level}`)
    .join(', ');

  return [
    `Week: ${weekStart} to ${weekEnd}`,
    `Working hours: ${workingHours.start}–${workingHours.end}`,
    `User energy patterns: ${energyStr || 'morning: high, afternoon: medium, evening: low (default)'}`,
    '',
    `Milestones to schedule this week (${milestones.length}):`,
    milestoneList,
    '',
    `Available time slots (${freeSlots.length} slots):`,
    slotList ||
      'No pre-computed slots — use working hours minus any busy times.',
  ].join('\n');
}
