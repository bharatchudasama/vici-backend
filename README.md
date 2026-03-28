# VICI Backend

**AI Execution Partner + Agentic Assistant** — NestJS API powering goal execution, agentic workflows, community, and integrations.

---

## If you just cloned this repo

**Read in this order:**

| File | What it tells you |
|------|------------------|
| `CLAUDE.md` / `CODEX.md` / `AGENTS.md` | Rules, tech stack, git workflow — pick the file matching your AI tool |
| `context.md` | Current project state — what's built, what's broken, what's next |
| `plan.md` | 30-day sprint checklist by workstream — find your tasks here |
| `docs/superpowers/specs/2026-03-27-production-sprint-design.md` | Full feature spec — schemas, day-by-day breakdown, cross-team dependencies |
| `VICI_Product_Constitution_v2_1.md` | Product law — if a feature isn't here, don't build it |
| `docs/ROADMAP.md` | What comes after the 30-day sprint |

---

## What is VICI?

The first persistent execution layer for ambitious goals. Not a task manager, not a chatbot — an AI that owns your goal, breaks it down, executes peripheral work autonomously, adapts when life disrupts, and connects you with people who've done it before.

**Core capabilities:**
- Goal decomposition → phases → milestones → tasks (AI-generated, user-validated)
- Agentic execution — runs tools (web search, code, documents, integrations) autonomously
- Adaptive reshuffling — when you fall behind, VICI adjusts the plan automatically
- Community matching — connects users with people ahead on similar goals
- Enterprise team collaboration — cohorts as shared workspaces with hierarchical roles

---

## Two Repos

| Repo | Stack | Purpose |
|------|-------|---------|
| `vici-backend` (this) | NestJS v11, TypeScript, Supabase, Redis | API, agent engine, all business logic |
| `vici-frontend` | Flutter, Dart, Riverpod | iOS, Android, macOS, Windows app |

Each team member works on **both repos** for their feature — backend endpoints + Flutter screens.

---

## Team & Workstreams

| Workstream | Scope | Modules |
|-----------|-------|---------|
| **Goals/Tasks** | Todoist/Trello-level task management — NLP input, tags, filters, reminders, team collab | `src/goals/`, `src/tasks/`, `src/calendar/`, `src/reshuffling/` |
| **Community** | Usable social — blocking, media, read receipts, profiles, cohort hierarchy | `src/community/`, `src/messaging/` |
| **Agent (Rudra)** | 32+ tools, OAuth integrations, Telegram, proactive intelligence, push infra | `src/agentic/`, `src/integrations/`, `src/llm/`, `src/memory/` |

---

## Tech Stack

```
Runtime:     Node.js 20, NestJS v11, TypeScript (strict)
Database:    Supabase (PostgreSQL) — raw SQL migrations via Supabase CLI
Cache:       Upstash Redis (serverless)
Queues:      BullMQ
AI:          OpenAI (gpt-4o-mini, embeddings) + Anthropic (claude-haiku)
Memory:      Mem0 API
Auth:        Supabase Auth + JWT
Deploy:      Railway (Phase 1), AWS ECS Fargate (Phase 2, Terraform prepared)
```

**Critical rule:** ALL LLM calls go through `src/llm/llm-router.service.ts` only. Never import AI SDKs in feature modules.

---

## Local Development

```bash
# 1. Install dependencies
npm install

# 2. Copy env and fill in values
cp .env.example .env

# 3. Start Supabase locally
supabase start

# 4. Run migrations
supabase db push

# 5. Start dev server
npm run start:dev
```

Minimum env vars to run: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `DATABASE_URL`, `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `UPSTASH_REDIS_IOREDIS_URL`, `MEM0_API_KEY`

---

## Git Workflow

```
main      ← production, protected, auto-deploys to Railway
  └── develop ← integration/staging, ALL PRs target here
       └── {workstream}/{feature}  ← your working branch
```

1. Branch off `develop`: `git checkout develop && git pull && git checkout -b goals/my-feature`
2. Work, commit with conventional commits (`feat:`, `fix:`, `chore:`)
3. Push + open PR targeting `develop`
4. 1 approval + CI passing → merge
5. `develop` → `main` on Fridays after smoke test

CI checks on every PR: `tsc --noEmit` + `eslint` + `npm run build`

---

## Key Files

```
src/llm/llm-router.service.ts           ← THE ONLY LLM entry point
src/agentic/agent-runner.service.ts     ← Agent execution loop
src/agentic/tools/                      ← Tool definitions (23 → 55+)
src/agentic/tool-pipeline/              ← 6-wrapper tool execution pipeline
src/llm/prompts/                        ← All LLM prompt templates
context.md                              ← Current project state (update after every task)
plan.md                                 ← Sprint checklist (check off completed items)
VICI_Product_Constitution_v2_1.md       ← Product spec (source of truth)
docs/ROADMAP.md                         ← Long-term product vision
```

---

## Running Tests

```bash
# E2E workflow tests (5 scenarios, 63 assertions)
node test-workflow.mjs

# Agentic integration tests
node test-agentic.mjs

# TypeScript check
npx tsc --noEmit
```

---

## API Overview

All endpoints prefixed `/api/v1/`.

| Area | Key Endpoints |
|------|--------------|
| Auth | `POST /auth/register`, `POST /auth/login`, `GET /auth/me` |
| Goals | `POST /goals` (SSE streaming), `GET/PATCH/DELETE /goals/:id` |
| Tasks | `GET /tasks/today`, `POST /tasks/parse` (NLP), `PATCH /tasks/:id/complete` |
| Agent | `POST /agentic/briefs/generate` (202 async), `GET /agentic/tasks` |
| Community | Matching, cohorts, circles, feed — `WS /ws` for real-time |
| Integrations | `POST /integrations/connect/:provider` (OAuth via Nango) |
| Home | `GET /home` (11 card types) |

---

## Deployment

**Railway (production):** Push to `main` triggers auto-deploy. Health: `GET /health`.

**AWS ECS (Phase 2):** Terraform in `/terraform/` — prepared, not yet applied. Zero-downtime cutover when scale demands.
