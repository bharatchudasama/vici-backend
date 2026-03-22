/**
 * LlmTaskType — controls which model/provider handles each task.
 *
 * Routing rules (injected by session architecture):
 *  - Tier 1 & 2  →  OpenAI  gpt-4o-mini          (micro-logic, chat, synthesis)
 *  - Tier 3 & 4  →  Anthropic  claude-sonnet-4-5  (reasoning, agentic)
 *  - Embeddings  →  OpenAI  text-embedding-3-small
 *
 * Streaming:  Tier 3 tasks MUST use LlmRouterService.stream() → SSE to client.
 * Async:      Tier 4 tasks are enqueued via BullMQ; return 202 Accepted immediately.
 */
export enum LlmTaskType {
  // ── Tier 1: Micro-logic (OpenAI gpt-4o-mini, often max_tokens:1) ──────────
  MEMORY_DENSITY_GATE = 'MEMORY_DENSITY_GATE', // "1" = store, "0" = discard
  INTENT_CLASSIFY = 'INTENT_CLASSIFY', // classify user intent
  TASK_CLASSIFY = 'TASK_CLASSIFY', // meta-prompt stage 1: classify task into TaskCategory (gpt-4o-mini)
  CAPTURE_CLASSIFY = 'CAPTURE_CLASSIFY', // universal capture: classify + propose (task/goal/habit/agent)
  NUDGE_TEXT = 'NUDGE_TEXT', // short motivational nudge
  SKILL_LEVEL_EVAL = 'SKILL_LEVEL_EVAL', // evaluate milestone → integer skill jump (1-10)
  MILESTONE_PRIORITY_RANK = 'MILESTONE_PRIORITY_RANK', // rank milestones by domain-specific importance
  TAG_EXTRACTION = 'TAG_EXTRACTION', // extract structured entity tags from profile/goal text

  // ── Tier 2: Standard interactions (OpenAI gpt-4o-mini) ───────────────────
  CHAT_RESPONSE = 'CHAT_RESPONSE', // conversational reply
  MEMORY_SYNTHESIS = 'MEMORY_SYNTHESIS', // compress raw interactions → facts
  INSIGHT_GENERATION = 'INSIGHT_GENERATION', // explain analytics in natural language
  EMAIL_DRAFT = 'EMAIL_DRAFT', // draft outgoing email body
  DAILY_SCHEDULE = 'DAILY_SCHEDULE', // schedule weekly targets into calendar time slots
  CHAT_ASSIST = 'CHAT_ASSIST', // VICI in-chat contextual assistant (streaming)
  TASK_BREAKDOWN = 'TASK_BREAKDOWN', // milestone list → tasks + habits for intraweek planning

  // ── Tier 3: Complex reasoning (Anthropic claude-sonnet-4-5 — SSE stream) ──
  GOAL_BREAKDOWN = 'GOAL_BREAKDOWN', // goal → phases → milestones JSON
  PLAN_RESHUFFLE = 'PLAN_RESHUFFLE', // adaptive replanning after disruption
  GROWTH_SCORE_QUALITY = 'GROWTH_SCORE_QUALITY', // milestone quality evaluation

  // ── Tier 4: Agentic tool-use (Anthropic claude-sonnet-4-5 — async queue) ──
  AGENTIC_EMAIL = 'AGENTIC_EMAIL', // compose + send email via Resend
  AGENTIC_DOCUMENT = 'AGENTIC_DOCUMENT', // create document → Supabase Storage
  AGENTIC_RESEARCH = 'AGENTIC_RESEARCH', // scan papers, extract insights

  // ── Agentic planning (Tier 2 OpenAI — fast structured outputs) ───────────
  INTENT_PARSE = 'INTENT_PARSE', // extract TaskIntent from raw task string
  CRITIC_CHECK = 'CRITIC_CHECK', // verify artifact against TaskIntent
  DISCOVERY_QUERY = 'DISCOVERY_QUERY', // expand capability query into search terms
  PLAYBOOK_GENERATE = 'PLAYBOOK_GENERATE', // summarize winning tool sequence

  // ── Agentic planning (OpenAI o4-mini — reasoning) ────────────────────────
  GRAPH_PLAN = 'GRAPH_PLAN', // task → DAG of nodes with capabilities (o4-mini)
  AGENT_PROMPT_PLAN = 'AGENT_PROMPT_PLAN', // milestone → precise execution brief for agent (o4-mini)
  EXECUTION_REPORT = 'EXECUTION_REPORT', // synthesize completed session into one report (gpt-4o-mini)

  // ── Vision: image/plot analysis (OpenAI gpt-4o) ──────────────────────────
  IMAGE_ANALYSIS = 'IMAGE_ANALYSIS', // analyze charts/plots/photos from artifacts

  // ── Behavioral synthesis (gpt-4o-mini, Tier 2) ───────────────────────────
  BEHAVIORAL_SYNTHESIS = 'BEHAVIORAL_SYNTHESIS', // behavioral_profiles → Mem0 natural-language facts

  // ── Embeddings (OpenAI text-embedding-3-small) ───────────────────────────
  EMBEDDING = 'EMBEDDING', // memory retrieval & similarity matching
}
