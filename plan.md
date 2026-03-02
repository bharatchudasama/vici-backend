# **VICI 20-Day MVP Implementation Plan**

**Goal:** Ship working v0 in 20 days on Railway, 100% prepped for zero-downtime AWS ECS migration.  
**Legend:** [ ] Pending | [~] In Progress/Blocked | [x] Completed

## **🏃 Sprint 1: Foundation (Days 1-5)**

* Objective: Auth + Database + Basic Goal CRUD + Docker Pipeline*

* [x] **Day 1-2: Core Infrastructure & Dockerization**
  * [x] Initialize NestJS project with strict TypeScript settings.
  * [x] Write a production-grade multi-stage Dockerfile (optimized for Railway and AWS ECS).
  * [x] Write docker-compose.yml for local development (Supabase + Redis).
  * [x] Initialize Supabase CLI.
  * [x] Scaffold LlmModule + LlmRouterService with LlmTaskType enum (Day 3 foundation).  
* [x] **Day 3-5: Data Models & API (Ref: Constitution Sec 1.1 - 1.4)**
  * [x] DB Migrations: users, user_profiles, public_profiles (SQL via Supabase CLI).
  * [x] DB Migrations: user_goals (+ goal_domain enum, proposed_reshuffle_json), goal_phases (1-52 sequential), milestones (+ effort_score).
  * [x] Implement Supabase Auth JWT Validation Guard (SupabaseAuthGuard).
  * [x] Implement Auth endpoints: POST /auth/register, POST /auth/login, GET /auth/me.
  * [x] Implement Goal CRUD REST Endpoints (POST, GET list, GET :id, PATCH, DELETE).
  * [x] Implement Clarity Gate + Feasibility Gate + Domain Inference (single LLM call).
  * [x] Implement 403 quota enforcement (free=1 active goal).
  * [x] Implement AI Goal Breakdown SSE endpoint (streams tokens live, then persists phases).
  * [x] Create Prompt Registry at src/llm/prompts/ (goal-validation, goal-breakdown).
  * [x] Updated demo UI (public/index.html) with auth, CRUD, SSE breakdown test.

## **🧠 Sprint 2: Intelligence Layer (Days 6-10)**

* Objective: Persistent Memory + Personalization + Reshuffling Engine*

* [x] **Day 6-7: Memory Integration (Ref: Constitution Sec 2.2)**
  * [x] DB Migration: memory_requests + memory_store + memory_tier enum.
  * [x] Integrate mem0ai SDK (MemoryExtractorService + MemoryTierService + MemoryService).
  * [x] Implement /api/v1/memory endpoints (GET list, POST milestone, DELETE :id, GET context).
  * [x] Wire GoalsService to fire memory extraction after breakdown completes.  
* [x] **Day 8-9: Personalization Engine (Ref: Constitution Sec 3.3)**
  * [x] Migration 000009: skill_level TEXT→INTEGER 0-100, activity_level_cache table, increment_skill_level() function.
  * [x] Create SystemPromptBuilderService — assembles profile + goal + mem0 context (DB profile always wins).
  * [x] Create SkillTrackerService — milestone completion → activity_level_cache (cache-first, LLM fallback) → atomic skill_level update.
  * [x] PATCH /api/v1/goals/:goalId/milestones/:milestoneId/complete endpoint wired with fire-and-forget skill tracking + memory extraction.
  * [x] SKILL_LEVEL_EVAL task type added (Tier 1, gpt-4o-mini).
  * [x] PersonalizationModule exported for use by future Chat/Interaction endpoints.
* [x] **Day 10: Adaptive Reshuffling (Ref: Constitution Sec 1.5)**
  * [x] DB Migrations: ALTER milestones/user_goals/user_profiles + new tables (scheduled_blocks, weekly_outcomes, reshuffle_history, calendar_snapshots).
  * [x] StagnationService — rule-based multi-source detection (<100ms): 4 consecutive missed blocks, 25% weekly slip, 15% deadline slip; 4 severity levels; Output-First Mode.
  * [x] ConstraintService — collectHard (deadline, max_consec_high_energy_days) + collectSoft (energy_patterns, working_hours).
  * [x] CalendarModule — seedMock (14 days), getState, computeFreeSlots (invert busy within working hours), PATCH busy-blocks.
  * [x] LLM: MILESTONE_PRIORITY_RANK (Tier 1, gpt-4o-mini) + DAILY_SCHEDULE (Tier 2, gpt-4o-mini) task types + prompts.
  * [x] ReshufflingService — 5-step hybrid pipeline: stagnation → constraints → COMPRESS solver → LLM rank → proposal; confirmReshuffle auto-chains planWeek (Option A); heuristic fallback scheduler.
  * [x] ReshufflingController — 6 endpoints: POST reshuffle, GET diff, POST confirm, POST reject, POST plan-week, PATCH scheduled-blocks/:id/complete.
  * [x] Energy pattern learning: completion hour frequency recorded in user_profiles.energy_completion_hours.
  * [x] Demo pages updated: /index.html (Calendar + Reshuffle section), /1/index.html (Step 6: Reshuffle & Calendar with side-by-side diff UI).
  * [x] tsc --noEmit → 0 errors.

## **🤝 Sprint 3: Community & Agentic MVP (Days 11-15)**

* Objective: Matching Algorithm + Agentic Email/Doc Generation*

* [x] **Day 11-12: Community Matching + Runtime Verification (Ref: Constitution Sec 4.2)**
  * [x] DB Migration: match_profiles, matches, posts, feed_config + share_activity column.
  * [x] Semantic two-layer matching: SQL pre-filter + pgvector HNSW + skill_bonus + tag_bonus.
  * [x] MatchProfileBuilderService: dual embeddings (expertise + needs) + TAG_EXTRACTION (Tier 1).
  * [x] MatchingService: one-directional seeker→mentor; expiry; 3-component scoring.
  * [x] FeedService: continuous sigmoid-blend; all knobs from feed_config table.
  * [x] SeedService: 30 archetype users (20 mentor + 10 seeker) with goals, skills, embeddings, auto-posts.
  * [x] API: GET /matches/suggestions, POST accept/reject/respond, GET connections/requests, GET /feed, POST /posts, POST /admin/seed-test-users.
  * [x] GoalsController: fire-and-forget rebuildProfile + autoPost on goal create + milestone complete.
  * [x] Demo UI updated: seed button, match cards with tag overlap, accept/reject, feed, match verification table.
  * [x] tsc --noEmit → 0 errors.
* [x] **Day 13: Cohorts & Circles (Ref: Constitution Sec 4.3 - 4.4)**
  * [x] DB Migration `20260226000016_cohorts_circles.sql`: cohorts, cohort_members, cohort_messages, circles, circle_members, circle_messages, notifications, cohort_join_requests + RLS + member_count trigger.
  * [x] CohortService + CohortController: 13 endpoints — create, join (open/request/invite), joinByInviteCode, leave (admin succession), suggestForGoal (pure SQL), search, messages, pending requests, approve/reject.
  * [x] CircleService + CircleController: createDmFromMatch (idempotent), createGroup, addMember, getMyCircles, messages + notification debounce.
  * [x] NotificationService + NotificationController: create, list, markRead, markAllRead, unreadCount.
  * [x] MatchingService.respondToRequest() wired → CircleService.createDmFromMatch() on accept.
  * [x] GoalsController SSE emits cohort_suggestions after done event.
  * [x] SeedService extended: seeds 8 cohorts with members + messages.
  * [x] Demo UI updated: Notifications panel, Cohorts panel (search/create/join/messages), Circles panel.
  * [x] tsc --noEmit → 0 errors.
* [x] **Day 14: Cohort Channels (Discord-style) (2026-02-27)**
  * [x] DB Migration `20260227000017_cohort_channels.sql`: `cohort_channels` table (text/announcement/forum types), `parent_id` + `reply_count` added to `cohort_messages`, `trg_reply_count` trigger.
  * [x] CohortService: `createChannel`, `getChannels`, `updateChannel`, `deleteChannel` (admin, cannot delete default), `getChannelMessages`, `postChannelMessage` (announcement = admin only), `getThreadReplies`, `getDefaultChannel`.
  * [x] CohortService.create() now auto-creates 3 default channels: `#general` (text, is_default), `#wins` (text), `#resources` (announcement).
  * [x] CohortController: POST/GET `/:id/channels`, PATCH/DELETE `/:id/channels/:channelId`, GET/POST `/:id/channels/:channelId/messages`, GET `/:id/channels/:channelId/messages/:msgId/replies`.
* [x] **Day 15: WebSocket Gateway + E2EE Stubs (2026-02-27)**
  * [x] DB Migration `20260228000018_e2ee_stubs.sql`: `user_keys` (identity_pubkey, signed_prekey), `encrypted_content`/`ephemeral_pubkey`/`nonce`/`e2ee` on `circle_messages`, `e2ee_enabled` on `circles`, `is_vici_request`/`vici_query`/`vici_response` columns on both message tables.
  * [x] `MessagingGateway` (`@WebSocketGateway('/ws')`, Socket.io): JWT auth on connect, auto-joins `ch:{channelId}`/`circle:{circleId}`/`user:{userId}` rooms. Events: `channel:send`, `circle:send`, `typing:start`, `typing:stop`, `msg:react`. Redis adapter support via `UPSTASH_REDIS_IOREDIS_URL`.
  * [x] `MessagingService`: `sendChannelMessage`, `sendCircleMessage`, `addMessageReaction` — all DB writes + broadcasts.
  * [x] `MessagingModule` with setter injection (`onModuleInit`) to wire `ViciChatService` → `MessagingGateway` without circular deps.
  * [x] Packages: `@nestjs/websockets`, `@nestjs/platform-socket.io`, `socket.io`, `@socket.io/redis-adapter`, `ioredis` added.
* [x] **Day 16: Feed Interactions (2026-02-27)**
  * [x] DB Migration `20260228000019_feed_interactions.sql`: `post_reactions` (like/fire/insightful/mindblown), `post_comments` (threaded via `parent_id`), `message_reactions` (cohort+circle). Triggers for `reaction_count`/`comment_count`/`top_reactions JSONB` on `posts`.
  * [x] `FeedInteractionService`: react/unreact to posts, list/add/delete comments.
  * [x] `FeedInteractionController`: POST/DELETE `/posts/:id/react`, GET/POST `/posts/:id/comments`, DELETE `/posts/:id/comments/:commentId`.
  * [x] `FeedService.getFeed()` enriched with `my_reaction` field per post.
* [x] **Day 17: VICI-in-Chat (2026-02-27)**
  * [x] `CHAT_ASSIST` task type added to `LlmTaskType` enum (Tier 2, gpt-4o-mini, streaming).
  * [x] `LlmRouterService.stream()` async generator method added for WebSocket token streaming.
  * [x] `src/llm/prompts/chat-assist.prompt.ts` — `buildChatAssistPrompt()` with profile + mem0 context + conversation history.
  * [x] `ViciChatService.handleViciMention()`: extracts query from `@vici` mention, marks `is_vici_request=true`, streams VICI response via `broadcastViciToken`, persists as system message. In DMs: ONLY reads invoking user's messages (privacy).
  * [x] `tsc --noEmit` → 0 errors. Pushed to origin/main.

## **🚀 Sprint 4: Polish + Deploy + IaC (Days 18-20)**

* Objective: Agentic Execution + Analytics + Railway Launch + AWS ECS Prep*

* [x] **Day 18: Tasks & Habits Intraweek Planning Layer**
  * [x] DB Migration `20260228000021_tasks_habits.sql`: tasks, habit_logs, task_handoffs + task_id FK on scheduled_blocks. Full RLS.
  * [x] TASK_BREAKDOWN LlmTaskType (Tier 2, gpt-4o-mini) + prompt at `src/llm/prompts/task-breakdown.prompt.ts`.
  * [x] TasksService: generateWeekTasks (LLM idempotent), getTodayTasks, getWeekTasks, getHabits, createTask, updateTask, completeTask, rescheduleTask, deleteTask, logHabit, getHabitLogs.
  * [x] TasksController: 12 endpoints (POST generate-week, GET today, GET week, GET habits, POST tasks, PATCH update/complete/reschedule, DELETE, POST log-habit, GET habit-logs).
  * [x] auto_verify_enabled + integration_source + integration_config columns ready for future Apple Health / GitHub integrations.
  * [x] tsc --noEmit → 0 errors.
* [x] **Day 19: Agentic Execution (Ref: Constitution Sec 5)**
  * [x] DB Migrations: skill_registry, agentic_tasks, agentic_permissions, daily_briefs + SQL helpers (match_skills, increment_skill_success/used, deactivate_low_quality_skills). Migration: `20260301000022_agentic.sql`.
  * [x] AgenticModule: AgenticService (CRUD), SkillRegistryService (semantic skill search + quality tracking), SandboxService (AWS Lambda invocation + graceful fallback), ProactiveService (daily execution engine, multi-turn tool loop via LlmRouterService.completeAgenticStep()), AgenticQueueProcessor (BullMQ 'proactive' queue), BriefWebSocketGateway (/briefs namespace), AgenticController (POST generate, GET today, GET tasks, PATCH approve).
  * [x] LlmRouterService extended: `completeAgenticStep()` for Tier 4 agentic tool-use multi-turn conversations (Anthropic). All SDK usage stays inside LlmRouterService per arch rules.
  * [x] BullMQ root registered in AppModule with Upstash Redis (UPSTASH_REDIS_IOREDIS_URL).
  * [x] Terraform: terraform/lambda/main.tf, variables.tf, sandbox/Dockerfile+index.py+build.sh, discovery/Dockerfile+index.js+build.sh. DO NOT apply.
  * [x] tsc --noEmit → 0 errors.
  * [x] E2E test suite verified: 50 pass, 0 fail (test-agentic.mjs). Fixes: @Controller('agentic') path, Redis ioredis TLS config, HTTP 200 on POST skill endpoints, target_date field in test.
* [x] **Day 19: Analytics + Operational Readiness (Ref: Constitution Sec 6)**
  * [x] DB Migration: daily_analytics (+ growth_trend view, RLS, idx). Migration `20260303000023_analytics.sql`.
  * [x] Implement Growth Score calculation logic: skill (0-40) + task (0-30) + habit (0-20) + milestone (0-10) = 0-100.
  * [x] Implement /api/v1/analytics/growth endpoints: GET growth, GET growth/history, POST growth/compute.
  * [x] Confirm /health endpoint works for Railway routing and AWS ALB.
  * [x] Fix agentic skill matching: richer embeddings (example_queries), discovery Lambda fallback in SkillRegistryService, FULL_EXECUTE threshold 0.6 → 0.43. CSV/PDF/Excel tasks now reach FULL_EXECUTE. tsc --noEmit → 0 errors.
* [ ] **Day 20: AWS IaC + Production Deploy (Phase 1)**
  * [ ] Generate /terraform directory with VPC, ECS Fargate, Task Definitions, ALB, ECR. *(Do NOT apply)*.
  * [ ] Final code polish and tsc strict checks.
  * [ ] Deploy Dockerfile to Railway via GitHub integration.
  * [ ] Configure Supabase production connection pooling URL (Supavisor).