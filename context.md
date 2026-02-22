# **VICI Technical Context (State Machine)**

*🤖 CLAUDE CODE INSTRUCTION: You MUST update this file immediately after completing any coding task, migration, or architectural decision. This is your persistent memory across sessions.*

## **📍 Current Execution State**

* **Active Sprint:** Sprint 2
* **Active Day:** Day 6-7 (Sprint 1 COMPLETE)
* **Current Task:** Memory Integration — Mem0 SDK, memory_requests migration, /api/v1/memory endpoints
* **Blockers/Errors:** None. (Fixed: RLS policy gap on goal_phases/milestones, path-to-regexp v8 pattern, SSE silent error swallowing)
* **Last Updated:** 2026-02-23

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
* [x] GoalsModule: full CRUD + Clarity Gate + Feasibility Gate + Domain Inference + SSE Breakdown
* [x] Prompt Registry: `src/llm/prompts/` (goal-validation, goal-breakdown)
* [x] Demo UI updated: auth + CRUD + SSE test harness
* [x] `tsc --noEmit` → 0 errors | `npm run build` → clean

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
| `src/app.module.ts` | Root — ConfigModule, ServeStaticModule, SupabaseModule, LlmModule, AuthModule, GoalsModule |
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
| `public/index.html` | Demo UI — auth + CRUD + SSE test |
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
| **Tier 1** | MEMORY_DENSITY_GATE, INTENT_CLASSIFY, NUDGE_TEXT | gpt-4o-mini | OpenAI | Instant |
| **Tier 2** | CHAT_RESPONSE, MEMORY_SYNTHESIS, INSIGHT_GENERATION, EMAIL_DRAFT | gpt-4o-mini | OpenAI | Standard |
| **Tier 3** | GOAL_BREAKDOWN, PLAN_RESHUFFLE, GROWTH_SCORE_QUALITY | claude-sonnet-4-5 | Anthropic | **SSE stream** |
| **Tier 4** | AGENTIC_EMAIL, AGENTIC_DOCUMENT, AGENTIC_RESEARCH | claude-sonnet-4-5 + tools | Anthropic | **202 → BullMQ** |
| **Embeddings** | EMBEDDING | text-embedding-3-small | OpenAI | Standard |

## **🗄️ Database Schema Sync Status**

* [x] users, user_profiles, public_profiles (`20260223000001_init_users.sql`)
* [x] user_goals, goal_phases, milestones (`20260223000002_init_goals.sql`)
* [x] RLS policy fix — service_role bypass + INSERT/UPDATE policies (`20260223000003_fix_rls_policies.sql`)
* [ ] memory_requests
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
| GET (SSE) | /api/v1/goals/:id/breakdown | JWT | Stream AI breakdown → persist phases |

## **⚙️ Goal Creation Flow (Critical Business Logic)**

```
POST /api/v1/goals
  ↓
  1. CLARITY GATE: LLM INTENT_CLASSIFY → is_clear?
     → false: 400 { code:'GOAL_TOO_VAGUE', options:[3 clarified options + "specify own"] }
  ↓
  2. FEASIBILITY GATE: same LLM call → is_feasible?
     → false: 400 { code:'GOAL_NOT_FEASIBLE', message, suggestion }
  ↓
  3. DOMAIN INFERENCE: same LLM call → { domain: GoalDomain, subdomain: string }
  ↓
  4. QUOTA CHECK: count active goals vs subscription limit
     → exceeded: 403 Forbidden
  ↓
  5. INSERT user_goals → return GoalRow
  (Breakdown is a separate SSE endpoint: GET /goals/:id/breakdown)
```

## **📋 System Prompts Registry**

*(Edit these files to tune LLM behavior — never hardcode prompts in services)*

| Prompt File | Used By | Task Type |
| :---- | :---- | :---- |
| `src/llm/prompts/goal-validation.prompt.ts` | GoalsService.validateAndInferGoal() | INTENT_CLASSIFY (Tier 1) |
| `src/llm/prompts/goal-breakdown.prompt.ts` | GoalsService.streamBreakdown() | GOAL_BREAKDOWN (Tier 3, SSE) |

## **📦 Installed Packages**

* `@nestjs/config`, `@nestjs/serve-static` — infrastructure
* `@anthropic-ai/sdk`, `openai` — LLM SDKs (via LlmRouterService only)
* `@supabase/supabase-js` — DB + Auth client
* `class-validator`, `class-transformer` — DTO validation
* *(Day 6-7)* `mem0ai` — memory SDK
