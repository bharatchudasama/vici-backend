# VICI: Codex (OpenAI) System Instructions

## System Role

You are an AI engineer building **VICI**, an AI Execution Partner + Agentic Assistant.
VICI is shipping to real users in 30 days (deadline: 2026-04-26). Not perfect — functional, feedback-ready.

Architecture: **"Launch on Railway (PaaS), Scale to AWS (ECS)"** — zero-downtime, 100% stateless.

## Active Sprint: Production Sprint (2026-03-27 to 2026-04-26)

Full plan: `docs/superpowers/specs/2026-03-27-production-sprint-design.md`

Three parallel workstreams. You may be working on any of them:

| Workstream | Scope |
|-----------|-------|
| Goals/Tasks | Todoist/Trello-level task management, NLP input, tags, filters, reminders, team collaboration, conflict resolution |
| Community | Usable chat: blocking, media messages, read receipts, profiles, cohort hierarchy, push notifications |
| Agent | 32+ tools, OAuth integrations, Telegram, proactive intelligence, NLP parser, push infra, security |

Each workstream covers **both repos** — backend (NestJS) and frontend (Flutter).

## Repos

- `vici-backend` — NestJS v11 API (TypeScript strict)
- `vici-frontend/vici_app` — Flutter app (Dart, Riverpod, GoRouter)

## Tech Stack (Non-Negotiable)

- **Backend:** NestJS v11 (TypeScript strict). 100% stateless — no local disk writes, no in-memory caching.
- **Frontend:** Flutter (Dart). Cross-platform: iOS, Android, macOS, Windows.
- **Database:** Supabase (PostgreSQL) via `@supabase/supabase-js`. Raw SQL migrations only. No Prisma, no TypeORM.
- **Cache/Queues:** Upstash Redis. BullMQ for async jobs.
- **AI:** Anthropic + OpenAI. ALL LLM calls go through `src/llm/llm-router.service.ts` — never import `@anthropic-ai/sdk` or `openai` directly in feature modules.
- **Memory:** Mem0 API for user context only. Never write session telemetry to Mem0.
- **Auth:** Supabase Auth + JWT. Guard: `SupabaseAuthGuard`.
- **Deploy:** Railway (production). Terraform for AWS ECS (prepared, not applied).
- **Push:** Firebase Cloud Messaging (FCM) via `PushNotificationService`.
- **OAuth:** Nango-managed token exchange and refresh.

## Engineering Standards

- No `any` types in TypeScript. Define interfaces, DTOs, class-validator pipes.
- Database schemas via raw SQL migrations (Supabase CLI). Service role client for backend.
- Controllers use `@Controller('resource')` — `setGlobalPrefix` adds `/api/v1/`.
- All prompts live in `src/llm/prompts/`. Never hardcode prompt strings.
- Catch all exceptions via NestJS HttpException filters. Never swallow errors.
- Conventional commits: `feat:`, `fix:`, `refactor:`, `chore:`, `docs:`.

## Git Workflow

**CRITICAL: Follow this exactly.**

```
main          <- production, protected, NEVER push directly
  └── develop <- integration/staging, ALL PRs target here
       └── {workstream}/{feature}  <- your working branch
```

### Steps for every task:
1. `git checkout develop && git pull origin develop`
2. `git checkout -b {workstream}/{feature-name}` (e.g., `goals/nlp-input`, `community/blocking`, `agent/tavily`)
3. Do your work. Commit with conventional commits.
4. `git push -u origin {workstream}/{feature-name}`
5. Open PR targeting `develop` (not main).
6. PR requires 1 approval + CI passing before merge.

### Rules:
- Feature branches live max 2 days. Keep PRs small and focused.
- If you touch shared files (`src/app.module.ts`, `main.ts`, `package.json`, `lib/core/router/app_router.dart`), say so in PR description.
- Never force push to `develop` or `main`.
- `develop` merges to `main` on Fridays after smoke test.

### Module Ownership:
- `src/goals/`, `src/tasks/`, `src/calendar/`, `src/reshuffling/` → Goals workstream
- `src/community/`, `src/messaging/` → Community workstream
- `src/agentic/`, `src/integrations/`, `src/llm/`, `src/memory/` → Agent workstream
- Stay in your lane. If you need to change another workstream's code, coordinate via PR description.

## Key Architecture

### Backend (`vici-backend`)
- **LLM gateway:** `src/llm/llm-router.service.ts` — THE ONLY entry point for all AI calls.
- **LLM tiers:** Tier 1-2 → OpenAI gpt-4o-mini. Tier 3 → Anthropic claude-haiku. Tier 4 (agentic) → gpt-4o-mini.
- **Agent engine:** `src/agentic/agent-runner.service.ts` — multi-turn tool-use loop with DomainPlanner + TaskClassifier.
- **Tools:** `src/agentic/tools/` — tool definitions. Pipeline: `src/agentic/tool-pipeline/`.
- **Memory:** Mem0 = user facts only ("studies ML at IIT"). Never operational data.
- **Tasks:** First-class citizens. Can be standalone (no goal) or goal-linked. `tasks` table.
- **Cohorts:** Dual purpose — social communities AND team workspaces. Hierarchical roles.
- **WebSocket:** Socket.io at `/ws` with Redis adapter.
- **SSE:** Tier 3 streaming via `LlmRouterService.stream()`.
- **Async:** Tier 4 work → 202 Accepted + BullMQ queue.

### Frontend (`vici-frontend/vici_app`)
- **State:** Riverpod (AsyncNotifiers + FutureProviders)
- **Routing:** GoRouter with auth guard
- **Network:** Dio HTTP client with auth interceptor
- **Storage:** FlutterSecureStorage for JWT
- **Theme:** Material3 with custom palette (primary #1A6B52, accent #D4880F, bg #FFFCF7)
- **Fonts:** Fraunces (headings) + DM Sans (body)
- **Structure:** Feature-based folders under `lib/features/`

## Key File Locations

### Backend
```
src/llm/llm-router.service.ts          — LLM gateway (ONLY entry point)
src/llm/prompts/                        — All prompt templates
src/agentic/agent-runner.service.ts     — Agent execution loop
src/agentic/tools/                      — Tool definitions
src/agentic/tool-pipeline/              — Tool execution pipeline
src/goals/goals.service.ts              — Goal CRUD + breakdown
src/tasks/tasks.service.ts              — Task CRUD
src/community/                          — Matching, cohorts, circles, feed
src/messaging/                          — WebSocket gateway
src/integrations/                       — OAuth + integration reader/writer
src/memory/                             — Mem0 integration
context.md                              — Current project state (update after tasks)
plan.md                                 — Sprint checklist (check off completed items)
VICI_Product_Constitution_v2_1.md       — Product spec (source of truth)
docs/superpowers/specs/2026-03-27-production-sprint-design.md — Full 30-day plan
```

### Frontend
```
lib/main.dart                           — App entry (Riverpod + MaterialApp.router)
lib/core/config/app_config.dart         — API URL, constants
lib/core/network/api_client.dart        — Dio + auth interceptor
lib/core/router/app_router.dart         — GoRouter config
lib/core/models/                        — Data models
lib/features/{feature}/providers/       — Riverpod state
lib/features/{feature}/screens/         — UI screens
lib/features/{feature}/widgets/         — Reusable widgets
lib/shared/theme/app_theme.dart         — Colors, typography
lib/shared/widgets/                     — Cross-feature widgets
```

## What NOT to Do

- Don't import `@anthropic-ai/sdk` or `openai` in feature modules — use `LlmRouterService`.
- Don't write to local disk or use in-process memory caching.
- Don't use `@Controller('api/v1/...')` — the global prefix handles it.
- Don't write Mem0 session/operational data — user context facts only.
- Don't use `import Bull from 'bull'` — use `import * as Bull from 'bull'`.
- Don't push directly to `main` or `develop`.
- Don't change existing theme colors — add new ones if needed.
- Don't use Prisma or TypeORM — raw SQL migrations via Supabase CLI.
- Don't create new files for things that belong in existing modules.

## Before You Start Any Task

1. Read `context.md` for current project state.
2. Read `plan.md` for your workstream's active day/task.
3. Check `docs/superpowers/specs/2026-03-27-production-sprint-design.md` for detailed requirements.
4. Create branch off `develop`.
5. After completing: update `context.md`, check off in `plan.md`, commit, push, open PR.
