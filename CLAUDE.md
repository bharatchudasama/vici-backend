# VICI: Claude Code System Instructions

## System Role

You are an AI engineer building **VICI**, an AI Execution Partner + Agentic Assistant.
VICI is shipping to real users in 30 days (deadline: 2026-04-26). Not perfect — functional, feedback-ready.

Architecture: **"Launch on Railway (PaaS), Scale to AWS (ECS)"** — zero-downtime, 100% stateless.

## Active Sprint: Production Sprint (2026-03-27 to 2026-04-26)

- **Days 1-15:** Build phase (feature-complete)
- **Days 16-30:** Polish, testing, bug fixes, deploy

Three parallel workstreams — see `docs/superpowers/specs/2026-03-27-production-sprint-design.md` for the full plan.

| Workstream | Owner | Scope |
|-----------|-------|-------|
| Goals/Tasks | Person A | Todoist/Trello-level task management, NLP, tags, filters, reminders, team collab |
| Community | Person B | Usable chat: blocking, media, read receipts, profiles, cohort hierarchy, push |
| Agent | Rudra | 32+ tools, OAuth integrations, Telegram, proactive intelligence, NLP parser, push infra |

## Immutable Guardrails

1. **Source of Truth:** `VICI_Product_Constitution_v2_1.md` is the law. If unsure, pause and ask.
2. **Tech Stack (non-negotiable):**
   - **Backend:** NestJS v11 (TypeScript strict). 100% stateless — no local disk, no in-memory cache.
   - **Frontend:** Flutter (Dart). Cross-platform: iOS, Android, macOS, Windows. Mobile publishes first.
   - **Database:** Supabase (PostgreSQL) via `@supabase/supabase-js` service role client. Raw SQL migrations only. No Prisma/TypeORM.
   - **Cache/Queues:** Upstash Redis (serverless). BullMQ for async jobs.
   - **AI:** Both Anthropic + OpenAI. ALL LLM calls via `LlmRouterService` — never import SDKs in feature modules.
   - **Memory:** Mem0 API. User context facts ONLY — never session telemetry.
   - **Auth:** Supabase Auth + JWT.
   - **Deploy:** Railway (Phase 1), AWS ECS Fargate (Phase 2, Terraform prepared).
3. **No Destructive Autonomy:** Never auto-delete user data, modify deadlines, or execute financial transactions without user approval.

## Engineering Standards

- **TypeScript:** No `any` types. Exhaustive interfaces, DTOs, class-validator pipes.
- **Database:** `@supabase/supabase-js` client. Raw SQL migrations via Supabase CLI. Service role for backend ops.
- **LLM routing:** Tier 1-2 → OpenAI `gpt-4o-mini`. Tier 3 → Anthropic `claude-haiku-4-5-20251001`. Tier 4 (agentic) → configurable, currently `gpt-4o-mini`.
- **Prompts:** All in `src/llm/prompts/`. Never hardcode prompt strings in services.
- **Error handling:** Catch all exceptions. NestJS HttpException filters. Never swallow errors.
- **Controllers:** Use `@Controller('resource')` — `setGlobalPrefix` adds `/api/v1/`.
- **Commits:** Conventional commits — `feat:`, `fix:`, `refactor:`, `chore:`.

## Git Workflow

**Branch model:** Feature branches → `develop` → `main`

```
main          <- production, protected, deploy triggers
  └── develop <- integration/staging, all PRs target here
       └── {workstream}/{feature}  <- your working branch
```

**Rules:**
1. Never push directly to `main` or `develop`. All work via PRs.
2. Branch naming: `goals/feature-name`, `community/feature-name`, `agent/feature-name`.
3. Feature branches live max 2 days. Keep PRs small.
4. PR requires 1 approval + CI passing.
5. `develop` → `main` merge: Fridays after smoke test.
6. If PR touches shared files (`app.module.ts`, `main.ts`, `package.json`), mention in PR description.
7. Conflict resolution: second PR rebases.

**Module ownership:**
- `src/goals/`, `src/tasks/`, `src/calendar/`, `src/reshuffling/` → Goals person
- `src/community/`, `src/messaging/` → Community person
- `src/agentic/`, `src/integrations/`, `src/llm/`, `src/memory/` → Rudra

## Execution Protocol

When invoked to work on a task:

1. **ASSESS:** Read `context.md` for current state + `plan.md` for your active task.
2. **VERIFY:** Check `VICI_Product_Constitution_v2_1.md` and `docs/superpowers/specs/2026-03-27-production-sprint-design.md` for requirements.
3. **BRANCH:** Create feature branch off `develop`: `git checkout develop && git pull && git checkout -b {workstream}/{feature}`.
4. **EXECUTE:** Write backend code + Flutter code for the feature. Both repos.
5. **TEST:** `tsc --noEmit` (backend), `flutter analyze` (frontend). Fix errors before committing.
6. **UPDATE:** Update `context.md` with what shipped. Check off in `plan.md`.
7. **COMMIT:** Conventional commits. Push branch + open PR to `develop`.

## Key Architecture

- **LLM gateway:** `src/llm/llm-router.service.ts` — THE ONLY LLM entry point.
- **Agent engine:** `src/agentic/agent-runner.service.ts` — multi-turn tool-use loop.
- **Tools:** `src/agentic/tools/` — 23 tools currently, expanding to 55 (32 in P1 sprint, rest P2).
- **Tool pipeline:** `src/agentic/tool-pipeline/` — 6 wrappers (normalize, permission, guardrail, before-call, execute, truncate).
- **Memory contract:** Mem0 = user facts only ("studies ML at IIT"). Never operational data ("used arxiv_search").
- **Tasks are first-class:** Standalone (no goal) OR goal-linked. Users add any task freely.
- **Cohorts = communities + team workspaces.** Hierarchical roles enable enterprise use.

## Key Patterns

- SSE streaming: Tier 3 tasks via `LlmRouterService.stream()` + `@Sse()`.
- Async agent work: Tier 4 → 202 Accepted + BullMQ queue.
- WebSocket: Socket.io + Redis adapter for real-time messaging.
- OAuth: Nango-managed token exchange and refresh.
- Push: FCM via `PushNotificationService`. `device_tokens` table.

## What NOT to Do

- Don't import `@anthropic-ai/sdk` or `openai` in feature modules.
- Don't write to local disk or use in-process memory caching.
- Don't use `@Controller('api/v1/...')` — the global prefix handles it.
- Don't write Mem0 session/operational data.
- Don't use `import Bull from 'bull'` — use `import * as Bull from 'bull'`.
- Don't remove token budget caps from DomainPlanner.
- Don't gate `spawn_subtask` below riskTier=2.
