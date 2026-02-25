# **VICI Technical Context (State Machine)**

*🤖 CLAUDE CODE INSTRUCTION: You MUST update this file immediately after completing any coding task, migration, or architectural decision. This is your persistent memory across sessions.*

## **📍 Current Execution State**

* **Active Sprint:** Sprint 3
* **Active Day:** Day 11 (Day 10 COMPLETE)
* **Current Task:** Community Matching
* **Blockers/Errors:** None.
* **Last Updated:** 2026-02-25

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
| `public/index.html` | Demo UI — auth + CRUD + SSE test + milestone completion + reshuffle + calendar |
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

# Email (Sprint 3)
RESEND_API_KEY=
```

## **🤖 LLM Routing Architecture**

| Tier | Task Type | Model | Provider | UX Pattern |
| :---- | :---- | :---- | :---- | :---- |
| **Tier 1** | MEMORY_DENSITY_GATE, INTENT_CLASSIFY, NUDGE_TEXT, SKILL_LEVEL_EVAL, MILESTONE_PRIORITY_RANK | gpt-4o-mini | OpenAI | Instant |
| **Tier 2** | CHAT_RESPONSE, MEMORY_SYNTHESIS, INSIGHT_GENERATION, EMAIL_DRAFT, DAILY_SCHEDULE | gpt-4o-mini | OpenAI | Standard |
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
* [ ] tasks, task_handoffs
* [ ] matches, cohorts, circles
* [ ] agentic_tasks, agentic_permissions
* [ ] daily_analytics, notifications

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
