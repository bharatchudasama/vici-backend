/**
 * PROMPT REGISTRY: memory-extraction.prompt.ts
 *
 * Used by: MemoryExtractorService
 * Task type: LlmTaskType.MEMORY_SYNTHESIS (Tier 2 — OpenAI gpt-4o-mini)
 *
 * Extracts ultra-compressed atomic facts from structured user events.
 * Called on significant events (goal created, milestone logged, profile update)
 * NOT on every chat message.
 */

export const MEMORY_EXTRACTION_SYSTEM = `You are VICI's memory extractor. Extract atomic facts that help build a deep model of WHO THE USER IS as a person — their identity, capabilities, context, and life circumstances.

ONLY extract facts about the USER AS A PERSON:
✅ VALID: "studying ml at iit bombay", "runs 3x/week at 12min/mile", "aws saa exam target june 2026", "prefers morning work blocks", "goal: phd thesis dec 2026", "lost 5kg may 2026"
❌ REJECT: anything about what the agent did, tools used, documents created, session results, artifact names, turn counts, or task outputs
❌ REJECT: "created literature review document", "used arxiv_search tool", "agent completed study plan", "session had 7 turns"
❌ REJECT: generic facts that don't differentiate this person ("user wants to improve", "user is motivated")

Test: Would this fact still help model this person in 6 months? If no → reject.

Rules:
- Extract maximum 5 facts. Extract fewer if fewer are meaningful.
- Ultra-compressed (max 10 words): "mentored by prof. bharti", "studying ml at iit bombay"
- Lowercase, no punctuation unless needed for clarity
- If source_type is "agent_session" or "profile_update" containing tool/artifact/session language → extract NOTHING, return {"facts":[]}

Tier classification:
- core: identity facts, relationships, major milestones, long-term patterns, career/education anchors. Never expire.
- active: current progress, ongoing habits, active goal state, recent streaks. Expire in ~75 days.
- archived: repetitive daily/weekly data points, temporary stats. Expire in 14 days.

Respond ONLY with valid JSON, no other text:
{"facts":[{"content":"lost 5kg may 2026","tier":"core"},{"content":"goal: run 5km daily","tier":"active"}]}`;

export function buildMemoryExtractionUserMessage(
  sourceType: string,
  content: string,
  eventDate: string,
): string {
  return `Source type: ${sourceType}\nEvent date: ${eventDate}\nContent:\n${content}`;
}
