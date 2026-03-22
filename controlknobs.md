# VICI Control Knobs

All tweakable parameters that affect VICI's behaviour — organised by subsystem.
Changes marked **[DB]** take effect at runtime without redeployment (stored in DB or env).
All others require a code change + redeploy.

---

## 1. LLM Models & Routing

**File:** `src/llm/llm-router.service.ts` (lines 16–23)

| Constant | Current Value | Effect |
|---|---|---|
| `OPENAI_CHAT_MODEL` | `'gpt-4o-mini'` | Model for Tier 1 + Tier 2 tasks and agentic loop (when AGENTIC_PROVIDER='openai') |
| `ANTHROPIC_CHAT_MODEL` | `'claude-haiku-4-5-20251001'` | Model for Tier 3 SSE streaming and agentic loop (when AGENTIC_PROVIDER='anthropic') |
| `OPENAI_EMBEDDING_MODEL` | `'text-embedding-3-small'` | All vector embeddings (memory retrieval, skill cache, tool search, matching) |
| `AGENTIC_PROVIDER` | `'openai'` | Which provider runs the agent tool-use loop. `'openai'` = gpt-4o-mini + tool_calls format. `'anthropic'` = claude-haiku + tool_use format. Swap to `'anthropic'` for stronger reasoning at higher cost. |

### LLM Task Type → Tier Routing

**File:** `src/llm/llm-task-type.enum.ts` + `src/llm/llm-router.service.ts`

| Tier | Task Types | Model | UX Pattern |
|---|---|---|---|
| **1** | `MEMORY_DENSITY_GATE`, `INTENT_CLASSIFY`, `NUDGE_TEXT`, `SKILL_LEVEL_EVAL`, `MILESTONE_PRIORITY_RANK`, `TAG_EXTRACTION` | gpt-4o-mini | Instant (<1s) |
| **2** | `CHAT_RESPONSE`, `MEMORY_SYNTHESIS`, `INSIGHT_GENERATION`, `EMAIL_DRAFT`, `DAILY_SCHEDULE`, `CHAT_ASSIST`, `TASK_BREAKDOWN`, `INTENT_PARSE`, `CRITIC_CHECK`, `DISCOVERY_QUERY`, `PLAYBOOK_GENERATE` | gpt-4o-mini | Standard |
| **3** | `GOAL_BREAKDOWN`, `PLAN_RESHUFFLE`, `GROWTH_SCORE_QUALITY`, `GRAPH_PLAN` | claude-haiku | SSE stream |
| **4** | `AGENTIC_EMAIL`, `AGENTIC_DOCUMENT`, `AGENTIC_RESEARCH` | claude-haiku + tools | 202 → BullMQ async |
| **Embed** | `EMBEDDING` | text-embedding-3-small | Sync |

To route a task type to a different model, edit the `OPENAI_TASK_TYPES` / `ANTHROPIC_TASK_TYPES` sets in `llm-router.service.ts`.

---

## 2. System Prompts

All prompts live in `src/llm/prompts/`. Edit the exported function in each file to change what the LLM receives.

| File | Used By | Purpose & Levers |
|---|---|---|
| `goal-validation.prompt.ts` | `GoalsService.validateAndInferGoal()` | Clarity gate (is goal specific enough?), feasibility gate (is timeline realistic?), domain inference (11 domains). Tune: strictness of clarity bar, how aggressive the feasibility rejection is, domain classification edge cases. |
| `goal-breakdown.prompt.ts` | `GoalsService.streamBreakdown()` | Converts goal → phases → milestones JSON. Tune: number of phases, milestone granularity, effort scoring (1–5), how structured vs creative the plan is. Uses `VICI_JSON_START/END` sentinels for parsing. |
| `task-breakdown.prompt.ts` | `TasksService.generateWeekTasks()` | Milestones → tasks + habits for the current week. Tune: task vs habit balance, specificity of task descriptions, `due_at` assignment logic, recurrence rules. |
| `skill-level.prompt.ts` | `SkillTrackerService.evaluateAndCache()` | Milestone title → level jump integer (1–10). Tune: what scores as beginner (1–3) vs advanced (7–10), domain weighting. |
| `milestone-priority-rank.prompt.ts` | `ReshufflingService` | Ranks milestones by strategic importance. Tune: prioritisation criteria (deadlines vs impact vs dependencies). |
| `daily-schedule.prompt.ts` | `ReshufflingService` | Assigns milestones to calendar time slots. Tune: how aggressively it fills the calendar, respect for energy patterns, buffer time preferences. |
| `chat-assist.prompt.ts` | `ViciChatService.handleViciMention()` | VICI in-chat @ mention responses. Tune: tone (coaching vs peer), depth of response, memory context injection format, whether it asks clarifying questions. |
| `chat-response.prompt.ts` | Conversational reply endpoint | General conversational tone. Tune: warmth, brevity, response format. |
| `intent-parser.prompt.ts` | `IntentParserService` | Extracts structured `TaskIntent` from a raw user task string. Tune: intent categories, confidence thresholds, how it handles ambiguous tasks. |
| `task-graph-planner.prompt.ts` | `TaskGraphPlannerService` | Converts intent → DAG of capability nodes. Tune: how it splits tasks into subtasks, node granularity, dependency edges. |
| `critic.prompt.ts` | `CriticService` | Verifies artifact quality against the original intent. Tune: evaluation criteria, strictness of the quality bar. |
| `discovery-query.prompt.ts` | `DiscoveryEngineService` | Expands a capability description into npm/PyPI search terms. Tune: how many candidates it suggests, specificity vs breadth. |
| `agentic-system.prompt.ts` | `AgentRunnerService` (injected as system prompt) | The core identity + behavioural constitution of the VICI agent. Tune: persona, output format requirements (JSON `output_type`), tool usage philosophy, escalation rules. **This is the most impactful single prompt.** |
| `src/memory/prompts/memory-extraction.prompt.ts` | `MemoryExtractorService` | Extracts storable facts from user messages. Tune: fact granularity, what counts as memorable, filtering noise. |
| `src/community/prompts/tag-extraction.prompt.ts` | `MatchProfileBuilderService` | Extracts skill/interest tags from goal text. Tune: tag vocabulary, number of tags, specificity. |

---

## 3. Agentic Execution

### Agent Loop Limits

**File:** `src/agentic/agent-runner.service.ts`

| Constant | Value | Effect |
|---|---|---|
| `MAX_TURNS` | `50` | Hard stop on agent loop iterations. Increase for complex multi-tool tasks; decrease to save cost. Warning injected at turn 35. |
| `TURN_BUDGET_WARNING_AT` | `35` | Turn at which agent receives "wrap up now" message before hitting MAX_TURNS. |
| `CONTEXT_HARD_LIMIT` | `180,000 chars` | Session aborts if serialised message history exceeds this. Prevents runaway token use. |
| `CONTEXT_SUMMARIZE_AT` | `130,000 chars` | Summarisation is triggered when context reaches this threshold (before hard limit). Lower to summarise earlier and preserve context budget for complex tasks. |

### Token Budgets per LLM Call

**File:** `src/llm/llm-router.service.ts`

| Context | `max_tokens` | Where |
|---|---|---|
| Standard completion (default) | `2048` | Lines 330, 347 |
| Streaming completion (default) | `4096` | Line 361 |
| Agentic step (default) | `4096` | Lines 178, 273 |
| Memory density gate | `1` | Line 137 — binary yes/no only |

Per-call overrides (from service files):

| Task | `max_tokens` | File |
|---|---|---|
| `SKILL_LEVEL_EVAL` | `64` | `skill-tracker.service.ts` |
| `TAG_EXTRACTION` | `256` | `match-profile-builder.service.ts` |
| `MEMORY_EXTRACTION` / `CRITIC_CHECK` / `INTENT_PARSE` / `PLAYBOOK_GENERATE` / `DISCOVERY_QUERY` | `512` | various |
| `GOAL_VALIDATION` / `MEDIA_ANALYSIS` / `MILESTONE_PRIORITY_RANK` | `1024` | various |
| `GRAPH_PLAN` / `TASK_BREAKDOWN` / `DAILY_SCHEDULE` | `2048` | various |

### Loop Detection (Circuit Breaker)

**File:** `src/agentic/tool-pipeline/tool-before-call-hook.ts`

| Constant | Value | Effect |
|---|---|---|
| `LOOP_WINDOW_SIZE` | `30` | Sliding window of tool calls inspected for repetition |
| `LOOP_THRESHOLD` | `3` | If same semantic hash appears ≥3 times → abort with error, directing agent to conclude |
| `TOOL_TOTAL_CAP['web_search']` | `5` | Max web_search calls per session |
| `TOOL_TOTAL_CAP['web_fetch']` | `6` | Max web_fetch calls per session |

**Semantic hashing rules** (what counts as "same call"):
- `create_document` / `draft_email`: hashed on title + subject
- `web_search`: first 80 chars of query
- `web_fetch`: full URL

### Tool Result Truncation

**File:** `src/agentic/tool-pipeline/tool-result-truncation.ts`

| Constant | Value | Effect |
|---|---|---|
| `DEFAULT_MAX_CHARS` | `8000` | Tool output truncated to this before injecting into LLM context. Increase if tools return large payloads that need full context; decrease to save tokens. |

### Tool Risk Tiers (Guardrail)

**File:** `src/agentic/tools/agent-tool.types.ts` + individual tool files

| `riskTier` | Behaviour | Tools |
|---|---|---|
| `0` | Auto-execute, no approval | `file_read`, `web_search`, `web_fetch`, `memory_recall`, `task_list`, `goal_context`, `user_profile`, `search_tools` |
| `1` | Auto-execute | `file_write`, `file_list`, `execute_code`, `memory_store`, `create_document`, `pdf_extract`, `image_analyze`, `mark_task_complete`, `use_tool`, `draft_email` |
| `2` | **Suspends session — awaits user approval** | `send_email`, `spawn_subtask`, `request_user_clarification` |
| `3` | Reserved | — |

Guardrail rule: `tool.riskTier >= 2` triggers suspension. Change the threshold or individual tool's `riskTier` to control what requires approval.

### Capability Router Thresholds

**File:** `src/agentic/capability-router.service.ts`

| Constant | Value | Effect |
|---|---|---|
| `BUILTIN_THRESHOLD` | `0.70` | Similarity ≥ 0.70 → use registered tool directly (confident match) |
| `DISCOVERY_THRESHOLD` | `0.40` | Similarity 0.40–0.70 → run discovery engine to find/install new tool |
| Below `DISCOVERY_THRESHOLD` | — | Fallback to pure LLM (no tool) |

Lowering `BUILTIN_THRESHOLD` makes the agent use registered tools more aggressively. Raising `DISCOVERY_THRESHOLD` reduces discovery attempts (saves cost).

### Critic Quality Gate

**File:** `src/agentic/critic.service.ts`

| Constant | Value | Effect |
|---|---|---|
| `PASS_THRESHOLD` | `0.75` | Artifact score ≥ 0.75 → passes. Lower = more permissive outputs; raise = stricter. |
| `MAX_RETRIES` | `3` | Agent retry cycles if artifact fails critic |
| Critic `max_tokens` | `512` | Length of critic feedback |

### Discovery Engine

**File:** `src/agentic/discovery-engine.service.ts`

| Constant | Value | Effect |
|---|---|---|
| `PROMOTE_THRESHOLD` | `0.60` | Minimum probe score to register a discovered tool in `tool_registry` |
| npm package limit | `3` | Max packages fetched + probed per discovery run |
| PyPI package limit | `3` | Max packages fetched + probed per discovery run |
| Max retries (sandbox) | `2` | Exponential backoff: 3s → 6s |

### Sandbox File Size Limits

**File:** `src/agentic/sandbox.service.ts`

| Bucket | Limit | Effect |
|---|---|---|
| `agentic-outputs` | 52 MB | Agent-generated files (docs, code, data) |
| `user-files` | 100 MB | User uploaded inputs |

---

## 4. Memory System

**Files:** `src/memory/memory.service.ts`, `src/memory/memory-tier.service.ts`, `src/memory/memory-extractor.service.ts`

| Parameter | Value | Effect |
|---|---|---|
| `MEMORY_SIMILARITY_THRESHOLD` | `0.5` | Cosine similarity floor for mem0 fact retrieval. Lower = more (noisier) facts returned; raise = tighter relevance. |
| Memory retrieval limit | `20` | Max facts injected per LLM call. Raise for richer context; reduce to save tokens. |
| Default tiers retrieved | `['core', 'active']` | Archived facts never injected automatically |
| Min content length | `10 words` | Facts shorter than this + no numbers/entities are discarded |
| `active` tier expiry | `75 days` | Facts downgrade to archived after 75 days of no reinforcement |
| `archived` tier expiry | `14 days` | Archived facts are permanently deleted after 14 days |
| `core` tier expiry | Never | Core facts (milestone completions, profile updates) are permanent |

**Source → Tier promotion rules** (`memory-tier.service.ts`):
- `goal_completed`, `milestone_completed`, `profile_update` → always `core`
- `goal_created`, `habit_log` → `active`
- Everything else → `archived` (unless promoted)

---

## 5. Personalization & Skill Tracking

**File:** `src/personalization/skill-tracker.service.ts`

| Parameter | Value | Effect |
|---|---|---|
| `SIMILARITY_THRESHOLD` | `0.76` | Cosine similarity for activity cache hits. Above → cache hit (no LLM call). Below → LLM evaluates new jump. Higher = stricter cache (more LLM calls but more accurate). See [Known Issue](#known-issue) below. |
| First-milestone bonus | `10–12` (random) | Extra jump for the first milestone completed in a new domain/subdomain. Represents entry-level skill gain. |
| Skill jump range | `1–10` | LLM-evaluated complexity jump for subsequent milestones |
| Skill level ceiling | `100` | Clamped at 100 — enforced by `increment_domain_skill_level()` Postgres function |

**Known Issue — Semantic Cache Magnitude Blindness:** `text-embedding-3-small` ignores numeric magnitude. "Run 5k in 30 min" and "Run 5k in 15 min" score 0.90 similarity → same cache entry, wrong jump. Planned fix: strip/bucket numbers before embedding in `resolveJump()`.

---

## 6. Growth Score Formula

**File:** `src/analytics/analytics.service.ts`

```
Growth Score (0–100) =
  skill_component     = (skill_level / 100) × 40        → max 40
  task_component      = min(tasks_completed, 5) / 5 × 30 → max 30
  habit_component     = min(habits_logged, 10) × 2      → max 20
  milestone_component = min(milestones_completed, 1) × 10 → max 10
```

| Component | Weight | Cap | Tune by... |
|---|---|---|---|
| Skill level | 0.40 | 40 pts | Changing skill jump evaluations |
| Daily tasks | 0.30 | 30 pts (at 5 tasks) | Changing the cap (currently 5) |
| Habit logs | 0.20 | 20 pts (at 10 habits) | Changing the cap (currently 10) |
| Milestone | 0.10 | 10 pts (at 1/day) | Binary: did they hit one today? |
| Streak lookback | — | 90 days | Window for streak calculation |

To rebalance components, edit the formula in `analytics.service.ts:computeAndSave()`.

---

## 7. Stagnation Detection

**File:** `src/reshuffling/stagnation.service.ts`

| Trigger | Threshold | Effect |
|---|---|---|
| Consecutive missed `scheduled_blocks` | `≥ 4` | Counts as 1 trigger |
| Weekly slip (missed milestones / planned) | `> 25%` | Counts as 1 trigger |
| Hard deadline slip (days behind / total days) | `> 15%` | Counts as 1 trigger |
| Output-first mode gate | remaining capacity × (5/7) < remaining_milestones × 0.25 | Auto-activates if capacity critically low |
| **Severe** | ≥ 3 triggers OR output_first_mode | Reshuffle required |
| **Moderate** | 2 triggers | User notification |
| **Mild** | 1 trigger | Light warning |
| **None** | 0 triggers | No action |
| History window | `20` consecutive blocks | How far back missed-block detection looks |

---

## 8. Reshuffling & Calendar

**File:** `src/reshuffling/reshuffling.service.ts`

| Constant | Value | Effect |
|---|---|---|
| `AVG_MILESTONES_PER_WEEK` | `3` | Baseline capacity assumption for reshuffle estimates |
| Working days ratio | `5/7` | Used in capacity math (assumes 5-day week) |
| Output-first trigger | `< 25%` capacity remaining | Activates compressed/aggressive mode |

**File:** `src/calendar/calendar.service.ts`

| Constant | Value | Effect |
|---|---|---|
| `WORK_START` | `'09:00'` | Working hours start (free-slot computation) |
| `WORK_END` | `'18:00'` | Working hours end |
| Mock seed patterns | Standup 09:00–09:30, Lunch 12:00–13:00, 1:1 Tue/Thu 14:00–15:00, Team Sync Fri 15:00–16:00 | Used by `POST /calendar/seed` for realistic test events |

---

## 9. Community Feed Algorithm

**Stored in `feed_config` DB table — [DB] all tweakable at runtime without redeployment**

| Parameter | Default | Effect |
|---|---|---|
| `sigmoid_k` | `0.05` | Steepness of sigmoid blend curve. Higher = sharper transition between domain-relevance mode and discovery mode. |
| `sigmoid_midpoint` | `50` | Domain post count at which relevance weight = 50%. User sees roughly equal domain + discovery below this. |
| `max_relevance_cap` | `0.80` | Max weight for in-domain posts. `1 - cap` = minimum discovery floor (currently 20%). |
| `lookback_days` | `14` | Window for counting domain post volume |
| `min_match_similarity` | `0.40` | Minimum cosine similarity for any post to appear in feed |
| `skill_bonus_weight` | `0.10` | Weight of skill-level advantage in match ranking |
| `tag_overlap_weight` | `0.15` | Weight of shared interest-tag overlap |
| `signal_decay_lambda` | `0.03` | Exponential decay for historical engagement signals |

**In-memory scoring** (`feed.service.ts`):
```
recencyDecay = exp(-0.1 × daysAgo)        ← posts lose ~10% recency weight/day
domainBoost  = relevanceWeight (if domain match) or (1 - relevanceWeight) × 0.3
score = recencyDecay + domainBoost
```
The `0.1` decay constant and `0.3` discovery floor multiplier are hardcoded in `feed.service.ts` lines 100–104.

---

## 10. Mentorship Matching

**File:** `src/community/matching.service.ts`
All weights drawn from `feed_config` table **[DB]**

| Parameter | Source | Effect |
|---|---|---|
| `min_match_similarity` | `feed_config` (default 0.40) | pgvector cosine similarity floor for mentor candidates |
| `skill_bonus_weight` | `feed_config` (default 0.10) | Reward for skill level gap (mentor > seeker) |
| `tag_overlap_weight` | `feed_config` (default 0.15) | Reward for shared interest tags |
| Candidate over-fetch | `limit × 5` | Fetches 5× requested matches for in-memory re-ranking |
| Match expiry | Currently: `expireStaleSuggestions()` | Removes stale suggestions; exact expiry window in `matching.service.ts` |

---

## 11. Goals & Tier Quotas

**File:** `src/goals/interfaces/goal.interface.ts`

| Tier | Active Goal Quota | Status |
|---|---|---|
| `free` | `Infinity` | Enforcement inactive — all tiers unlimited |
| `pro` | `Infinity` | — |
| `team` | `Infinity` | — |
| `enterprise` | `Infinity` | — |

To enforce quotas, change the `QUOTA_MAP` values and the check in `GoalsService.checkQuota()`.

---

## 12. Tasks & Habits

**File:** `src/tasks/tasks.service.ts`

| Parameter | Effect |
|---|---|
| `?force=true` on `generate-week` | Bypasses idempotency — re-runs LLM breakdown even if tasks already exist |
| `due_at` field | Optional — tasks work as an unscheduled to-do list without it |
| `auto_verify_enabled` | Schema ready; when `true` + `integration_source` set, external integrations (Apple Health, GitHub) can auto-complete |
| `sequence_number` | Set on insert (0-indexed position in LLM output). `getNextPendingTasksForGoal()` orders by this — guarantees task 1 runs before task 2 etc. Do not manually reassign unless reordering is intentional. |

### Task Chain Behaviour on Failure

**File:** `src/agentic/agentic-queue.processor.ts`

| Scenario | Chain behaviour |
|---|---|
| Task `completed` | Next task queued immediately |
| Task `failed` / `max_turns` | Next task still queued — failure is logged but does not block the pipeline |
| User presses **Stop** (`cancelled`) | Entire chain halted — no further tasks queued |

To make failures halt the chain (stricter mode), remove `advanceChain('failed')` from the `else` branch in `handleAgentRun`.

### Pipeline Mode & Synthesis Report

**File:** `src/tasks/tasks.controller.ts` (`buildTaskPrompt`, `buildSynthesisPrompt`, `queueTaskTriage`)

For multi-step agent pipelines (≥ 2 agent-executable tasks), VICI automatically runs in **pipeline mode**:

| Behaviour | Detail |
|---|---|
| Intermediate tasks | Silent — `create_document` is removed from the toolkit. Tasks save outputs to `/tmp/output/` (auto-uploaded), call `file_write` + `memory_store`, then `mark_task_complete`. No user-facing documents created. |
| Auto-appended synthesis task | After all pipeline tasks complete, a final `REPORT` task runs automatically. It recalls all saved memory and files, loads artifacts via `execute_code`, runs `analyze_image` on plots, then produces ONE comprehensive `create_document` report. |
| Single agent task | No change — produces its own document as usual. |
| User tasks (physical) | Always produce their own personalized action guide regardless of pipeline position. |

**Threshold:** `agentTaskCount >= 2` triggers pipeline mode. Change this in `queueTaskTriage()` to `>= 3` if you want shorter chains to each produce their own report.

**Synthesis report sections** (controlled in `buildSynthesisPrompt`): Overview → Data → Methodology → Results → Visualizations → Key Findings → Recommendations. Edit the section list to add/remove coverage areas.

### generate-week Performance

**File:** `src/tasks/tasks.service.ts:generateWeekTasks()`

Optimisations applied (2026-03-11):
- Goal, milestones, and user profile fetched in **one parallel `Promise.all`** — was 3 sequential round-trips
- Idempotency check **collapsed to one query** — was two (existence check + full fetch)
- Idempotency result now ordered by `sequence_number ASC` (consistent with execution order)

Remaining bottleneck: the TASK_BREAKDOWN LLM call (gpt-4o-mini, `maxTokens: 2048`). Typical latency 4–8 s. Reduce `maxTokens` to 1200 if milestones are few; increase if LLM truncates output.

---

## 13. Supabase SQL Functions (tunable in DB)

These PostgreSQL functions contain business logic. Edit via new migration.

| Function | Location | Logic |
|---|---|---|
| `increment_domain_skill_level(user_id, domain, subdomain, jump)` | `000010` migration | Atomic `LEAST(100, GREATEST(0, level + jump))` — no race conditions |
| `match_activities(query_embedding, threshold, limit)` | `000012` migration | HNSW cosine similarity search on activity cache. The `0.76` threshold is passed from TS code. |
| `match_tools(query_embedding, match_threshold, match_count)` | `000025` migration | Tool registry vector search |
| `deactivate_low_quality_skills()` | `000022` migration | Marks skills with quality_score < threshold as inactive |
| `match_playbooks(query_embedding, match_threshold, match_count)` | `000026` migration | Playbook vector search |
| `match_tools(...)` RPC | `000025` | Called by `ToolRegistryService.searchTools()` |

---

## 14. Environment-Level Controls

These are set in `.env` / Railway env vars — no code change needed **[DB/ENV]**

| Variable | Effect |
|---|---|
| `AGENTIC_PROVIDER` | *(currently hardcoded in TS — move to env to make runtime-switchable)* |
| `ANTHROPIC_API_KEY` | Enables Tier 3/4 calls |
| `OPENAI_API_KEY` | Enables Tier 1/2 calls + embeddings |
| `MEM0_API_KEY` | Enables persistent memory |
| `RESEND_API_KEY` | Enables email sending via `send_email` tool |
| `LAMBDA_SANDBOX_ARN` | Enables code execution sandbox. If absent, `SandboxService` disables gracefully. |
| `LAMBDA_DISCOVERY_ARN` | Enables dynamic tool discovery. If absent, falls back to LLM-only. |
| `UPSTASH_REDIS_IOREDIS_URL` | BullMQ job queues + Socket.io Redis adapter. Use `redis://localhost:6379` for local dev. |

---

## 15. WebSocket & Real-time

**File:** `src/messaging/messaging.gateway.ts`

| Setting | Value | Effect |
|---|---|---|
| Gateway path | `/ws` | Socket.io mount point |
| Briefs namespace | `/briefs` | Agent execution progress events |
| Notification debounce | `5 min per circle per user` | Prevents notification spam for active circle conversations |
| Redis adapter | `UPSTASH_REDIS_IOREDIS_URL` | Enables horizontal scaling on ECS (all instances share socket rooms) |
