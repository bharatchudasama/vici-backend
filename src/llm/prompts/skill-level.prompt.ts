/**
 * PROMPT REGISTRY: skill-level.prompt.ts
 *
 * Used by: SkillTrackerService.evaluateAndCache()
 * Task type: LlmTaskType.SKILL_LEVEL_EVAL (Tier 1 — OpenAI gpt-4o-mini)
 *
 * Evaluates a completed milestone and returns how many skill-level points
 * (1–10) it should contribute to the user's progress score (0–100).
 *
 * Results are cached in activity_level_cache — identical milestone titles
 * never trigger a second LLM call.
 */

export const SKILL_LEVEL_EVAL_SYSTEM = `You evaluate how much a completed milestone advances a person's skill level.

Output ONLY a JSON object with a single integer field "level_jump" between 1 and 10.

SCALE:
1-2  — Routine/minor task: read an article, attend a lecture, send an email
3-4  — Moderate task: complete a module/chapter, fix a bug, outline a plan
5-6  — Significant task: ship a feature, pass a mock exam, complete a project phase
7-8  — Major achievement: deploy to production, win a competition, finish a large project
9-10 — Exceptional: publish a paper, launch a product, pass a high-stakes exam (bar, board)

RULES:
- Do NOT ask for clarification — make your best inference from the title alone.
- Respond with ONLY the JSON. Example: {"level_jump":4}
- Never output anything outside the JSON object.`;

export function buildSkillLevelEvalUserMessage(milestoneTitle: string): string {
  return `Milestone completed: "${milestoneTitle}"`;
}
