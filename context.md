# **VICI Technical Context (State Machine)**

*🤖 CLAUDE CODE INSTRUCTION: You MUST update this file immediately after completing any coding task, migration, or architectural decision. This is your persistent memory across sessions.*

## **📍 Current Execution State**

* **Active Sprint:** Sprint 1
* **Active Day:** Day 3-5 (Day 1-2 COMPLETE)
* **Current Task:** DB Migrations (users, user_profiles, user_goals, goal_phases, milestones) + Auth Guard + Goal CRUD
* **Blockers/Errors:** None.
* **Last Updated:** 2026-02-22

## **✅ Completed Milestones**

* [x] NestJS v11 project initialized with strict TypeScript (`strict: true`, `noImplicitAny: true`)
* [x] Multi-stage Dockerfile written (deps → builder → runner, non-root user, HEALTHCHECK)
* [x] docker-compose.yml written (api + redis, `supabase start` separately)
* [x] Supabase CLI initialized (`supabase/config.toml` present)
* [x] LlmModule + LlmRouterService scaffolded at `src/llm/`
* [x] LlmTaskType enum defined (Tier 1-4 + Embeddings)
* [x] `public/index.html` demo test harness created
* [x] `tsc --noEmit` passes with zero errors
* [x] `npm run build` compiles cleanly to `dist/`

## **🏗️ Architecture Matrix**

| Component | Technology | Phase 1 Status | Phase 2 (Scale) Status |
| :---- | :---- | :---- | :---- |
| **Compute** | NestJS (Stateless) | Railway (via Dockerfile) | AWS ECS Fargate (Terraform) |
| **Database** | PostgreSQL | Hosted Supabase | Hosted Supabase (Same DB) |
| **Cache/Queue** | Redis | Upstash (Serverless) | Upstash (Serverless) |
| **Memory** | Mem0 API | Active | Active |

## **📁 Key File Paths**

| File | Purpose |
| :---- | :---- |
| `src/main.ts` | Bootstrap — global prefix `api/v1`, ValidationPipe, CORS, shutdown hooks |
| `src/app.module.ts` | Root module — ConfigModule, ServeStaticModule, LlmModule |
| `src/llm/llm-task-type.enum.ts` | All LLM task types (Tier 1-4 + Embeddings) |
| `src/llm/llm-router.service.ts` | **THE ONLY** place LLM SDKs are called |
| `src/llm/llm.module.ts` | Exports LlmRouterService |
| `public/index.html` | Temporary demo UI served at GET / |
| `Dockerfile` | Multi-stage: deps → builder → runner (non-root, stateless) |
| `docker-compose.yml` | Local dev: api + redis (run `supabase start` separately) |
| `supabase/` | Supabase CLI — migrations go in `supabase/migrations/` |

## **🔑 Environment Variables Map**

*(Ensure these are loaded in ConfigModule before use)*

```env
PORT=3000

# Database & Auth
SUPABASE_URL=https://wxogyejchzbaitdjngqf.supabase.co
SUPABASE_SERVICE_ROLE_KEY=<service-role-key>
DATABASE_URL=  # Supabase connection pooling URL (Supavisor) - use port 6543

# AI Providers (both active - router decides which to use per task)
ANTHROPIC_API_KEY=   # Tier 3/4: claude-sonnet-4-5 (reasoning + agentic)
OPENAI_API_KEY=      # Tier 1/2: gpt-4o-mini (micro-logic, chat) + embeddings

# Memory
MEM0_API_KEY=

# Cache & Queues
UPSTASH_REDIS_REST_URL=
UPSTASH_REDIS_REST_TOKEN=

# Email (Agentic)
RESEND_API_KEY=
```

## **🤖 LLM Routing Architecture**

*Both providers are active. The LlmRouterService (ONLY gateway) decides which model handles each task.*

| Tier | Task Type | Model | Provider | UX Pattern |
| :---- | :---- | :---- | :---- | :---- |
| **Tier 1 — Micro** | Memory gating, intent classify, nudge | gpt-4o-mini | OpenAI | Instant (max_tokens:1 for density gate) |
| **Tier 2 — Standard** | Chat, synthesis, insights, email drafts | gpt-4o-mini | OpenAI | Standard request/response |
| **Tier 3 — Reasoning** | Goal breakdown, reshuffling, growth score | claude-sonnet-4-5 | Anthropic | **SSE streaming → live tokens** |
| **Tier 4 — Agentic** | Email send, doc creation, research | claude-sonnet-4-5 + tools | Anthropic | **202 Accepted → BullMQ async** |
| **Embeddings** | Memory retrieval, similarity matching | text-embedding-3-small | OpenAI | Standard async |

**Router lives at:** `src/llm/llm-router.service.ts`
**All LLM calls MUST go through the router. Never call Anthropic or OpenAI SDKs directly from feature modules.**

### LlmRouterService Public API

| Method | Use For | Returns |
| :---- | :---- | :---- |
| `complete(req)` | Tier 1, 2, 4 | `Promise<string>` |
| `stream(req)` | Tier 3 (SSE) | `AsyncGenerator<string>` |
| `embed(text)` | Embeddings | `Promise<number[]>` |
| `densityGate(msg)` | Memory density check | `Promise<boolean>` |

## **🗄️ Database Schema Sync Status**

*(Check 'x' when migration is written AND applied successfully)*

* [ ] users, user_profiles, public_profiles
* [ ] user_goals, goal_phases, milestones
* [ ] tasks, task_handoffs
* [ ] memory_requests
* [ ] matches, cohorts, circles
* [ ] agentic_tasks, agentic_permissions
* [ ] daily_analytics, notifications

## **🔌 API Routing Table**

*(List all functional REST endpoints here as they are created)*

* GET /health → *(Pending — Day 18, but needed earlier for Railway)*
* *(Add endpoints here as Day 3-5 progresses)*

## **📦 Installed Packages**

* `@nestjs/config` — ConfigModule (env loading)
* `@nestjs/serve-static` — Static demo UI at GET /
* `@anthropic-ai/sdk` — Anthropic Claude (used only via LlmRouterService)
* `openai` — OpenAI GPT + embeddings (used only via LlmRouterService)
* `class-validator` — DTO validation
* `class-transformer` — DTO transformation
* `@supabase/supabase-js` — *(to install on Day 3)*
