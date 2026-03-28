# **VICI Technical Context (State Machine)**

*🤖 CLAUDE CODE INSTRUCTION: You MUST update this file immediately after completing any coding task, migration, or architectural decision. This is your persistent memory across sessions.*

## **📍 Current Execution State**

* **Active Sprint:** Production Sprint (30 days: 2026-03-27 to 2026-04-26). Ship to real users.
* **Active Phase:** Day 1 — Three parallel workstreams starting. See plan.md for per-workstream tasks.
* **Team:** 3 people. Goals/Tasks (Person A), Community (Person B), Agent+Integrations (Rudra).
* **Git workflow:** Feature branches → `develop` → `main`. See CLAUDE.md, CODEX.md, AGENTS.md.
* **Full spec:** `docs/superpowers/specs/2026-03-27-production-sprint-design.md`
* **Blockers/Errors:** None. `tsc --noEmit` → 0 errors (backend). Flutter app builds clean.
* **Last Updated:** 2026-03-27

### **What shipped today (2026-03-27):**
* Production sprint planned: 3 workstreams × 15 build days + 15 polish days
* Git workflow documented: feature branches → develop → main, CODEOWNERS, CI/CD
* Instruction files: CLAUDE.md (updated), CODEX.md (new), AGENTS.md (updated) for backend
* Instruction files: CLAUDE.md, CODEX.md, AGENTS.md for Flutter frontend
* GitHub Actions CI: backend (tsc + lint + build)
* CODEOWNERS for backend
* GitHub setup script: `scripts/setup-github.sh`
* plan.md updated with full 30-day production sprint checklist

### **Previous milestone (Day 20 overflow, 2026-03-22):**
* Agent search quality: DomainPlanner token cap raised 1024→4096, executor prompt self-sufficiency + search retry rules
* Lambda sandbox constraint: prompts correctly say NO internet, mandatory web_search→web_fetch→write_file→execute_code flow
* Pipeline state table: `pipeline_state` migration + `PipelineStateService` + `pipeline_read_state`/`pipeline_write_state` tools + auto-clear on chain completion
* Agent-runner completion_report race condition fixed (atomic update)
* Fitness task classifier: deterministic short-circuit for physical execution tasks (5K run → low agentic value)

## **✅ Completed Milestones**

* [x] NestJS v11 project initialized with strict TypeScript
* [x] Multi-stage Dockerfile + docker-compose.yml
* [x] Supabase CLI initialized
* [x] LlmModule + LlmRouterService (Tier 1-4 + Embeddings)
* [x] Migration 1: `users`, `user_profiles`, `public_profiles`
* [x] Migration 2: `user_goals` (domain enum, proposed_reshuffle_json), `goal_phases` (1-52 sequential), `milestones` (effort_score 1-5)
* [x] SupabaseModule (global, service role client)
* [x] SupabaseAuthGuard (JWT → Supabase Auth → users table lookup)
* [x] AuthModule: POST /auth/register, POST /auth/login, GET /auth/me
* [x] GoalsModule: full CRUD + Clarity Gate + Feasibility Gate + Domain Inference + unified SSE (validate + breakdown in one connection)
* [x] GoalDomain enum expanded to 11 values: ENGINEERING, ENTREPRENEURSHIP, CAREER, LEARNING, EXAM_PREP, ACADEMIA, FITNESS, CREATIVE, FINANCE, PRODUCTIVITY, OTHER
* [x] Prompt Registry: `src/llm/prompts/` (goal-validation, goal-breakdown, memory-extraction)
* [x] Demo UI updated: unified create+stream panel, status chips
* [x] MemoryModule: MemoryExtractorService + MemoryTierService + MemoryService + MemoryController
* [x] mem0ai SDK installed and wired (apiKey config)
* [x] GoalsService fires memory extraction (fire-and-forget) after breakdown done event
* [x] PersonalizationModule: SystemPromptBuilderService + SkillTrackerService
* [x] PATCH /api/v1/goals/:goalId/milestones/:milestoneId/complete — marks complete, fires skill update + memory extraction
* [x] activity_level_cache table — semantic cache (pgvector cosine similarity > 0.85) for milestone→skill jump; "Run 5k" and "Run 5 kilometers" hit the same entry
* [x] increment_domain_skill_level() Postgres function — atomic upsert into user_skill_levels clamped 0–100
* [x] user_skill_levels table — per (user_id, domain, subdomain) skill level replaces global integer
* [x] pgvector extension + embedding vector(1536) on activity_level_cache + match_activities() function + HNSW index
* [x] SKILL_LEVEL_EVAL task type added (Tier 1, gpt-4o-mini)
* [x] **Day 10: Adaptive Reshuffling Engine** (2026-02-25)
  * [x] Migrations: `20260225000013_reshuffle_schema.sql` (ALTER milestones/user_goals), `20260225000014_new_tables.sql` (scheduled_blocks, weekly_outcomes, reshuffle_history, calendar_snapshots)
  * [x] LLM: MILESTONE_PRIORITY_RANK (Tier 1) + DAILY_SCHEDULE (Tier 2) task types + prompts
  * [x] CalendarModule: CalendarService (seedMock, getState, computeFreeSlots, getWeekFreeSlots) + CalendarController
  * [x] ReshufflingModule: StagnationService (rule-based, <100ms) + ConstraintService + ReshufflingService (5-step pipeline) + ReshufflingController
  * [x] GoalsService.savePlan() updated — assigns week_number/week_start/week_end to milestones + seeds weekly_outcomes
  * [x] Energy pattern learning on scheduled_block completion (PATCH /scheduled-blocks/:id/complete)
  * [x] Demo page `/1` updated — Step 6 Reshuffle & Calendar with side-by-side diff UI
  * [x] `tsc --noEmit` → 0 errors
* [x] **Day 11-12: Community Matching** (2026-02-27)
  * [x] Migration `20260226000015_community_matching.sql`: match_profiles, matches, posts, feed_config tables + RLS + HNSW indexes + ALTER user_goals share_activity
  * [x] TAG_EXTRACTION task type (Tier 1, gpt-4o-mini) added to LlmTaskType enum + OPENAI_TASK_TYPES routing
  * [x] CommunityModule: MatchProfileBuilderService + MatchingService + FeedService + SeedService + 3 controllers
  * [x] MatchProfileBuilderService: dual-embedding (expertise_embedding + needs_embedding), TAG_EXTRACTION via LLM, parallel embed/tag generation, upsert with change detection
  * [x] MatchingService: one-directional seeker.needs ↔ candidate.expertise; pgvector fallback scoring; skill_bonus + tag_bonus; 3-component final_score; expireStaleSuggestions
  * [x] FeedService: continuous sigmoid blend (read from feed_config table, zero hardcoded thresholds); autoPost() for goal create/milestone complete events
  * [x] SeedService: 30 archetype users (20 mentors + 10 seekers) with goals, milestones, skills, embeddings, tags, auto-posts
  * [x] GoalsController wired: rebuildProfile() + autoPost() fire-and-forget on goal create, milestone complete
  * [x] AppModule updated — CommunityModule added; GoalsModule imports CommunityModule
  * [x] Demo UI: seed button, match cards with tag overlap, accept/reject, connections, feed, match verification table
  * [x] `tsc --noEmit` → 0 errors
  * [x] **Runtime verification complete** (2026-02-27): all 14 checklist items passing
    * Domain filter: uses `completed_goal_domains @> ARRAY[seekerDomain]` (not active_goal_domain) — mentors have completed goals, not active
    * Rejected matches excluded from re-suggestion (`['suggested','pending','accepted','rejected']` exclusion)
    * Expiry: `expireStaleSuggestions(seekerId)` returns just-expired Set; excluded from same-call upsert
    * accept/reject endpoints return `{ message, status }` JSON (not void)
    * Seed seekers: `free` tier by default; `test_seeker_design_founder` is `pro` (needs cross-domain)
    * `test-community.mjs` idempotent — clears seeker matches at top of each run
* [x] **Day 13: Cohorts & Circles** (2026-02-27)
  * [x] Migration `20260226000016_cohorts_circles.sql`: cohorts, cohort_members, cohort_messages, circles, circle_members, circle_messages, notifications, cohort_join_requests + RLS + triggers
  * [x] `update_cohort_member_count()` Postgres trigger — denormalized member_count, zero app-level counting
  * [x] CohortService: create, join (open/request/invite modes), joinByInviteCode, leave (admin succession), approveRequest, rejectRequest, suggestForGoal (pure SQL), search (ilike), getMine, getById, getMembers, getPendingRequests, getMessages, postMessage
  * [x] CohortController: 13 endpoints (POST /cohorts, GET /cohorts/suggestions, GET /cohorts/search, GET /cohorts/mine, GET /cohorts/:id, POST /cohorts/:id/join, POST /cohorts/join-by-code, POST /cohorts/:id/leave, GET /cohorts/:id/members, GET /cohorts/:id/messages, POST /cohorts/:id/messages, GET /cohorts/:id/requests, POST /cohorts/:id/requests/:id/approve|reject)
  * [x] CircleService: createDmFromMatch (idempotent, match_id FK check), createGroup, addMember, getMyCircles (last message preview), getById, getMessages, sendMessage (notification debounce 5min)
  * [x] CircleController: 5 endpoints (GET /circles, POST /circles, GET /circles/:id, GET /circles/:id/messages, POST /circles/:id/messages, POST /circles/:id/members)
  * [x] NotificationService: create (fire-and-forget safe), listForUser, markRead, markAllRead, getUnreadCount
  * [x] NotificationController: 4 endpoints (GET /notifications, GET /notifications/unread-count, PATCH /notifications/:id/read, POST /notifications/mark-all-read)
  * [x] MatchingService.respondToRequest() updated: on accept → fire-and-forget CircleService.createDmFromMatch() + system intro message + dual notifications
  * [x] GoalsController SSE stream updated: after `done` event emits `{type:'cohort_suggestions', cohorts:[...]}` using CohortService.suggestForGoal(domain)
  * [x] SeedService extended: `seedCohorts()` creates 8 system cohorts with domain-matched members + seed messages; called from seedTestUsers()
  * [x] CommunityModule updated: exports [MatchProfileBuilderService, FeedService, CohortService]; all 6 new services + 3 new controllers registered
  * [x] Demo UI updated: Notifications panel (bell + unread badge), Cohorts panel (search, create, join, messages), Circles panel (list + DM thread + send)
  * [x] `tsc --noEmit` → 0 errors
* [x] **Days 14-17: Channels + WebSocket + Feed Interactions + VICI-in-Chat** (2026-02-27)
  * [x] Migration `20260227000017_cohort_channels.sql`: `cohort_channels` (channel_id, cohort_id, name, type CHECK('text','announcement','forum'), position, is_default); `parent_id`/`reply_count` added to `cohort_messages`; `trg_reply_count` trigger; RLS policies.
  * [x] CohortService updated: `create()` auto-creates #general (is_default=true), #wins, #resources channels. New methods: `createChannel`, `getChannels`, `updateChannel`, `deleteChannel` (cannot delete default), `getDefaultChannel`, `getChannelMessages`, `postChannelMessage` (announcement = admin only), `getThreadReplies`.
  * [x] CohortController updated: POST/GET `/:id/channels`, PATCH/DELETE `/:id/channels/:channelId`, GET/POST `/:id/channels/:channelId/messages`, GET `/:id/channels/:channelId/messages/:msgId/replies`.
  * [x] Migration `20260228000018_e2ee_stubs.sql`: `user_keys` (identity_pubkey, signed_prekey); `encrypted_content`/`ephemeral_pubkey`/`nonce`/`e2ee BOOLEAN` on `circle_messages`; `e2ee_enabled` on `circles`; `is_vici_request`/`vici_query`/`vici_response` on both message tables.
  * [x] `MessagingGateway` at `/ws` (Socket.io): JWT auth on connect; auto-joins `ch:{channelId}`, `circle:{circleId}`, `user:{userId}` rooms; handles `channel:send`, `circle:send`, `typing:start/stop`, `msg:react`; emits `channel:message`, `circle:message`, `typing:*`, `msg:reaction`, `notification:push`, `vici:response`. Redis adapter via `UPSTASH_REDIS_IOREDIS_URL` for multi-instance ECS scaling.
  * [x] `MessagingService`: `sendChannelMessage`, `sendCircleMessage`, `addMessageReaction` — DB writes + room broadcasts.
  * [x] `ViciChatService.handleViciMention()`: extracts `@vici` query, marks `is_vici_request=true`, gathers profile+memory+convo context (DMs: invoking user only), streams `CHAT_ASSIST` response via `broadcastViciToken`, persists VICI reply as system message.
  * [x] `MessagingModule.onModuleInit()` — setter injection: `gateway.setViciChatService(viciChatService)` avoids circular dependency.
  * [x] `CHAT_ASSIST` added to `LlmTaskType` enum (Tier 2, gpt-4o-mini). `LlmRouterService.stream()` async generator added.
  * [x] `src/llm/prompts/chat-assist.prompt.ts` — `buildChatAssistPrompt()` (profile + mem0 + conversation context + query).
  * [x] Migration `20260228000019_feed_interactions.sql`: `post_reactions` (like/fire/insightful/mindblown); `post_comments` (threaded via `parent_id`); `message_reactions` (cohort+circle, adds 'done'); triggers: `trg_post_reaction_counts` (updates `reaction_count` + `top_reactions JSONB`), `trg_post_comment_count`.
  * [x] `FeedInteractionService` + `FeedInteractionController`: POST/DELETE `/posts/:id/react`, GET/POST `/posts/:id/comments`, DELETE `/posts/:id/comments/:commentId`.
  * [x] `FeedService.getFeed()` enriched with `my_reaction` field per post (calls `enrichWithUserReactions()`).
  * [x] npm packages installed: `@nestjs/websockets`, `@nestjs/platform-socket.io`, `socket.io`, `@socket.io/redis-adapter`, `ioredis`.
  * [x] `tsc --noEmit` → 0 errors. Committed + pushed `0073078`.

* [x] **Agent Quality Fixes + Pipeline State** (2026-03-22)
  * [x] DomainPlanner maxTokens 1024→4096 (o4-mini reasoning token budget was causing JSON truncation → parse failure → executor fallback to static prompt)
  * [x] `agentic-system.prompt.ts` Rule 4: Lambda has NO internet (was incorrectly claiming urllib/requests available — root cause of all max_turns failures on data tasks)
  * [x] `executor-system.prompt.ts`: SELF-SUFFICIENCY rule (request_user_clarification only for user decisions), SEARCH QUALITY retry rule (2 different query formulations), SANDBOX CONSTRAINT
  * [x] `task-classifier.service.ts`: deterministic fitness short-circuit (physical execution tasks like "run 5K" bypass LLM classifier → low agentic value)
  * [x] `agent-runner.service.ts`: completion_report race condition fixed — merged into atomic status='completed' update (was fire-and-forget second update, causing null reports)
  * [x] Migration `20260322000044_pipeline_state.sql`: `pipeline_state` table (linked list per goal for chained task data handoff)
  * [x] `PipelineStateService`: read/write/clear methods for pipeline state
  * [x] `PipelineTool`: `pipeline_read_state` + `pipeline_write_state` agent tools (closure pattern, correct execute signature)
  * [x] `AgenticQueueProcessor`: auto-clears pipeline state when final task in chain completes
  * [x] `agentic.module.ts`: PipelineStateService + PipelineTool registered
  * [x] Memory saved: agent improvement roadmap (Tavily, Perplexity, Places API), browser automation → MCP-first strategy

* [x] **Post-MVP: Agent Hardening + Workflow Tests** (2026-03-21)
  * [x] **Tool discovery**: `find_contact` enhanced (Foursquare Places API as Strategy 2, richer Google Places fields), `find_professional` tool added (Hunter.io → Google Knowledge Graph → Brave/DDG fallback). `.env.example` updated with `FOURSQUARE_API_KEY`, `HUNTER_API_KEY`, `GOOGLE_KNOWLEDGE_GRAPH_KEY`.
  * [x] **Graph checklist injection**: `buildGraphChecklist()` in `TaskGraphPlannerService` serializes TaskGraph DAG into numbered execution plan injected into turn-0 prompt so LLM follows the planned order.
  * [x] **Parallel tool dispatch**: Agent runner now uses 3-phase `Promise.all()` — pre-flight (audit) → execute all calls concurrently → post-process sequentially (artifacts, critic, suspension). Suspension guard prevents double-suspension.
  * [x] **goal_id threading fix**: Controller now passes `goalId` into BullMQ job; processor forwards `goalId` to `agentRunner.run()`. Agent now has full goal/milestone context on every run.
  * [x] **spawn_subtask gated off by default**: Added `spawn_subtask_enabled` permission (defaults false) to policy pipeline. `spawn_subtask` filtered from tool list unless explicitly enabled — prevents spurious suspension on normal tasks.
  * [x] **Document enforcement**: When LLM ends loop without calling `create_document` (toolsUsedThisRun > 0 but artifacts empty), agent runner injects forcing message and continues loop. Prevents text-only completions for document tasks.
  * [x] **Mem0 corrected**: Removed session telemetry write from agent runner (was storing tool names, artifact titles, turn counts — operational noise). `memory_store` tool description rewritten: only durable user-context facts (who the user is), not task outputs. `MEMORY_EXTRACTION_SYSTEM` prompt hardened with explicit rejection examples for agent_session/profile_update operational content.
  * [x] **Execution report format**: `generateExecutionReport` system prompt now uses conditional `📄` vs `📋` line depending on whether artifacts were produced — prevents hallucinated artifact claims.
  * [x] **Workflow test suite**: `test-workflow.mjs` — 5 real user scenarios, 63 assertions, 100% pass rate. Each case creates a real VICI goal (SSE) then runs an agent task against it. Checks: document produced, content quality (no placeholders, structured sections, specificity), role-appropriate format, turn budget.
  * [x] **Lambda verified**: `vici-sandbox` (Python 3.12, `print(1+1)` → `{"stdout":"2\n"}`) and `vici-discovery` both live in `ap-south-1`.
  * [x] **Constitution alignment audit**: ~85-88% without integrations. Gaps: prompt injection mitigation, Lambda network isolation, proactive friction detection, silent learning feedback loops, integration write-backs.

* [x] **Day 19: Agentic Execution Engine** (2026-03-03)
  * [x] Migration `20260301000022_agentic.sql`: `skill_registry` (pgvector HNSW, quality_score, source enum), `agentic_tasks` (task_type + classification + status enums, friction_report JSONB, file path arrays), `agentic_permissions` (per-user feature flags + token budget), `daily_briefs` (UNIQUE per user+date). SQL helpers: `match_skills()`, `increment_skill_success()`, `increment_skill_used()`, `deactivate_low_quality_skills()`. Full RLS on all tables.
  * [x] **AgenticModule** (`src/agentic/`): 7 services + 1 controller + 1 WebSocket gateway.
    * `AgenticService` — CRUD for agentic_tasks; `getTokensUsedToday()` for budget enforcement.
    * `SkillRegistryService` — pgvector semantic skill search (`match_skills` RPC), quality tracking (`increment_skill_success/used`, `deactivate_low_quality_skills`), `seedBuiltInSkills()`, skill content auditing.
    * `SandboxService` — AWS Lambda invocation (`@aws-sdk/client-lambda`). Generates pre-signed Supabase Storage URLs for I/O (avoids 6MB payload limit). Gracefully disabled when AWS creds absent. Code safety checker blocks `import requests`, `os.system`, `eval()`, etc.
    * `ProactiveService` — daily execution engine. `runDailyExecution()`: loads context + permissions → token budget check → load tasks → classify each (FULL_EXECUTE/PARTIAL/PREPARE_ONLY/BLOCKED) → execute via agentic tool loop → assemble brief. `runAgenticLoop()`: multi-turn Anthropic tool-use via `LlmRouterService.completeAgenticStep()`. Tools: `task_read`, `memory_search`, `run_code`.
    * `AgenticQueueProcessor` — `@Processor('proactive')` BullMQ worker. Fires WS progress events (`execution_started`, `task_completed`, `execution_completed`/`failed`).
    * `BriefWebSocketGateway` — Socket.io `/briefs` namespace. `subscribe/unsubscribe` events. `emitToBrief(userId, event)` for progress pushes.
  * [x] `LlmRouterService.completeAgenticStep()` — single Anthropic API call step for Tier 4 tool-use. Returns `AgenticStepResult` (stop_reason + text/tool_calls + assistant_content). All SDK usage stays in LlmRouterService.
  * [x] `AgenticCompletionRequest`, `AgenticStepResult`, `AgenticMessage`, `AssistantContentBlock`, `ToolDefinition`, `AgenticToolCall` interfaces added to `llm-request.interface.ts`.
  * [x] **BullMQ root** registered in `AppModule` via `BullModule.forRootAsync()` using `UPSTASH_REDIS_IOREDIS_URL`. `@nestjs/bull` + `bull` + `@aws-sdk/client-lambda` installed.
  * [x] **Terraform** (DO NOT apply): `terraform/lambda/main.tf` (ECR repos + IAM + 2 Lambda functions, NO VPC → $0 NAT), `variables.tf`, `sandbox/Dockerfile` (Python 3.12, pandas/openpyxl/pdfplumber/etc.), `sandbox/index.py` (pre-signed URL I/O), `sandbox/build.sh`, `discovery/Dockerfile` (Node 20, pre-installed CLI), `discovery/index.js` (NPM search + GitHub SKILL.md fetch, domain whitelist), `discovery/build.sh`.
  * [x] **AgenticController** endpoints: `POST /api/v1/agentic/briefs/generate` (202 + BullMQ job), `GET /api/v1/agentic/briefs/today` (cached brief), `GET /api/v1/agentic/tasks` (history), `PATCH /api/v1/agentic/tasks/:id/approve` (PARTIAL draft approval).
  * [x] `tsc --noEmit` → 0 errors.

* [x] **Day 19: Analytics + Agentic Skill Fix** (2026-03-03)
  * [x] Migration `20260303000023_analytics.sql`: `daily_analytics` table (tasks_completed, habits_logged, milestones_completed, skill_level_snapshot, active_streak_days, growth_score NUMERIC 0-100, UNIQUE user+date) + `growth_trend` view (7-day rolling avg) + RLS.
  * [x] **AnalyticsModule** (`src/analytics/`): `AnalyticsService` (computeAndSave, getGrowthSummary, getHistory, computeStreak), `AnalyticsController` (GET /growth, GET /growth/history, POST /growth/compute).
  * [x] Growth Score formula: skill_component (0-40) + task_component (0-30) + habit_component (0-20) + milestone_component (0-10).
  * [x] `/health` endpoint confirmed working for Railway + AWS ALB.
  * [x] Agentic skill matching fixed: `example_queries` field added to `SeedSkillInput` — richer embeddings include example task phrases (e.g. "Analyse experiment CSV results" → final_score=0.549, FULL_EXECUTE). FULL_EXECUTE threshold lowered 0.6→0.43. `SandboxService.findSkills()` wired as discovery fallback in `SkillRegistryService`. Seed endpoint now force-reseeds (DELETE built-in + reinsert).
  * [x] Test results: 50 pass, 0 fail, 3 skip. CSV/PDF/Excel tasks reach FULL_EXECUTE with correct permissions.

* [x] **Agentic System Rebuild — openclaw-aligned** (2026-03-06)
  * [x] Migration `20260306000025_agent_sessions.sql`: drops `skill_registry`, creates `tool_registry` (pgvector HNSW, `match_tools()` RPC, `record_tool_used()` quality metrics), `agent_sessions` (persistent loop state with messages/tool_call_history/artifacts/pending_approval), extends `agentic_permissions` (web_search, file_access, task_write, calendar flags).
  * [x] **Tool types**: `AgentTool` interface (openclaw shape), `AgentToolResult`, `toAnthropicTools()` helper.
  * [x] **@AgentToolProvider decorator**: WeakMap-based metadata (openclaw's pluginToolMeta pattern). NestJS `DiscoveryService` auto-discovers all decorated providers.
  * [x] **Tool Pipeline** (5 wrappers, same order as openclaw): `wrapToolParamNormalization` → `wrapToolWithPermissionGuard` → `wrapToolWithGuardrail` (non-reversible suspension) → `wrapToolWithBeforeCallHook` (SHA256 loop detection, sliding window 30, threshold 5) → `wrapToolWithResultTruncation` (8K chars/block) → `wrapToolWithAbortSignal`. 3-layer policy pipeline.
  * [x] **21 tools discovered**: file_read, file_write, file_list, web_search, web_fetch, execute_code, memory_recall, memory_store, create_document, draft_email, send_email, pdf_extract, image_analyze, task_list, goal_context, user_profile, mark_task_complete, spawn_subtask, request_user_clarification, search_tools, use_tool.
  * [x] **AgentRunnerService**: core loop (25 max turns, context window guard 180K chars, summarize at 130K, per-turn DB persistence).
  * [x] **AgentStateService**: CRUD for `agent_sessions`.
  * [x] **Deleted**: `skill-registry.service.ts`, `proactive.service.ts`.
  * [x] **New endpoints**: POST /agentic/run, GET /agentic/sessions, GET /agentic/sessions/:id, POST /agentic/sessions/:id/approve, POST /agentic/sessions/:id/reject, GET /agentic/tools, POST /agentic/tools/search, POST /agentic/tools/seed.
  * [x] **WebSocket**: new `emitToAgent()` method, `agent:{userId}` room, 7 new event types.
  * [x] **ANTHROPIC_CHAT_MODEL**: `claude-haiku-4-5-20251001` (Tier 3 + agentic when AGENTIC_PROVIDER='anthropic'). **AGENTIC_PROVIDER** is `'openai'` so gpt-4o-mini runs the agent loop in production.
  * [x] Smoke tested: 21 tools seeded, agent ran 3 turns (goal_context → create_document → complete), 10,797 tokens.

## **🏗️ Architecture Matrix**

| Component | Technology | Phase 1 Status | Phase 2 (Scale) Status |
| :---- | :---- | :---- | :---- |
| **Compute** | NestJS (Stateless) | Railway (via Dockerfile) | AWS ECS Fargate (Terraform) |
| **Database** | PostgreSQL | Hosted Supabase | Hosted Supabase (Same DB) |
| **Cache/Queue** | Redis | Upstash (Serverless) | Upstash (Serverless) |
| **Memory** | Mem0 API | Pending (Day 6-7) | Active |

## **📁 Key File Paths**

| File | Purpose |
| :---- | :---- |
| `src/main.ts` | Bootstrap — global prefix `api/v1`, health excluded, ValidationPipe, CORS |
| `src/app.module.ts` | Root — ConfigModule, ServeStaticModule, SupabaseModule, LlmModule, AuthModule, GoalsModule, CalendarModule, ReshufflingModule |
| `src/app.controller.ts` | GET /health |
| `src/supabase/supabase.service.ts` | Singleton Supabase admin client |
| `src/auth/guards/supabase-auth.guard.ts` | JWT validation → users table → AuthUser injection |
| `src/auth/decorators/current-user.decorator.ts` | @CurrentUser() param decorator |
| `src/auth/auth.controller.ts` | register, login, me |
| `src/goals/goals.service.ts` | CRUD + clarity/feasibility gate + quota + SSE breakdown |
| `src/goals/goals.controller.ts` | REST + @Sse breakdown |
| `src/goals/interfaces/goal.interface.ts` | GoalDomain enum, GoalRow, PhasePlan, etc. |
| `src/llm/llm-router.service.ts` | **THE ONLY** LLM gateway |
| `src/llm/llm-task-type.enum.ts` | All task types (Tier 1-4 + Embeddings) |
| `src/llm/prompts/goal-validation.prompt.ts` | Clarity + feasibility + domain inference prompt |
| `src/llm/prompts/goal-breakdown.prompt.ts` | SSE breakdown prompt (VICI_JSON_START sentinels) |
| `src/memory/memory.module.ts` | MemoryModule — exports MemoryService |
| `src/memory/memory.service.ts` | Retrieval + CRUD (list, softDelete, getContextDebug) |
| `src/memory/memory-extractor.service.ts` | extractAndStore() — density gate → LLM extraction → mem0 → shadow write |
| `src/memory/memory-tier.service.ts` | Tier resolution, expiry computation, tag building, density gate |
| `src/memory/memory.controller.ts` | GET /memory, POST /memory/milestone, DELETE /memory/:id, GET /memory/context |
| `src/memory/interfaces/memory.interface.ts` | MemoryTier, MemorySourceType, StoreMemoryPayload, row types |
| `src/memory/prompts/memory-extraction.prompt.ts` | Fact extraction prompt (MEMORY_SYNTHESIS, Tier 2) |
| `src/personalization/personalization.module.ts` | PersonalizationModule — exports SystemPromptBuilderService + SkillTrackerService |
| `src/personalization/system-prompt-builder.service.ts` | Assembles profile + goal + memory context into augmented system prompt |
| `src/personalization/skill-tracker.service.ts` | Milestone completion → activity_level_cache → increment_skill_level() |
| `src/personalization/interfaces/personalization.interface.ts` | UserProfileRow, ActivityLevelCacheRow, SkillLevelEvalResult, BuildSystemPromptOptions |
| `src/llm/prompts/skill-level.prompt.ts` | SKILL_LEVEL_EVAL prompt — milestone title → level_jump JSON (1-10) |
| `src/llm/prompts/milestone-priority-rank.prompt.ts` | MILESTONE_PRIORITY_RANK prompt — rank milestones by priority for COMPRESS strategy |
| `src/llm/prompts/daily-schedule.prompt.ts` | DAILY_SCHEDULE prompt — schedule week's milestones into free calendar slots |
| `src/calendar/calendar.service.ts` | seedMock, getState, computeFreeSlots, getWeekFreeSlots |
| `src/calendar/calendar.controller.ts` | GET /calendar/state, POST /calendar/seed, PATCH /calendar/me/busy-blocks |
| `src/calendar/calendar.module.ts` | CalendarModule — imports AuthModule, exports CalendarService |
| `src/reshuffling/reshuffling.service.ts` | Full 5-step hybrid reshuffle pipeline (stagnation→constraints→solver→LLM rank→proposal) |
| `src/reshuffling/reshuffling.controller.ts` | reshuffle, confirm, reject, diff, plan-week, complete-block endpoints |
| `src/reshuffling/reshuffling.module.ts` | ReshufflingModule — imports AuthModule, LlmModule, CalendarModule |
| `src/reshuffling/stagnation.service.ts` | Rule-based stagnation analysis (<100ms): 3 triggers, 4 severity levels |
| `src/reshuffling/constraint.service.ts` | collectHard (deadline, max consec days) + collectSoft (energy patterns, working hours) |
| `src/community/community.module.ts` | CommunityModule — exports MatchProfileBuilderService + FeedService + CohortService |
| `src/community/match-profile-builder.service.ts` | Dual-embedding profile builder (expertise + needs) + TAG_EXTRACTION |
| `src/community/matching.service.ts` | One-directional semantic matching: pgvector + skill_bonus + tag_bonus; wires CircleService on accept |
| `src/community/feed.service.ts` | Sigmoid-blend community feed (knobs from feed_config table) + autoPost |
| `src/community/seed.service.ts` | Seed 30 archetype test users + 8 cohorts with members + messages |
| `src/community/cohort.service.ts` | Cohort CRUD, join modes, admin succession, suggestForGoal (pure SQL), search |
| `src/community/cohort.controller.ts` | 13 cohort endpoints (create, join, leave, search, messages, requests) |
| `src/community/circle.service.ts` | DM circles (auto from match), group circles, messaging, notification debounce |
| `src/community/circle.controller.ts` | 5 circle endpoints (list, create, messages, members) |
| `src/community/notification.service.ts` | Lightweight create/list/markRead/markAllRead/unreadCount |
| `src/community/notification.controller.ts` | 4 notification endpoints |
| `src/community/matching.controller.ts` | suggestions, accept, reject, respond, connections, requests endpoints |
| `src/community/feed.controller.ts` | GET /feed + POST /posts |
| `src/community/seed.controller.ts` | POST /admin/seed-test-users (no auth) |
| `src/community/prompts/tag-extraction.prompt.ts` | TAG_EXTRACTION prompt (Tier 1, gpt-4o-mini) |
| `src/community/interfaces/` | match-profile, match, feed, seed-archetypes, cohort, circle, notification interfaces |
| `src/community/dto/create-cohort.dto.ts` | CreateCohortDto, JoinByCodeDto, PostMessageDto, JoinRequestDto |
| `src/community/dto/create-circle.dto.ts` | CreateCircleDto, SendMessageDto, AddMemberDto |
| `src/community/dto/feed-interaction.dto.ts` | ReactToPostDto, AddCommentDto |
| `src/community/feed-interaction.service.ts` | react/unreact, add/delete/list comments |
| `src/community/feed-interaction.controller.ts` | /posts/:id/react (POST/DELETE), /posts/:id/comments (GET/POST/DELETE) |
| `src/tasks/tasks.service.ts` | generateWeekTasks (LLM), getTodayTasks, getWeekTasks, createTask, completeTask, logHabit, getHabits, rescheduleTask, deleteTask |
| `src/tasks/tasks.controller.ts` | Tasks + habits endpoints (12 routes) |
| `src/tasks/tasks.module.ts` | TasksModule — exports TasksService |
| `src/tasks/interfaces/task.interface.ts` | TaskRow, HabitLogRow, TaskType, RecurrenceRule, LlmTaskBreakdownResponse |
| `src/tasks/dto/create-task.dto.ts` | CreateTaskDto, UpdateTaskDto, RescheduleTaskDto, LogHabitDto, GenerateWeekTasksDto |
| `src/llm/prompts/task-breakdown.prompt.ts` | TASK_BREAKDOWN prompt — milestones → tasks + habits JSON |
| `src/agentic/tools/base/document.tool.ts` | `create_document` tool — produces AgentArtifact of type 'document', riskTier 1 |
| `src/agentic/tools/base/memory.tool.ts` | `memory_recall` + `memory_store` — store ONLY user-context facts (identity, capability, preferences). NOT task outputs. |
| `src/agentic/tools/base/meta.tool.ts` | `spawn_subtask` (gated behind spawn_subtask_enabled=false), `request_user_clarification`, `reshuffle_plan`, `confirm_reshuffle` |
| `src/agentic/tool-pipeline/tool-policy-pipeline.ts` | 3-layer filter: optional/required, permission gates, spawn_subtask_enabled defaults false |
| `src/memory/prompts/memory-extraction.prompt.ts` | Fact extraction — explicit rejection of operational content (agent_session source type) |
| `test-workflow.mjs` | 5-case E2E workflow test. Usage: `node test-workflow.mjs` or `--case=A`. Prereq: server on :3000. |
| `src/messaging/messaging.gateway.ts` | Socket.io gateway at /ws — JWT auth, room joins, channel/circle/typing/react events |
| `src/messaging/messaging.service.ts` | sendChannelMessage, sendCircleMessage, addMessageReaction |
| `src/messaging/vici-chat.service.ts` | handleViciMention — @vici in channels/DMs, streaming CHAT_ASSIST response |
| `src/messaging/messaging.module.ts` | MessagingModule — setter injection of ViciChatService to avoid circular deps |
| `src/llm/prompts/chat-assist.prompt.ts` | buildChatAssistPrompt() — profile + mem0 + convo context + @vici query |
| `public/index.html` | Demo UI — auth + CRUD + SSE test + milestone completion + reshuffle + calendar + community matching |
| `public/1/index.html` | User flow monitor — 6-step guided demo (Step 6 = Reshuffle + Calendar diff UI) |
| `supabase/migrations/20260223000001_init_users.sql` | users, user_profiles, public_profiles |
| `supabase/migrations/20260223000002_init_goals.sql` | goal_domain enum, user_goals, goal_phases, milestones |
| `supabase/migrations/20260223000003_fix_rls_policies.sql` | service_role bypass policies + user INSERT/UPDATE policies for goal_phases, milestones |

## **🔑 Environment Variables Map**

```env
PORT=3000

# Database & Auth
SUPABASE_URL=https://wxogyejchzbaitdjngqf.supabase.co
SUPABASE_SERVICE_ROLE_KEY=<service-role-key>
DATABASE_URL=postgresql://postgres.<ref>:<pass>@aws-1-ap-south-1.pooler.supabase.com:6543/postgres

# AI Providers
ANTHROPIC_API_KEY=   # Tier 3/4: claude-sonnet-4-5
OPENAI_API_KEY=      # Tier 1/2: gpt-4o-mini + embeddings

# Memory (Sprint 2)
MEM0_API_KEY=

# Cache & Queues
UPSTASH_REDIS_REST_URL=
UPSTASH_REDIS_REST_TOKEN=
UPSTASH_REDIS_IOREDIS_URL=   # rediss://... — used by Socket.io Redis adapter (ioredis-compatible)

# Email (Sprint 4)
RESEND_API_KEY=

# AWS Lambda (Day 19 — Agentic Execution)
AWS_REGION=ap-south-1
AWS_ACCESS_KEY_ID=
AWS_SECRET_ACCESS_KEY=
LAMBDA_SANDBOX_ARN=arn:aws:lambda:ap-south-1:<account-id>:function:vici-sandbox
LAMBDA_DISCOVERY_ARN=arn:aws:lambda:ap-south-1:<account-id>:function:vici-discovery
```

## **🤖 LLM Routing Architecture**

| Tier | Task Type | Model | Provider | UX Pattern |
| :---- | :---- | :---- | :---- | :---- |
| **Tier 1** | MEMORY_DENSITY_GATE, INTENT_CLASSIFY, NUDGE_TEXT, SKILL_LEVEL_EVAL, MILESTONE_PRIORITY_RANK, TAG_EXTRACTION | gpt-4o-mini | OpenAI | Instant |
| **Tier 2** | CHAT_RESPONSE, MEMORY_SYNTHESIS, INSIGHT_GENERATION, EMAIL_DRAFT, DAILY_SCHEDULE, CHAT_ASSIST, TASK_BREAKDOWN | gpt-4o-mini | OpenAI | Standard (WebSocket stream) |
| **Tier 3** | GOAL_BREAKDOWN, PLAN_RESHUFFLE, GROWTH_SCORE_QUALITY | claude-sonnet-4-5 | Anthropic | **SSE stream** |
| **Tier 4** | AGENTIC_EMAIL, AGENTIC_DOCUMENT, AGENTIC_RESEARCH | claude-sonnet-4-5 + tools | Anthropic | **202 → BullMQ** |
| **Embeddings** | EMBEDDING | text-embedding-3-small | OpenAI | Standard |

## **🗄️ Database Schema Sync Status**

* [x] users, user_profiles, public_profiles (`20260223000001_init_users.sql`)
* [x] user_goals, goal_phases, milestones (`20260223000002_init_goals.sql`)
* [x] RLS policy fix — service_role bypass + INSERT/UPDATE policies (`20260223000003_fix_rls_policies.sql`)
* [x] goal_domain enum expanded to 11 values (`20260223000004_update_goal_domain.sql`)
* [x] memory_requests, memory_store, memory_tier enum (`20260223000005_init_memory.sql`)
* [x] memory table RLS fix (`20260223000006_fix_memory_rls.sql`)
* [x] harden all table RLS + memory_store SELECT excludes is_deleted=true (`20260223000007_harden_rls.sql`)
* [x] denormalize user_id onto goal_phases + milestones, O(1) RLS (`20260223000008_denormalize_user_id.sql`)
* [x] skill_level TEXT→INTEGER, activity_level_cache, increment_skill_level() (`20260223000009_personalization.sql`)
* [x] DROP skill_level from user_profiles, CREATE user_skill_levels (domain+subdomain), increment_domain_skill_level() (`20260223000010_domain_skill_levels.sql`)
* [x] RLS for user_skill_levels (`20260223000011_skill_levels_rls.sql`)
* [x] pgvector, embedding vector(1536) on activity_level_cache, match_activities() HNSW (`20260223000012_activity_cache_embeddings.sql`)
* [x] Reshuffle schema: ALTER user_goals + milestones + user_profiles (`20260225000013_reshuffle_schema.sql`)
* [x] New tables: scheduled_blocks, weekly_outcomes, reshuffle_history, calendar_snapshots (`20260225000014_new_tables.sql`)
* [x] Community matching: match_profiles, matches, posts, feed_config (`20260226000015_community_matching.sql`)
* [x] Cohorts, circles, notifications, cohort_join_requests (`20260226000016_cohorts_circles.sql`)
* [x] Cohort channels, cohort_messages thread support (`20260227000017_cohort_channels.sql`)
* [x] E2EE stubs: user_keys, encrypted_content/nonce on circle_messages, vici_* columns (`20260228000018_e2ee_stubs.sql`)
* [x] Feed interactions: post_reactions, post_comments, message_reactions + triggers (`20260228000019_feed_interactions.sql`)
* [x] tasks, habit_logs, task_handoffs + task_id FK on scheduled_blocks (`20260228000021_tasks_habits.sql`)
* [x] post_media — media_type, storage_path, thumbnail_path on posts (`20260228000020_post_media.sql`)
* [x] tasks schedule columns — start_at, recurrence_rule on tasks (`20260228000022_tasks_add_schedule.sql`)
* [x] activity_level_cache similarity threshold update to 0.76 (`20260223000013_update_similarity_threshold.sql`, `20260223000014_update_similarity_threshold_076.sql`)
* [x] skill_registry (OLD), agentic_tasks, agentic_permissions, daily_briefs + SQL helpers (`20260301000022_agentic.sql`)
* [x] daily_analytics, growth_trend view, RLS (`20260303000023_analytics.sql`)
* [x] agentic_tasks CHECK constraint — adds `'sent'` status (`20260303000024_agentic_sent_status.sql`)
* [x] tool_registry (replaces skill_registry), agent_sessions, extends agentic_permissions + match_tools() RPC (`20260306000025_agent_sessions.sql`)
* [x] task_graph_nodes, capability_wins, capability_playbooks, audit_events + match_playbooks() RPC (`20260306000026_agent_planning.sql`)

## **🔌 API Routing Table**

| Method | Path | Auth | Description |
| :---- | :---- | :---- | :---- |
| GET | /health | None | Railway/ALB health check |
| POST | /api/v1/auth/register | None | Create account (Supabase Auth + users table) |
| POST | /api/v1/auth/login | None | Sign in → access + refresh tokens |
| GET | /api/v1/auth/me | JWT | Get authenticated user |
| POST | /api/v1/goals | JWT | Create goal (clarity+feasibility gate, domain inference) |
| GET | /api/v1/goals | JWT | List user's goals |
| GET | /api/v1/goals/:id | JWT | Get goal + phases + milestones |
| PATCH | /api/v1/goals/:id | JWT | Update goal |
| DELETE | /api/v1/goals/:id | JWT | Archive goal (status=abandoned) |
| POST (SSE) | /api/v1/goals | JWT | Validate + stream breakdown in one SSE connection |
| GET (SSE) | /api/v1/goals/:id/breakdown | JWT | Retry stream AI breakdown → persist phases |
| GET | /api/v1/memory | JWT | List user's active+core memories |
| POST | /api/v1/memory/milestone | JWT | Log explicit milestone → triggers extraction (202) |
| DELETE | /api/v1/memory/:id | JWT | Soft-delete memory (core tier: soft only) |
| GET | /api/v1/memory/context | JWT | Debug: return current memory context for user |
| PATCH | /api/v1/goals/:goalId/milestones/:milestoneId/complete | JWT | Mark milestone complete → skill update + memory extraction |
| GET | /api/v1/calendar/state?from=&days= | JWT | Calendar state: busy blocks + free slots |
| POST | /api/v1/calendar/seed | JWT | Seed 14 days of mock calendar events |
| PATCH | /api/v1/calendar/me/busy-blocks | JWT | Update recurring hard-wall busy blocks |
| POST | /api/v1/goals/:id/reshuffle | JWT | Trigger strategic reshuffle → returns proposal (does NOT apply) |
| GET | /api/v1/goals/:id/reshuffle/diff | JWT | Get pending reshuffle diff (old_plan vs new_plan) |
| POST | /api/v1/goals/:id/reshuffle/confirm | JWT | Apply proposal + auto-chain plan-week |
| POST | /api/v1/goals/:id/reshuffle/reject | JWT | Reject proposal — no changes |
| POST | /api/v1/goals/:id/plan-week | JWT | Plan current week via DAILY_SCHEDULE LLM → save scheduled_blocks |
| PATCH | /api/v1/scheduled-blocks/:id/complete | JWT | Mark block complete + energy pattern learning |
| GET | /api/v1/matches/suggestions | JWT | Find top 2 mentorship matches (SQL filter → pgvector → skill bonus → tag bonus) |
| POST | /api/v1/matches/:matchId/accept | JWT | Seeker accepts suggestion → status='pending' |
| POST | /api/v1/matches/:matchId/reject | JWT | Seeker rejects suggestion → status='rejected' |
| POST | /api/v1/matches/:matchId/respond | JWT | Matched user accepts/declines (body: { accept: boolean }) |
| GET | /api/v1/matches/connections | JWT | List all accepted matches for user |
| GET | /api/v1/matches/requests | JWT | List pending requests where user is matched_id |
| GET | /api/v1/feed | JWT | Personalized feed (sigmoid-blend). Query: ?cursor=ISO8601&limit=20 |
| POST | /api/v1/posts | JWT | Create a feed post |
| POST | /api/v1/admin/seed-test-users | None | Seed 30 archetype test users + embeddings + tags + 8 cohorts |
| POST | /api/v1/cohorts | JWT | Create a cohort |
| GET | /api/v1/cohorts/suggestions?domain= | JWT | Suggest 3 cohorts matching a domain |
| GET | /api/v1/cohorts/search?q= | JWT | Search public cohorts |
| GET | /api/v1/cohorts/mine | JWT | List user's cohorts |
| GET | /api/v1/cohorts/:id | JWT | Get cohort details |
| POST | /api/v1/cohorts/:id/join | JWT | Join or request to join a cohort |
| POST | /api/v1/cohorts/join-by-code | JWT | Join via invite code |
| POST | /api/v1/cohorts/:id/leave | JWT | Leave a cohort |
| GET | /api/v1/cohorts/:id/members | JWT | List active members |
| GET | /api/v1/cohorts/:id/messages | JWT | Cohort message feed (cursor-based) |
| POST | /api/v1/cohorts/:id/messages | JWT | Post a message to cohort |
| GET | /api/v1/cohorts/:id/requests | JWT | Pending join requests (admin/mod only) |
| POST | /api/v1/cohorts/:id/requests/:id/approve | JWT | Approve join request |
| POST | /api/v1/cohorts/:id/requests/:id/reject | JWT | Reject join request |
| GET | /api/v1/circles | JWT | List user's circles with last message preview |
| POST | /api/v1/circles | JWT | Create a group circle |
| GET | /api/v1/circles/:id | JWT | Get circle (must be member) |
| GET | /api/v1/circles/:id/messages | JWT | Circle messages (cursor-based) |
| POST | /api/v1/circles/:id/messages | JWT | Send message to circle |
| POST | /api/v1/circles/:id/members | JWT | Add member to group circle |
| GET | /api/v1/notifications | JWT | List notifications (with ?unread_only=true) |
| GET | /api/v1/notifications/unread-count | JWT | Unread count for badge |
| PATCH | /api/v1/notifications/:id/read | JWT | Mark single notification read |
| POST | /api/v1/notifications/mark-all-read | JWT | Mark all notifications read |
| POST | /api/v1/cohorts/:id/channels | JWT | Create a channel in cohort (admin only) |
| GET | /api/v1/cohorts/:id/channels | JWT | List cohort channels |
| PATCH | /api/v1/cohorts/:id/channels/:channelId | JWT | Update channel (admin only) |
| DELETE | /api/v1/cohorts/:id/channels/:channelId | JWT | Delete channel (admin, cannot delete default) |
| GET | /api/v1/cohorts/:id/channels/:channelId/messages | JWT | Channel message feed (cursor-based) |
| POST | /api/v1/cohorts/:id/channels/:channelId/messages | JWT | Post message to channel |
| GET | /api/v1/cohorts/:id/channels/:channelId/messages/:msgId/replies | JWT | Thread replies |
| POST | /api/v1/posts/:id/react | JWT | React to feed post (like/fire/insightful/mindblown) |
| DELETE | /api/v1/posts/:id/react | JWT | Remove reaction from post |
| GET | /api/v1/posts/:id/comments | JWT | List comments on post |
| POST | /api/v1/posts/:id/comments | JWT | Add comment to post |
| DELETE | /api/v1/posts/:id/comments/:commentId | JWT | Delete own comment |
| WS | /ws | JWT (handshake) | Socket.io gateway — channel/circle messaging + VICI streaming |
| POST | /api/v1/goals/:goalId/tasks/generate-week | JWT | LLM breaks this week's milestones → tasks + habits (idempotent; ?force=true to regenerate) |
| GET | /api/v1/tasks/today | JWT | Today's tasks + this week's unscheduled todos (with habit log status) |
| GET | /api/v1/tasks/week?week_start= | JWT | All tasks for a week (defaults to current Monday) |
| GET | /api/v1/tasks/habits | JWT | All active habits (with recurrence rules) |
| POST | /api/v1/tasks | JWT | Manually create a task or habit |
| PATCH | /api/v1/tasks/:id | JWT | Update task (title, status, priority, schedule, auto_verify, integration_source) |
| PATCH | /api/v1/tasks/:id/complete | JWT | Mark a TASK as DONE (binary; use /habits/:id/log for habits) |
| POST | /api/v1/tasks/:id/reschedule | JWT | Intraweek reschedule — change due_at (+ optional start_at) |
| DELETE | /api/v1/tasks/:id | JWT | Delete a task |
| POST | /api/v1/habits/:id/log | JWT | Log a HABIT completion (value + unit optional; upserts on task_id + logged_date) |
| GET | /api/v1/habits/:id/logs | JWT | Habit completion history (last 30 logs) |

## **🔒 Known Safety Gaps (fix before high-stakes writes)**

| Gap | Severity | Fix |
|---|---|---|
| Prompt injection via web_fetch | HIGH | Sanitize fetched HTML before injecting into message history; strip `<script>`, instruction-like patterns |
| Lambda network unrestricted | MEDIUM | Add VPC with no internet egress (or block outbound in security group); outbound only to Supabase + S3 |
| Mem0 poisoning via memory_store | MEDIUM | Already mitigated in description; add server-side fact validator (max 15 words, no URLs, no credential patterns) |
| Token budget not enforced mid-session | LOW | Track running token total in agent loop; abort if exceeds daily_token_budget mid-run |
| Audit trail fire-and-forget | LOW | Make audit.emit() awaited for riskTier >= 2 events |

## **🔌 Integration Status (Sprint Days 21-30)**

| Integration | OAuth | Reader | Agent Tool (read) | Agent Tool (write) | Auto-Verify | Status |
|---|---|---|---|---|---|---|
| GitHub | DONE | DONE | DONE | TODO (Day 21) | TODO (Day 24) | OAuth + read working |
| Strava | DONE | DONE | DONE | N/A | TODO (Day 24) | OAuth + read working |
| Google Calendar | DONE | DONE | DONE | TODO (Day 22) | N/A | OAuth + read working |
| Notion | DONE | DONE | DONE | TODO (Day 28) | N/A | OAuth + read working |
| Linear | DONE | DONE | DONE | TODO (Day 28) | N/A | OAuth + read working |
| Tavily Search | N/A | N/A | TODO (Day 21) | N/A | N/A | Replaces DuckDuckGo |
| Pipeline State | N/A | DONE | DONE | DONE | N/A | Shipped Day 20 |

### Already Built Infrastructure
- `OAuthService` — AES-256-GCM encrypted tokens, auto-refresh, 5 providers
- `IntegrationReaderService` — typed readers for all 5 providers
- `IntegrationTool` (`integration_read`) — agent can read all connected providers
- `integration-sync` cron job — every 6h via ProactiveScheduler
- `integration_tokens` table + migration — stores encrypted tokens + scopes
- Webapp `Settings.tsx` — connect/disconnect UI for all 5 providers
- Tasks: `auto_verify_enabled` + `integration_source` columns ready

## **🧠 Mem0 Contract (IMMUTABLE)**

Mem0 stores **user context only** — who this person is, not what the agent did.

**VALID**: `"studying ml at iit bombay"`, `"runs 3x/week at 12min/mile"`, `"aws saa exam target june 2026"`, `"prefers morning work blocks"`

**NEVER store**: task outputs, document titles, artifact names, tools used, session results, turn/token counts.

`extractAndStore()` is called from:
- `goals.service.ts` — `goal_created` source type ✅
- `goals.service.ts` — `milestone` completion ✅
- `memory.tool.ts` — `memory_store` tool (LLM-initiated, description enforces user-context only) ✅
- ~~`agent-runner.service.ts`~~ — **REMOVED** (was storing operational telemetry) ❌→✅

## **📋 TODO: Tiered Context Injection System**

TODO: Build tiered context injection system — a service that, given a task type and
user ID, assembles the right memory context to inject into each LLM prompt.
Different task types need different memory slices (e.g. goal planning needs fitness +
schedule memories; nudge generation needs habit + mood memories). Also: reference
normalization — resolve "he", "she", "it" in extracted content using message window
before storage. Design this before TasksModule begins.

## **⚙️ Goal Creation Flow (Critical Business Logic)**

```
POST /api/v1/goals  →  SSE stream
  ↓
  1. emit {type:'validating'}
  2. CLARITY + FEASIBILITY + DOMAIN INFERENCE: single LLM call (INTENT_CLASSIFY, Tier 1)
     → vague:      emit {type:'validation_error', code:'GOAL_TOO_VAGUE', options:[...]}  → close
     → infeasible: emit {type:'validation_error', code:'GOAL_NOT_FEASIBLE', ...}         → close
  ↓
  3. QUOTA CHECK → emit {type:'validation_error', code:'QUOTA_EXCEEDED'} → close
  ↓
  4. INSERT user_goals
  5. emit {type:'goal_created', goal:{...GoalRow}}
  ↓
  6. STREAM BREAKDOWN (Tier 3 Haiku): emit {type:'token', text} × N
  ↓
  7. savePlan() → emit {type:'done', goalId, phases:[...]}
  ↓
  8. FIRE-AND-FORGET: MemoryService.extractAndStore({sourceType:'goal_created', ...})
```

## **📋 System Prompts Registry**

*(Edit these files to tune LLM behavior — never hardcode prompts in services)*

| Prompt File | Used By | Task Type |
| :---- | :---- | :---- |
| `src/llm/prompts/goal-validation.prompt.ts` | GoalsService.validateAndInferGoal() | INTENT_CLASSIFY (Tier 1) |
| `src/llm/prompts/goal-breakdown.prompt.ts` | GoalsService.streamBreakdown() | GOAL_BREAKDOWN (Tier 3, SSE) |
| `src/llm/prompts/skill-level.prompt.ts` | SkillTrackerService.evaluateAndCache() | SKILL_LEVEL_EVAL (Tier 1) |

## **📦 Installed Packages**

* `@nestjs/config`, `@nestjs/serve-static` — infrastructure
* `@anthropic-ai/sdk`, `openai` — LLM SDKs (via LlmRouterService only)
* `@supabase/supabase-js` — DB + Auth client
* `class-validator`, `class-transformer` — DTO validation
* *(Day 6-7)* `mem0ai` — memory SDK
* *(Day 15)* `@nestjs/websockets`, `@nestjs/platform-socket.io`, `socket.io`, `@socket.io/redis-adapter`, `ioredis` — WebSocket + Redis adapter
