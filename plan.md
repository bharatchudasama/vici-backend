# **VICI Implementation Plan**

**Goal:** Ship VICI to real users. 30-day production sprint (2026-03-27 to 2026-04-26).
**Legend:** [ ] Pending | [~] In Progress/Blocked | [x] Completed

---

## **🚀 Production Sprint (Days 1-30) — Three Parallel Workstreams**

Full spec: `docs/superpowers/specs/2026-03-27-production-sprint-design.md`
Git workflow: Feature branches → `develop` → `main`. See CLAUDE.md.

### **Workstream: Goals/Tasks (Person A)**

**Build Phase (Days 1-15):**

* [ ] **Day 1: Standalone tasks + Projects**
  * [ ] `projects` table migration (workspace containers, cohort_id link)
  * [ ] ALTER tasks: add project_id, sort_order, DROP NOT NULL on goal_id
  * [ ] Update DTOs + service for standalone task creation
* [ ] **Day 2: NLP task input**
  * [ ] `POST /tasks/parse` endpoint using `NlpParserService` (from Agent workstream)
  * [ ] Parse natural text → structured {title, due_at, priority, tags, recurrence}
* [ ] **Day 3: Tags system**
  * [ ] `tags` + `entity_tags` tables migration
  * [ ] CRUD endpoints for tags. Filter tasks by tags. Bulk tag ops
* [ ] **Day 4: Subtask hierarchy**
  * [ ] Tree query for indented fetch (parent_task_id + root_task_id)
  * [ ] Progress rollup (subtask completion %). Reparent via PATCH
* [ ] **Day 5: Filters + sort + search**
  * [ ] Query params: status, priority, tag, assignee, due_before, q (full-text)
  * [ ] `to_tsvector` index. Saved filter presets table
* [ ] **Day 6: Reminders + Flutter task creation**
  * [ ] `task_reminders` table. BullMQ scheduled jobs. Push via FCM
  * [ ] Flutter: NLP text input bar with parsed preview. Quick-add from FAB
* [ ] **Day 7: Comments + attachments + Flutter task detail**
  * [ ] `task_comments` + `task_attachments` tables. Supabase Storage upload
  * [ ] Flutter: Full task detail screen (subtasks, comments, attachments, tags)
* [ ] **Day 8: Team collaboration + Flutter views**
  * [ ] Projects link to cohorts. Task assignment. `task_activity_log`
  * [ ] Flutter: List + Kanban board toggle. Drag-and-drop between columns
* [ ] **Day 9: Conflict resolution + Flutter calendar**
  * [ ] Optimistic locking (updated_at). 409 on stale. PATCH /tasks/bulk
  * [ ] Flutter: Calendar view (month/week, tasks on due dates, drag to reschedule)
* [ ] **Day 10: Recurrence engine + Flutter filters**
  * [ ] Expand recurrence_rule JSONB. Generate next occurrence on complete
  * [ ] Flutter: Filter bar chips, search, saved presets
* [ ] **Day 11: Flutter project/workspace screens**
  * [ ] Project list, project detail, member management, invite flow
* [ ] **Day 12: Flutter team features**
  * [ ] Assignee picker, handoff flow, activity timeline per task
* [ ] **Day 13: Flutter reminders + recurrence UI**
  * [ ] Reminder picker (relative/absolute). Recurrence builder. Notification permission
* [ ] **Day 14: Flutter drag-and-drop + bulk operations**
  * [ ] Reorder tasks. Multi-select. Bulk status/tag/assign
* [ ] **Day 15: Flutter polish**
  * [ ] Empty states, error recovery, optimistic UI, pull-to-refresh, pagination

### **Workstream: Community/Cohort/Circles (Person B)**

**Build Phase (Days 1-15):**

* [ ] **Day 1: Blocking + reporting**
  * [ ] `user_blocks` + `content_reports` tables
  * [ ] Block filters across ALL queries: feed, matches, messages, search
* [ ] **Day 2: Media messages**
  * [ ] `POST /media/upload` (Supabase Storage). `message_attachments` table
  * [ ] Support in circles + cohort channels. Thumbnails. 25MB limit
* [ ] **Day 3: Read receipts**
  * [ ] `message_reads` table. WebSocket `message:read` event
  * [ ] Batch mark-read on open. Unread count per conversation
* [ ] **Day 4: Message edit + delete + reply**
  * [ ] Soft delete (deleted_at). Edit (edited_at). reply_to_id column
  * [ ] Author can edit; author + admin can delete
* [ ] **Day 5: Online presence**
  * [ ] Redis hash for presence. WebSocket heartbeat. presence:update events
  * [ ] Online/offline/last-seen status
* [ ] **Day 6: Cohort hierarchy + Flutter chat upgrade**
  * [ ] Roles: owner/admin/moderator/member. Permission matrix
  * [ ] Flutter: Message bubbles with timestamps, delivery ticks, long-press menu
* [ ] **Day 7: Cohort invites + Flutter media picker**
  * [ ] `cohort_invites` table. Join requests for private cohorts. Discovery
  * [ ] Flutter: Camera/gallery picker, file picker, upload progress, media viewer
* [ ] **Day 8: Pin + mute + Flutter block/report UI**
  * [ ] Pin messages (pinned_at, pinned_by). `muted_conversations` table
  * [ ] Flutter: Block from profile/chat. Report modal. Blocked users in settings
* [ ] **Day 9: Public profiles + Flutter profile pages**
  * [ ] `user_profile_entries` table (education, work, project, certification)
  * [ ] `GET /users/:id/profile`. Edit own profile endpoints
  * [ ] Flutter: View profile (avatar, bio, profession, education, projects, goals, stats). Edit own
* [ ] **Day 10: Push notification triggers + Flutter cohort management**
  * [ ] Wire PushNotificationService into messages, invites, matches, mentions
  * [ ] Flutter: Cohort settings, member list, roles, invite link, join request queue
* [ ] **Day 11: Flutter cohort discovery**
  * [ ] Browse public cohorts, search, category filter, join flow, create cohort
* [ ] **Day 12: Flutter notification center**
  * [ ] Notification list grouped by type. Tap to navigate. Mark read. Badge
* [ ] **Day 13: Flutter presence + reply threads**
  * [ ] Green dot on avatars. Last seen in header. Reply preview in chat
* [ ] **Day 14: Flutter mute + notification settings**
  * [ ] Per-conversation mute. Global notification prefs. DND schedule
* [ ] **Day 15: Flutter polish**
  * [ ] Empty states, error recovery, message pagination, smooth animations

### **Workstream: Agent + Integrations (Rudra)**

**Build Phase (Days 1-15):**

* [ ] **Day 1: NLP parser + Push infrastructure**
  * [ ] `NlpParserService.parse(text)` → structured task data (Tier 1 LLM)
  * [ ] `PushNotificationService` (firebase-admin). `device_tokens` table
  * [ ] `POST /devices/register` endpoint
* [ ] **Day 2: Tavily + Perplexity + Google Maps**
  * [ ] Swap web_search → Tavily SDK. Add perplexity_search tool
  * [ ] Add local_search tool (Google Maps Places API)
* [ ] **Day 3: Dynamic tool loading architecture**
  * [ ] Tier A (always, ~20), B (task-inferred, ~10), C (discoverable via search_tools)
  * [ ] ToolRegistryService refactor
* [ ] **Day 4: Platform-key tools batch 1 (10 tools)**
  * [ ] youtube_transcript, arxiv_enhanced, wikipedia, news, google_scholar
  * [ ] patent_search, stack_overflow, weather, stock_crypto, pdf_parse
* [ ] **Day 5: Platform-key tools batch 2 (12 tools)**
  * [ ] translate, chart_generate, nutrition, currency, product_hunt, crunchbase
  * [ ] url_screenshot, qr_code, kaggle, huggingface, image_generate upgrade, flashcard
* [ ] **Day 6: Nango OAuth hub**
  * [ ] Set up Nango. Single connect endpoint. Migrate 5 existing providers
  * [ ] Unified IntegrationTokenService with auto-refresh
* [ ] **Day 7: OAuth tools batch 1 (5 tools)**
  * [ ] gmail, google_calendar, google_docs, google_sheets, slack
* [ ] **Day 8: OAuth tools batch 2 (5 tools)**
  * [ ] notion (write), github (write), strava (enhanced), todoist, apple_health
* [ ] **Day 9: Integration writes + auto-verify**
  * [ ] IntegrationWriterService. AutoVerifyService. Webhook receivers
* [ ] **Day 10: Telegram channel**
  * [ ] Inbound webhook → classify → BullMQ → response. user_channel_connections
  * [ ] Proactive nudges via Telegram. Start WhatsApp Meta approval
* [ ] **Day 11: Agent proactive intelligence**
  * [ ] Smart daily briefs. Slip detection. Deadline warnings. Scheduled BullMQ cron
* [ ] **Day 12: Agent chat + streaming**
  * [ ] Multi-turn context. SSE streaming. Artifact rendering. Session resume
* [ ] **Day 13: Security hardening**
  * [ ] Prompt injection detection. Rate limiting. Input sanitization. Audit log
* [ ] **Day 14: Flutter — Agent + Settings + Integrations**
  * [ ] Agent chat with SSE + markdown. Settings screen. Integration OAuth flow. Push token
* [ ] **Day 15: Flutter — Onboarding + cross-team**
  * [ ] First-time user flow. Wire NLP into task creation. Wire push into messages

**Polish Phase (Days 16-30) — All Workstreams:**

* [ ] **Days 16-18: Tool testing**
  * [ ] Run every tool through real scenarios per domain
  * [ ] Update DomainPlanner briefs for new tools
* [ ] **Days 19-20: MCP server integrations**
  * [ ] Drop in server-github, google-maps, notion, linear, slack MCPs
* [ ] **Days 21-22: WhatsApp + Slack channels**
  * [ ] WhatsApp if Meta approval lands. Slack channel integration
* [ ] **Days 23-25: E2E testing**
  * [ ] Comprehensive test suite across all workstreams
  * [ ] Stress test agent with 50+ diverse goals. Fix edge cases
* [ ] **Days 26-27: Performance**
  * [ ] Tool response times, token optimization, caching, connection pooling
* [ ] **Days 28-29: Bug fixes**
  * [ ] From team testing + early user feedback
* [ ] **Day 30: Production deploy**
  * [ ] Railway env vars verified. Health checks. develop → main merge. Monitoring

---

## **📋 Original 20-Day MVP Plan (Completed)**

**Original goal:** Ship working v0 in 20 days on Railway, 100% prepped for AWS ECS migration.
**Status:** All 20 days COMPLETED as of 2026-03-22.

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
* [x] **Day 20: AWS IaC + Production Deploy (Phase 1)**
  * [x] Terraform in /terraform/lambda/ — ECR repos + IAM + 2 Lambda functions (sandbox Python 3.12, discovery Node 20). Both Lambdas live in ap-south-1 and verified working.
  * [x] `railway.toml` in place. Code pushed to origin/main. Railway deploy pending env var config in dashboard.
  * [x] `tsc --noEmit` → 0 errors.

## **🔧 Post-MVP Hardening (2026-03-21)**

* [x] **Agent tool correctness**
  * [x] `find_contact` — Foursquare Places API (Strategy 2, 100K/mo free), richer Google Places fields
  * [x] `find_professional` — Hunter.io + Google Knowledge Graph + Brave/DDG fallback (new tool)
  * [x] `spawn_subtask` — gated behind `spawn_subtask_enabled` permission (defaults false); filtered from LLM tool list for regular users
  * [x] `memory_store` — description rewritten: ONLY durable user-context facts. NOT task outputs or session results.

* [x] **Agent loop correctness**
  * [x] Graph checklist injection (TaskGraphPlannerService.buildGraphChecklist → turn-0 prompt)
  * [x] Parallel tool dispatch (3-phase Promise.all pattern)
  * [x] goal_id threading: controller → BullMQ job → agentRunner.run()
  * [x] Document enforcement: forces create_document when loop ends without artifact
  * [x] Execution report: conditional 📄 vs 📋 line (no hallucinated artifact claims)

* [x] **Mem0 data integrity**
  * [x] Removed session telemetry write from agent-runner (was storing tool names, artifact titles, turn counts)
  * [x] MEMORY_EXTRACTION_SYSTEM prompt: explicit rejection of operational content
  * [x] Mem0 contract documented in context.md

* [x] **Workflow test suite (test-workflow.mjs)**
  * [x] 5 real user scenarios (Researcher, Student, Founder, Athlete, Output Quality)
  * [x] 63 assertions — document quality, content specificity, no placeholders, role-appropriate format
  * [x] 100% pass rate (63/63) — full suite verified

## **📱 Flutter App + Integrations Sprint: Days 21-30 (2026-03-23 → 2026-04-01)**

**Goal:** Ship v0.0 — a real Flutter mobile app backed by the existing API, with native integrations (Apple Health, Google Calendar, Strava, GitHub). By April 1, VICI is presentable to investors on a phone: goal creation → AI breakdown → agent execution → integration-verified completion → behavioral adaptation → daily briefs. Only proactive intelligence polishing remains.

**React webapp (`/webapp/`) is a test harness only — not the product.**

**What already exists (backend — Day 20 baseline):**
- 80+ REST endpoints, all functional and tested
- OAuth 2.0 for GitHub, Strava, Google Calendar, Notion, Linear (encrypted tokens, reader service, agent tool)
- `integration-sync` cron job (every 6h), `auto_verify_enabled` + `integration_source` on tasks
- Home feed (11 card types), Capture (classify + auto-queue), Velocity (11 metrics), Behavioral (5 signals)
- Agent: 23 tools, DomainPlanner, TaskClassifier, pipeline state, critic, tool pipeline
- WebSocket gateway at `/ws` (Socket.io, JWT auth)
- SSE streaming for goal breakdown

**Two parallel tracks:**
- **Track A (primary):** Flutter app — screens, navigation, native integrations
- **Track B (parallel):** Backend completion — Tavily search, integration writes, auto-verify, security

---

### **Day 21 (Mar 23): Flutter Project Init + Auth + Navigation Shell**
*Theme: Get the app skeleton running with real auth*

**Track A — Flutter:**
* [ ] **Initialize Flutter project** (`vici-app/` in parent directory or monorepo)
  * [ ] `flutter create vici_app` — Material 3, minimum iOS 16 / Android API 26
  * [ ] State management: Riverpod 2 (or Bloc — decide)
  * [ ] HTTP client: Dio (interceptors for JWT refresh)
  * [ ] Routing: GoRouter (deep linking ready)
  * [ ] Secure storage: `flutter_secure_storage` for JWT tokens
  * [ ] Project structure: `lib/core/`, `lib/features/`, `lib/shared/`

* [ ] **Auth flow**
  * [ ] Login screen (email + password → `POST /auth/login`)
  * [ ] Register screen (name + email + password → `POST /auth/register`)
  * [ ] JWT stored in secure storage, auto-injected via Dio interceptor
  * [ ] Auto-login on app launch if token exists + valid (`GET /auth/me`)
  * [ ] Logout → clear token → navigate to login

* [ ] **Navigation shell**
  * [ ] Bottom nav: Home | Work | Agent | Community | Settings
  * [ ] AppBar with user name + notification bell (`GET /notifications/unread-count`)
  * [ ] Skeleton/shimmer loading states for all screens

**Track B — Backend:**
* [ ] **Tavily search swap** (same as before)
  * [ ] Install `tavily` npm package, add `TAVILY_API_KEY` to `.env.example`
  * [ ] Replace DuckDuckGo in `web.tool.ts` → Tavily `search_depth=advanced`
  * [ ] Keep tool name `web_search` — no prompt changes needed

---

### **Day 22 (Mar 24): Home Feed + Goal Creation Flow**
*Theme: The first screens a user sees — make them compelling*

**Track A — Flutter:**
* [ ] **Home screen**
  * [ ] Fetch `GET /home` → render cards by priority
  * [ ] Card types: `focus_task`, `agent_approval`, `goal_progress`, `deadline_warning`, `velocity_behind`, `agent_running`, `agent_completed`, `behavioral_insight`
  * [ ] Pull-to-refresh
  * [ ] Quick actions on cards: "Complete", "Approve", "Snooze"
  * [ ] Empty state: "Create your first goal" CTA

* [ ] **Goal creation (SSE streaming)**
  * [ ] Text input → POST SSE to `/goals` (using `http` package + stream parsing)
  * [ ] Show validation feedback in real-time (`validating` → `goal_created` → `token` stream → `done`)
  * [ ] Handle validation errors: `GOAL_TOO_VAGUE` (show suggestions), `GOAL_NOT_FEASIBLE`, `QUOTA_EXCEEDED`
  * [ ] On `done`: navigate to goal detail screen

* [ ] **Notification badge**
  * [ ] Real-time unread count from API
  * [ ] Notification list screen (`GET /notifications`)
  * [ ] Mark read on tap (`PATCH /notifications/:id/read`)

**Track B — Backend:**
* [ ] **Integration write tools** (`IntegrationWriterService` + `integration_write` agent tool)
  * [ ] `google_calendar`: create event
  * [ ] `github`: create issue
  * [ ] `notion`: create page
  * [ ] `linear`: create issue
  * [ ] Risk tier 1 for all writes

---

### **Day 23 (Mar 25): Work Screen — Goals, Tasks, Habits**
*Theme: The daily driver — where users spend most time*

**Track A — Flutter:**
* [ ] **Goals list screen**
  * [ ] `GET /goals` → cards with domain icon, progress %, target date
  * [ ] Status chips: active / completed / paused / abandoned
  * [ ] Tap → goal detail (phases → milestones → tasks)

* [ ] **Goal detail screen**
  * [ ] Phase timeline (vertical) with milestone progress
  * [ ] Complete milestone: `PATCH /goals/:goalId/milestones/:milestoneId/complete`
  * [ ] Velocity indicator (from `GET /velocity/:goalId`): ahead / on track / behind

* [ ] **Today's tasks screen**
  * [ ] `GET /tasks/today` → task cards with priority, due time, type badge
  * [ ] Swipe to complete (`PATCH /tasks/:id/complete`)
  * [ ] Habit logging: tap habit → `POST /habits/:id/log`
  * [ ] Habit streak counter (from `GET /habits/:id/logs`)
  * [ ] Generate week tasks button (`POST /goals/:goalId/tasks/generate-week`)

* [ ] **Task detail / edit**
  * [ ] Edit title, priority, schedule (`PATCH /tasks/:id`)
  * [ ] Reschedule to another day (`POST /tasks/:id/reschedule`)
  * [ ] Delete task (`DELETE /tasks/:id`)

**Track B — Backend:**
* [ ] **Auto-verify tasks from integration data**
  * [ ] `TasksService.autoVerifyFromIntegration(userId)` — called by `integration-sync`
  * [ ] Strava: fuzzy-match activity to task + date → auto-complete
  * [ ] GitHub: match PR/commits to coding tasks → auto-complete
  * [ ] Migration: `auto_verified_at`, `verification_source` columns on tasks

---

### **Day 24 (Mar 26): Agent Screen + Real-Time WebSocket**
*Theme: Users see VICI working and can interact with it*

**Track A — Flutter:**
* [ ] **Agent sessions list**
  * [ ] `GET /agentic/sessions` → session cards (status, task summary, tokens used, turns)
  * [ ] Status badges: running / completed / suspended / failed

* [ ] **Agent session detail (real-time)**
  * [ ] Connect to WebSocket `/ws` (Socket.io client for Flutter: `socket_io_client`)
  * [ ] Listen to `agent:{userId}` room events:
    * `agent_started` → show "Working on..." header
    * `agent_tool_call` → animate tool name + params
    * `agent_tool_result` → show success/fail chip
    * `agent_artifact_created` → render artifact card
    * `agent_completed` → show report + artifacts
    * `agent_failed` → show error
  * [ ] Approval flow: `agent_approval_required` → show tool name + params → Approve / Reject buttons
    * Approve: `POST /agentic/sessions/:id/approve`
    * Reject: `POST /agentic/sessions/:id/reject`

* [ ] **Ask VICI (capture + agent trigger)**
  * [ ] Floating action button → text input (or voice)
  * [ ] `POST /capture` → classify → show proposal
  * [ ] `POST /capture/confirm` → auto-queue agent or create task
  * [ ] Animated "VICI is thinking..." state while agent runs

* [ ] **Artifact viewer**
  * [ ] Render markdown documents (using `flutter_markdown`)
  * [ ] Code blocks with syntax highlighting
  * [ ] Share / export button

**Track B — Backend:**
* [ ] **Security hardening**
  * [ ] `sanitizeWebContent()` — strip injection patterns from web_fetch results
  * [ ] Rate limiting: `@nestjs/throttler` (30/min auth, 10/min agent)
  * [ ] Token budget enforcement mid-session (abort gracefully if exceeded)

---

### **Day 25 (Mar 27): Native Integrations — Apple Health + Strava + Google Calendar**
*Theme: The phone becomes the data source — zero-effort tracking*

**Track A — Flutter (native SDKs):**
* [ ] **Apple Health / Google Fit integration**
  * [ ] `health` package (pub.dev) — request permissions for: steps, workouts, distance, sleep
  * [ ] Background sync: on app launch + hourly background fetch (`workmanager` package)
  * [ ] `POST /tasks/:id/complete` with `verification_source: 'apple_health'` when workout matches task
  * [ ] Display health data on fitness goal detail (steps today, workouts this week)

* [ ] **Strava deep integration**
  * [ ] OAuth flow via in-app browser (`url_launcher` → callback via deep link)
  * [ ] Show Strava activities on fitness goal detail screen
  * [ ] "Auto-verified by Strava" badge on completed tasks

* [ ] **Google Calendar native**
  * [ ] OAuth flow → show calendar events inline on Work screen
  * [ ] "Available focus hours today" on Home screen
  * [ ] When plan-week creates scheduled blocks → also create Google Calendar events

* [ ] **Integration settings screen**
  * [ ] Grid of integration providers with connect/disconnect toggle
  * [ ] Last synced timestamp
  * [ ] Scopes granted

**Track B — Backend:**
* [ ] **Google Calendar write-back**
  * [ ] `CalendarService.syncFromGoogle(userId)` — replace mock with real data
  * [ ] `plan-week` creates real Google Calendar events for connected users
  * [ ] Reshuffling engine reads real calendar (falls back to mock)

---

### **Day 26 (Mar 28): Community Screen + Push Notifications**
*Theme: Social features + VICI reaches you outside the app*

**Track A — Flutter:**
* [ ] **Community screen**
  * [ ] Matching: `GET /matches/suggestions` → match cards with skill overlap, accept/reject
  * [ ] Connections: `GET /matches/connections` → list with DM button
  * [ ] Cohorts: `GET /cohorts/mine` → cohort cards, tap → channel list
  * [ ] Circle chat: real-time messaging via WebSocket
  * [ ] @vici mention in chat → triggers VICI response (streamed via WS)

* [ ] **Push notifications (FCM + APNs)**
  * [ ] `firebase_messaging` package — request permission on first launch
  * [ ] Store FCM token on backend (`POST /auth/device-token` — new endpoint)
  * [ ] Backend sends push via Firebase Admin SDK for:
    * Agent needs approval
    * Daily brief ready
    * Task auto-verified by integration
    * Goal deadline approaching
    * Match suggestion
  * [ ] Tap notification → deep link to relevant screen (GoRouter)

* [ ] **Backend: Push notification service**
  * [ ] `NotificationPushService` — wraps Firebase Admin SDK
  * [ ] `device_tokens` table migration (user_id, fcm_token, platform, created_at)
  * [ ] Wire into existing notification creation flow (fire-and-forget push after DB insert)

---

### **Day 27 (Mar 29): Settings + GitHub Integration + Behavioral Insights**
*Theme: Power user features + developer demo path*

**Track A — Flutter:**
* [ ] **Settings screen**
  * [ ] Profile editing (name, email)
  * [ ] Agent permissions toggles (email, code, web, file, task_write)
  * [ ] Token budget display (used today / daily limit) — `GET /agentic/budget`
  * [ ] Integration grid (connect / disconnect / status)
  * [ ] Notification preferences (push on/off per type)
  * [ ] Logout button

* [ ] **GitHub integration flow**
  * [ ] OAuth via in-app browser → callback deep link
  * [ ] Show recent commits/PRs on coding goal detail
  * [ ] "Auto-verified by GitHub" badge on completed tasks

* [ ] **Behavioral insights (profile screen)**
  * [ ] `GET /behavioral/profile` → display:
    * Preferred productive hours (bar chart)
    * Skip hours / skip days
    * Habit streaks (heatmap or calendar view)
    * Velocity baseline
  * [ ] "VICI noticed you're most productive at..." insight card on Home

**Track B — Backend:**
* [ ] **Proactive intelligence v1**
  * [ ] Daily brief includes: integration data, velocity alerts, behavioral insights
  * [ ] Brief creates recommended tasks when < 3 tasks exist for today
  * [ ] Milestone slip → auto-reshuffle suggestion + push notification
  * [ ] Nudge frequency capping: max 2/day/user

---

### **Day 28 (Mar 30): Polish + Edge Cases + Email Notifications**
*Theme: The app feels finished, not half-baked*

**Track A — Flutter:**
* [ ] **UI polish pass**
  * [ ] Consistent typography, spacing, colors (Material 3 theme)
  * [ ] Loading states: shimmer on every screen
  * [ ] Error states: retry buttons, offline banner
  * [ ] Empty states: illustrations + CTAs on every list
  * [ ] Animations: page transitions, card reveal, completion confetti
  * [ ] Dark mode support

* [ ] **Edge cases**
  * [ ] No internet → cached last-known state + "Offline" banner
  * [ ] Token expired mid-session → auto-refresh or redirect to login
  * [ ] Agent run takes > 30s → show progress, not spinner
  * [ ] Goal with 0 milestones → show "Generating..." state

* [ ] **Onboarding flow (first launch)**
  * [ ] 3 swipe-through screens: "Set Goals", "VICI Executes", "Track Progress"
  * [ ] After register → prompt to create first goal + connect one integration
  * [ ] Skip button available

**Track B — Backend:**
* [ ] **Email notification system** (Resend)
  * [ ] HTML templates: daily brief, deadline alert, auto-verification success, agent approval
  * [ ] Unsubscribe per notification type (link in email footer)
  * [ ] Wire into existing NotificationService (fire-and-forget after DB insert)

* [ ] **Notion + Linear deep integration**
  * [ ] Notion: bidirectional task status sync
  * [ ] Linear: bidirectional issue status sync
  * [ ] Agent can write to both via `integration_write` tool

---

### **Day 29 (Mar 31): E2E Testing + Demo Data + TestFlight/Play Store Prep**
*Theme: Everything works together, reliably, on a real phone*

* [ ] **E2E integration tests (backend)**
  * [ ] Test: create goal → breakdown → generate tasks → agent executes → integration verifies → brief reports
  * [ ] Test: OAuth flow → connect Strava → activity logged → task auto-completed
  * [ ] Test: Calendar connected → plan-week → real events created
  * [ ] Test: proactive nudge fires → push notification sent → user taps → agent runs

* [ ] **Flutter integration tests**
  * [ ] Auth flow: register → login → home loads
  * [ ] Goal creation: type goal → SSE streams → phases appear
  * [ ] Task completion: swipe → API call → home feed updates
  * [ ] Agent flow: ask VICI → session starts → WebSocket events render

* [ ] **Demo data seed script**
  * [ ] `POST /admin/seed-demo` — creates 1 demo user with:
    * 3 goals (half marathon, build SaaS, learn ML) with 4 weeks of history
    * Pre-populated tasks, habit logs, behavioral profile
    * Fake integration data (Strava activities, GitHub commits)
    * Velocity graphs trending up, agent session history, daily briefs
  * [ ] Demo password: configurable via env var

* [ ] **TestFlight / Play Console**
  * [ ] iOS: Archive build → upload to App Store Connect → TestFlight internal testing
  * [ ] Android: Build APK/AAB → upload to Play Console → internal testing track
  * [ ] App icon, splash screen, app name ("VICI") configured

---

### **Day 30 (Apr 1): Deploy + Pitch Prep — v0.0 Ready**
*Theme: It's live, it works on a phone, it tells a compelling story*

* [ ] **Railway production deploy (backend)**
  * [ ] All env vars configured (Supabase, Redis, Anthropic, OpenAI, Tavily, Resend, AWS, Firebase)
  * [ ] Health check passing, custom domain configured
  * [ ] BullMQ cron jobs running (daily brief, velocity, behavioral, integration sync)
  * [ ] Supabase migrations all applied to production DB

* [ ] **App on demo phones**
  * [ ] TestFlight build installed on 2+ iPhones
  * [ ] APK sideloaded on 1 Android (or Play Store internal track)
  * [ ] Demo account pre-seeded with rich data

* [ ] **Pitch demo flow (rehearsed on phone)**
  * [ ] 1. Open app → sign in (demo account with 4 weeks of data)
  * [ ] 2. Home feed: velocity chart, today's tasks, behavioral insight card
  * [ ] 3. Create "Run a half marathon" goal → watch AI break it down live
  * [ ] 4. Show Strava connected → task auto-verified → "verified by Strava" badge
  * [ ] 5. Ask VICI: "Create a training plan for my marathon" → watch agent work in real-time
  * [ ] 6. Show artifact: full training plan document
  * [ ] 7. GitHub connected → coding goal → commits auto-verify milestones
  * [ ] 8. Community tab → matching → "meet someone training for the same race"
  * [ ] 9. Settings → integrations grid → "connect your tools, VICI does the rest"

* [ ] **Known limitations documented (honest, for pitch Q&A)**
  * [ ] Proactive intelligence quality — agent is reactive more than anticipatory (the next polish phase)
  * [ ] No calling capability yet (planned: Twilio/Vapi)
  * [ ] No Slack/Discord integration yet (planned: webhook bots)
  * [ ] Single-user focus — team/enterprise features are post-v0.0
  * [ ] App Store submission pending (TestFlight only for now)

---

## **🔮 Post-v0.0 (After April 1) — Proactive Intelligence + Scale**

*Only remaining work after the sprint — proactive quality + expansion:*

* [ ] **Proactive intelligence quality** — the core polish phase
  * [ ] Silent learning: observe what tasks users skip/complete, adapt recommendations
  * [ ] Friction detection: 3 skipped tasks in a row → auto-reshuffle + empathetic nudge
  * [ ] Context-aware timing: nudge at behavioral-optimal hours
  * [ ] Cross-goal intelligence: "Your coding velocity dropped — your fitness streak is strong. Consider a rest day."
* [ ] **Calling capability** — Twilio/Vapi for voice check-ins and accountability calls
* [ ] **Perplexity Sonar** — `perplexity_search` tool for research synthesis domains
* [ ] **Google Maps Places API** — `local_search` tool for location-based tasks
* [ ] **Slack / Discord bots** — push VICI to where teams already live
* [ ] **Multi-user collaboration** — shared goals, cohort execution tracking
* [ ] **Advanced analytics** — correlations (sleep → productivity), predictive velocity, churn risk
* [ ] **E2EE** — end-to-end encryption for circle messages (stubs in place)
* [ ] **App Store submission** — full review process for iOS + Android public listing
* [ ] **AWS ECS migration** — Terraform prepared, zero-downtime cutover when scale demands

---

## **💬 Messaging Channel Integration (Post-v0.0)**

*VICI reaches users where they already live — no app required for core interactions.*

**Architecture (shared across all channels):**
- Inbound message → `src/webhooks/` → identify user (phone/Slack ID → user_id mapping) → `POST /capture` classify intent → BullMQ agent job → response sent back via same channel
- File attachments → Supabase Storage → agent reads via `file_read` tool
- Proactive nudges delivered via channel if connected (deadline warning, slip detection, daily brief)
- `user_channel_connections` table: user_id, channel (telegram/whatsapp/slack), channel_user_id, connected_at

---

### **Telegram Bot (2-3 days) — build first**
*Simplest API, no business verification, perfect for early adopters*

* [ ] **Backend**
  * [ ] `TelegramModule` (`src/telegram/`) — `TelegramService` wraps `node-telegram-bot-api`
  * [ ] Webhook endpoint: `POST /webhooks/telegram` — receives updates from Telegram
  * [ ] User identity: `/start` command → link Telegram user_id to VICI account (magic link or JWT flow)
  * [ ] `user_channel_connections` migration — stores channel identity mappings
  * [ ] Intent routing: text → `POST /capture` → classify → agent or task or goal
  * [ ] File handling: document/photo attachment → download → upload to Supabase Storage → pass storage key to agent
  * [ ] Voice message → Whisper transcription → text → classify → agent
  * [ ] Response formatting: markdown (Telegram supports it natively)
  * [ ] Agent completion → send result back to Telegram (text + file if artifact)

* [ ] **Proactive delivery via Telegram**
  * [ ] Daily brief → send to Telegram at 07:00 if user has Telegram connected
  * [ ] Agent approval required → Telegram message with Approve/Reject inline buttons
  * [ ] Milestone slip detected → Telegram nudge at behavioral-optimal hour
  * [ ] Task auto-verified → "Your 5K run was logged by Strava ✓"

* [ ] **Commands**
  * [ ] `/brief` — request today's daily brief
  * [ ] `/goals` — list active goals with progress
  * [ ] `/tasks` — list today's tasks
  * [ ] `/run [task]` — trigger agent run directly
  * [ ] `/done` — mark current focus task complete
  * [ ] `/snooze` — push today's tasks to tomorrow

* [ ] **Flutter integration**
  * [ ] Settings screen: "Connect Telegram" → deep link to `t.me/VICIBot?start=<jwt_token>`
  * [ ] Shows connection status + last message timestamp

---

### **WhatsApp Business (3-5 days + Meta verification)**
*Largest reach — start Meta Business verification immediately, it takes days*

* [ ] **Prerequisites (start now)**
  * [ ] Meta Business account verified
  * [ ] WhatsApp Business API access approved (via Meta or Twilio)
  * [ ] Phone number registered as WhatsApp Business number

* [ ] **Backend**
  * [ ] `WhatsAppModule` (`src/whatsapp/`) — wraps Twilio WhatsApp API or Meta Cloud API
  * [ ] Webhook: `POST /webhooks/whatsapp` — receives messages
  * [ ] User identity: opt-in flow ("Send VICI your VICI account email to connect")
  * [ ] Same intent routing as Telegram (reuse capture service)
  * [ ] Voice note → Whisper → text → agent (huge UX unlock — "tell VICI" while running)
  * [ ] Image → vision tool → task creation (e.g. photo of whiteboard → goal)
  * [ ] Message templates for proactive outbound (required by Meta for non-reply messages)

* [ ] **Message templates to pre-approve with Meta**
  * [ ] Daily brief template
  * [ ] Deadline warning template
  * [ ] Agent approval request template
  * [ ] Integration verification template ("Your run was logged!")

---

### **Slack App (2-3 days + Slack review)**
*Teams and cohorts — best for the professional/startup user segment*

* [ ] **Backend**
  * [ ] `SlackModule` (`src/slack/`) — `@slack/bolt` package
  * [ ] OAuth app install flow → store workspace token
  * [ ] Slash commands: `/vici [task]` → triggers agent run
  * [ ] Event subscriptions: messages in DM → intent classify → agent
  * [ ] File uploads → Supabase Storage → agent
  * [ ] Daily brief → posted to user's DM every morning
  * [ ] Cohort channels → optional Slack channel sync (team sees goal updates)

* [ ] **Slash commands**
  * [ ] `/vici run [task]` — agent executes
  * [ ] `/vici brief` — today's brief
  * [ ] `/vici goal [description]` — create new goal
  * [ ] `/vici status` — velocity + progress summary

* [ ] **Flutter integration**
  * [ ] Settings: "Connect Slack" → OAuth flow → workspace selection