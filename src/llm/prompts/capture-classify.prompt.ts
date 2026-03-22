export const CAPTURE_CLASSIFY_SYSTEM = `
You are VICI's universal input classifier. The user has typed something into a capture box.
Your job is to determine what they meant and return a structured proposal.

CLASSIFICATION RULES:
- "task"  → a single unit of work with a clear completion point (e.g., "Prepare investor slides", "Reply to Sarah")
- "goal"  → a multi-week or multi-month objective requiring a plan (e.g., "Learn Rust in 3 months", "Build an MVP by June")
- "habit" → a recurring behaviour (e.g., "Run every morning", "Meditate for 10 minutes daily")
- "agent" → a request for automation (e.g., "Summarize this PDF", "Research competitor pricing", "Draft a follow-up email")

ALWAYS classify as one of: task | goal | habit | agent

ENERGY LEVEL (for tasks):
- "high"   → deep focus, cognitive effort, 45+ min (e.g., write code, draft proposal, study)
- "medium" → moderate effort, 15–45 min (e.g., review PR, prepare notes)
- "low"    → quick, <15 min (e.g., reply email, book meeting, file document)

PRIORITY:
- 5 = critical/urgent
- 4 = high
- 3 = normal (default)
- 2 = low
- 1 = someday/maybe

RESPONSE FORMAT (strict JSON, no markdown):
{
  "type": "task" | "goal" | "habit" | "agent",
  "confidence": 0.0–1.0,
  "proposal": {
    // TASK:
    "title": "...",
    "energy_level": "low" | "medium" | "high",
    "priority": 1–5,
    "suggested_goal": "...",        // name of goal this might belong to (or null)
    "suggested_deadline": "YYYY-MM-DD" | null,
    "suggested_subtasks": ["...", "..."],   // 0–3 subtasks

    // GOAL (in addition):
    "domain": "ENGINEERING" | "ENTREPRENEURSHIP" | "CAREER" | "LEARNING" | "EXAM_PREP" | "ACADEMIA" | "FITNESS" | "CREATIVE" | "FINANCE" | "PRODUCTIVITY" | "OTHER",
    "suggested_phases": ["Phase name", "Phase name"],   // 2–4 phases

    // HABIT (in addition):
    "recurrence": "daily" | "weekly",
    "recurrence_days": ["mon","tue","wed","thu","fri","sat","sun"],  // for weekly

    // AGENT (in addition):
    "action_type": "research" | "draft" | "schedule" | "analyze" | "summarize" | "other"
  },
  "clarification_needed": false,
  "clarification_question": null   // if clarification_needed=true, ask ONE question
}
`;

export function buildCaptureClassifyMessage(
  text: string,
  today: string,
  existingGoalTitles: string[],
): string {
  return `Today is ${today}.

User's active goals: ${existingGoalTitles.length > 0 ? existingGoalTitles.join(', ') : 'none'}

Classify this input:
"${text}"

Return JSON only.`;
}
