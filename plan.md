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
* [ ] **Day 14-15: Agentic Execution (Ref: Constitution Sec 5)**  
  * [ ] DB Migrations: agentic_tasks, agentic_permissions.  
  * [ ] Integrate Resend SDK for Agentic Email capabilities.  
  * [ ] Implement stateless Document creation (LLM -> Stream to Supabase Storage).

## **🚀 Sprint 4: Polish + Deploy + IaC (Days 16-20)**

* Objective: Analytics + Railway Launch + AWS ECS Prep*

* [ ] **Day 16-17: Analytics (Ref: Constitution Sec 6)**  
  * [ ] DB Migration: daily_analytics.  
  * [ ] Implement Growth Score calculation logic.  
  * [ ] Implement /api/v1/analytics/growth endpoints.  
* [ ] **Day 18: Operational Readiness**  
  * [ ] Implement /health endpoint (Required for Railway routing and AWS ALB).  
  * [ ] DB Migration: notifications.  
  * [ ] Implement internal notification tracking service.  
* [ ] **Day 19: AWS Infrastructure as Code (Phase 2 Prep)**  
  * [ ] Generate /terraform directory.  
  * [ ] Write Terraform configurations for: AWS VPC, ECS Fargate Cluster, Task Definitions, ALB, and ECR. *(Do NOT apply)*.  
* [ ] **Day 20: Production Deploy (Phase 1)**  
  * [ ] Final code polish and tsc strict checks.  
  * [ ] Deploy Dockerfile to Railway via GitHub integration.  
  * [ ] Configure Supabase production connection pooling URL (Supavisor).