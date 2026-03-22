# VICI Full Build Plan — 5 Capability Gaps → Production Intelligence

**Last updated:** 2026-03-16
**Context:** Gap analysis showed ~35–40% of constitution behavior is implemented. The execution backbone works. The intelligence layer doesn't exist yet.

---

## What's Already Built (Do Not Re-build)

- Full agent loop: BullMQ, 21 tools, approval/guardrail, audit trail
- Goal creation with SSE streaming, GOAL_BREAKDOWN phases + milestones
- TASK_BREAKDOWN with AgentPromptPlannerService (o4-mini, user-mode aware)
- ProactiveSchedulerService: daily brief cron (7am UTC) + milestone slip scan (Monday 8am)
- Webhook receiver: `POST /agentic/integrations/event` (triggers agent on integration events)
- ReshuflleEngine: `reshuffle_plan` tool (reactive — user/agent triggered)
- React webapp: Agent, Home, Work, Goals, Community pages

---

## The 5 Gaps and Their Phases

| Gap | Phase | Days | What Unlocks |
|-----|-------|------|--------------|
| Behavioral pattern detection | 1 | 5 | "Never schedule before 8am", personalized task timing |
| Interactive/adaptive sessions | 3 | 4 | Student hints, iterative founder tasks, follow-up questions |
| Velocity + timeline intelligence | 4 | 7 | "3 days ahead", proactive reshuffle on trend detection |
| Cross-session behavioral learning | 5 | 5 | Mem0 knows skip patterns, productivity windows |
| Integration reading (OAuth) | 2 | 10 | Strava history, GitHub commits, Calendar awareness |

**Total: ~31 days sequential, ~24 days with Phase 3+4 parallelized**

---

## Phase 1 — Behavioral Pattern Detection

**5 days. No external dependencies. All source data already in Supabase.**

### What Gap It Closes
"VICI noticed user consistently cancels 6am tasks — never schedule before 8am again."
Currently: `tasks.completed_at`, `tasks.due_at`, `tasks.status` all exist. Zero code reads them for patterns.

### 1.1 — New service: `BehavioralSignalService`

File: `src/behavioral/behavioral-signal.service.ts`

Public method: `analyzeUserPatterns(userId: string): Promise<UserBehaviorProfile>`

Runs 5 parallel Supabase queries:

```
Query 1 — Skip rate by hour of day:
  GROUP tasks by EXTRACT(HOUR FROM due_at)
  completion_rate = completed / (completed + skipped)
  skip_hours = hours where completion_rate < 0.30

Query 2 — Skip rate by day of week:
  GROUP tasks by EXTRACT(DOW FROM due_at)
  skip_days = days where completion_rate < 0.40

Query 3 — Energy level mismatch:
  GROUP tasks by energy_level_required
  high_energy_viable = high-energy completion_rate > 0.60

Query 4 — Habit consistency:
  GROUP habit_logs by task_id, compute 7-day rolling streak
  Returns: { taskId: string, currentStreak: number }[]

Query 5 — Velocity baseline:
  SELECT AVG(EXTRACT(DAYS FROM (completed_at - week_start)))
  FROM milestones WHERE completed = TRUE AND completed_at IS NOT NULL
  Returns: avg_days_to_complete (negative = ahead of schedule)
```

Output type:
```typescript
interface UserBehaviorProfile {
  preferred_hours: number[];     // hours with completion_rate > 0.70
  skip_hours: number[];          // hours with completion_rate < 0.30
  skip_days: number[];           // day numbers (0=Sun) with completion_rate < 0.40
  high_energy_viable: boolean;
  avg_completion_day_offset: number;  // negative = ahead of plan
  habit_streaks: Record<string, number>;  // taskId → streak days
  sample_size: number;
  computed_at: string;
}
```

### 1.2 — Migration: `behavioral_profiles` table

File: `supabase/migrations/20260317000038_behavioral_profiles.sql`

```sql
CREATE TABLE behavioral_profiles (
  user_id             UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  preferred_hours     INTEGER[] DEFAULT '{}',
  skip_hours          INTEGER[] DEFAULT '{}',
  skip_days           INTEGER[] DEFAULT '{}',
  high_energy_viable  BOOLEAN DEFAULT true,
  avg_completion_day_offset FLOAT DEFAULT 0,
  habit_streaks       JSONB DEFAULT '{}',
  last_computed_at    TIMESTAMPTZ DEFAULT NOW(),
  last_synthesized_at TIMESTAMPTZ,
  sample_size         INTEGER DEFAULT 0
);
ALTER TABLE behavioral_profiles ENABLE ROW LEVEL SECURITY;
CREATE POLICY "srole_bp" ON behavioral_profiles FOR ALL TO service_role USING (true) WITH CHECK (true);
CREATE POLICY "user_own_bp" ON behavioral_profiles FOR ALL TO authenticated
  USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
```

### 1.3 — New cron job in ProactiveSchedulerService

Add a third repeating job: fires every Sunday at 06:00 UTC.
For every user with ≥10 completed tasks: call `BehavioralSignalService.analyzeUserPatterns(userId)` → upsert into `behavioral_profiles`.

### 1.4 — Inject behavioral profile into agent system prompt

In `AgentRunnerService.run()`: parallel-fetch `behavioral_profiles` alongside `user_profiles`.
Pass to `buildAgenticSystemPrompt()` as new param `behavioralProfile`.

System prompt injection (compact — under 150 tokens):
```
## User Behavioral Patterns
Skip hours: {skip_hours}:00 | Peak hours: {preferred_hours}:00
Skip days: {skip_days} | Avg days vs plan: {avg_completion_day_offset}
High-energy tasks viable: {high_energy_viable}
Do not schedule tasks in skip hours. Prefer peak hours for deep work.
```

### 1.5 — Inject into TASK_BREAKDOWN

`TasksService.generateWeekTasks()` fetches behavioral profile → passes into `buildTaskBreakdownMessage()`.
Prompt extension: "Behavioral constraints: skip hours {skip_hours}. Prefer hours {preferred_hours}."

### 1.6 — Webapp: Home card

New `HomeCardType`: `'behavioral_insight'`
Emits when `skip_hours.length > 0` or `avg_completion_day_offset < -2`:
> "VICI has noticed you work best between 9am–12pm. Tasks scheduled in your peak window."

### Files

| Action | File |
|--------|------|
| CREATE | `src/behavioral/behavioral-signal.service.ts` |
| CREATE | `src/behavioral/behavioral.controller.ts` (GET /behavioral/profile) |
| CREATE | `src/behavioral/behavioral.module.ts` |
| CREATE | `supabase/migrations/20260317000038_behavioral_profiles.sql` |
| MODIFY | `src/agentic/proactive-scheduler.service.ts` (add Sunday cron) |
| MODIFY | `src/llm/prompts/agentic-system.prompt.ts` (behavioralProfile param) |
| MODIFY | `src/agentic/agent-runner.service.ts` (fetch + inject profile) |
| MODIFY | `src/tasks/tasks.service.ts` (pass profile to task breakdown) |
| MODIFY | `src/llm/prompts/task-breakdown.prompt.ts` (behavioral constraints) |
| MODIFY | `src/home/home.service.ts` (behavioral_insight card) |
| MODIFY | `src/app.module.ts` (import BehavioralModule) |

---

## Phase 2 — Integration Reading (OAuth + Historical Data)

**10 days. Biggest phase. No prerequisites.**

### What Gap It Closes
"VICI analyzed your Strava history." "GitHub: 22 commits this week."
Currently: webhook receiver exists but requires the client to POST manually. No OAuth flows. No historical data reads.

### 2.1 — Migration: `integration_tokens` table

File: `supabase/migrations/20260317000039_integration_tokens.sql`

```sql
CREATE TABLE integration_tokens (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id          UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  provider         TEXT NOT NULL,  -- 'github' | 'strava' | 'google_calendar' | 'notion' | 'linear'
  access_token     TEXT NOT NULL,  -- AES-256-GCM encrypted, key from INTEGRATION_ENCRYPTION_KEY env
  refresh_token    TEXT,
  token_expiry     TIMESTAMPTZ,
  scopes           TEXT[] DEFAULT '{}',
  provider_user_id TEXT,
  connected_at     TIMESTAMPTZ DEFAULT NOW(),
  last_synced_at   TIMESTAMPTZ,
  UNIQUE(user_id, provider)
);
-- RLS: service_role bypass + users see own rows (standard pattern)
```

### 2.2 — New service: `OAuthService`

File: `src/integrations/oauth.service.ts`

Methods:
- `getAuthUrl(provider, userId)` → redirect URL with `state = base64(userId:provider:timestamp)`
- `handleCallback(provider, code, state)` → exchange code, encrypt tokens, upsert `integration_tokens`, update `agentic_permissions.enabled_integrations`
- `getValidToken(userId, provider)` → read, auto-refresh if within 5 min of expiry, return decrypted access token
- `revokeToken(userId, provider)` → delete row, remove from enabled_integrations

Provider env vars: `GITHUB_CLIENT_ID/SECRET`, `STRAVA_CLIENT_ID/SECRET`, `GOOGLE_CLIENT_ID/SECRET`, `NOTION_CLIENT_ID/SECRET`, `LINEAR_CLIENT_ID/SECRET`, `INTEGRATION_ENCRYPTION_KEY` (32-byte hex for AES-256-GCM).

### 2.3 — New controller: `IntegrationOAuthController`

File: `src/integrations/integration-oauth.controller.ts`

Endpoints:
- `GET /integrations/:provider/connect` → returns `{ authUrl }` (client opens this)
- `GET /integrations/:provider/callback` → public OAuth redirect handler → redirect to `/app/settings?connected=:provider`
- `DELETE /integrations/:provider/revoke` → calls `revokeToken`
- `GET /integrations` → list connected providers with last_synced_at

### 2.4 — New service: `IntegrationReaderService`

File: `src/integrations/integration-reader.service.ts`

All methods call `OAuthService.getValidToken()` first. If not connected → `{ error: 'not_connected' }`.

```typescript
readStravaHistory(userId, days=30)
  → GET api.strava.com/v3/athlete/activities?per_page=30
  → Returns: { activities: [{type, distance_km, moving_time_min, start_date}] }

readGithubActivity(userId, days=30)
  → GET api.github.com/users/{login}/events
  → Returns: { pushes: [{repo, commit_count, date}], prs_merged, repos_active: string[] }

readGoogleCalendarEvents(userId, days=7)
  → GET calendar.googleapis.com/v3/calendars/primary/events
  → Returns: { busy_blocks: [{start, end, summary}], focus_hours_available }

readNotionTasks(userId)
  → POST api.notion.com/v1/databases/{id}/query
  → Returns: { tasks: [{title, status, due_date}] }

readLinearIssues(userId)
  → POST api.linear.app/graphql
  → Returns: { issues: [{title, state, completedAt}] }
```

### 2.5 — New agent tool: `integration_read`

File: `src/agentic/tools/base/integration.tool.ts`

```typescript
{
  name: 'integration_read',
  description: "Read historical data from a connected integration (strava/github/google_calendar/notion/linear).",
  riskTier: 0
}
```

The agent can call this to check recent GitHub commits, Strava workouts, or Calendar availability before planning.

### 2.6 — Integration sync cron (every 6 hours)

Add to `ProactiveSchedulerService`: `'integration-sync'` job, cron `0 */6 * * *`.
For users with ≥1 connected integration: queue agent-run with task:
> "INTEGRATION SYNC: Read recent activity from {connected integrations}. For each data point: match to pending tasks/milestones. Auto-complete confirmed completions. Log progress. Do NOT reshuffle — log only."

### 2.7 — Webapp: Settings page

File: `webapp/src/pages/Settings.tsx`

- Connected integrations list with Connect/Disconnect buttons
- Per-card: provider name, connection status, last synced, scopes
- Connect → hits `GET /integrations/:provider/connect`, opens authUrl
- Add "Settings" to `BottomNav.tsx`

### Files

| Action | File |
|--------|------|
| CREATE | `src/integrations/oauth.service.ts` |
| CREATE | `src/integrations/integration-oauth.controller.ts` |
| CREATE | `src/integrations/integration-reader.service.ts` |
| CREATE | `src/integrations/integrations.module.ts` |
| CREATE | `src/agentic/tools/base/integration.tool.ts` |
| CREATE | `supabase/migrations/20260317000039_integration_tokens.sql` |
| CREATE | `webapp/src/pages/Settings.tsx` |
| MODIFY | `src/agentic/proactive-scheduler.service.ts` (add 6h sync) |
| MODIFY | `src/agentic/agentic.module.ts` (register IntegrationTool) |
| MODIFY | `webapp/src/components/layout/BottomNav.tsx` (Settings link) |
| MODIFY | `.env.example` (all OAuth env var stubs) |

---

## Phase 3 — Interactive / Adaptive Sessions

**4 days. No external dependencies. Pure agent loop extension.**

### What Gap It Closes
"Student gets stuck on step 3 → VICI gives a hint."
Currently: one-shot model only. No way to reply to a completed session.

### Architecture

`agent_sessions.messages` already stores the full conversation. A reply is: append `{role: 'user', content: message}` to messages → re-run the agent loop from current state. `AgentRunnerService.run()` already detects `messages.length > 0` (isResume mode). The gap is just the HTTP endpoint and the message append.

### 3.1 — New endpoint: `POST /agentic/sessions/:id/reply`

In `AgenticController`:
1. Validate session belongs to user.
2. Validate `session.status === 'completed'` (only reply to completed sessions — prevents race conditions).
3. Append `{role: 'user', content: body.message}` to session.messages.
4. Set `session.status = 'running'`, increment `reply_count`, set `last_reply_at`.
5. Queue new `'agent-run'` job with sessionId (processor already handles this as resume).

### 3.2 — Extend AgentRunOptions

Add `replyMessage?: string` to `AgentRunOptions`. When present, runner appends it to loaded messages before entering the loop.

### 3.3 — Context window management for long replies

When `session.messages.length > 20` at reply time: summarize the first N-10 turns via `LlmRouterService.complete(CONTEXT_SUMMARIZE)` before resuming. Prevents overflow on long interactive sessions.

### 3.4 — Migration

File: `supabase/migrations/20260318000040_session_replies.sql`

```sql
ALTER TABLE agent_sessions
  ADD COLUMN IF NOT EXISTS reply_count INTEGER DEFAULT 0,
  ADD COLUMN IF NOT EXISTS last_reply_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS is_interactive BOOLEAN DEFAULT FALSE;
```

### 3.5 — Student hint mode in system prompt

In `buildAgenticSystemPrompt()` for `role = 'student'`, add:
```
When user replies "stuck", "help", "hint", "confused", "don't understand":
- Give a Socratic hint, not the answer: "What happens if you try X?"
- After 3 hints with no progress, give the answer WITH full explanation of the reasoning.
```

### 3.6 — Webapp: Session reply input

In `SessionCard`:
- Reply textarea + "Send" button (visible when `status === 'completed'`)
- After send: show "Running..." state (poll or WS)
- Badge: `reply_count > 0` → show "3 follow-ups"

In `ArtifactViewer`:
- "Ask a follow-up" button pre-fills reply input with artifact title

### Files

| Action | File |
|--------|------|
| MODIFY | `src/agentic/agentic.controller.ts` (add reply endpoint) |
| MODIFY | `src/agentic/agent-runner.service.ts` (replyMessage option + context trim) |
| MODIFY | `src/agentic/interfaces/agentic.interface.ts` (reply_count, is_interactive) |
| CREATE | `supabase/migrations/20260318000040_session_replies.sql` |
| MODIFY | `src/llm/prompts/agentic-system.prompt.ts` (student hint mode) |
| MODIFY | `webapp/src/pages/Agent.tsx` (reply input in SessionCard) |

---

## Phase 4 — Velocity and Timeline Intelligence

**7 days. Phase 1 recommended first (behavioral profile enriches velocity confidence).**

### What Gap It Closes
"3 days ahead of typical timeline. Submission viability preserved."
Currently: `milestones.completed_at` and `milestones.week_end` exist. Nothing computes their delta.

### 4.1 — New service: `VelocityService`

File: `src/velocity/velocity.service.ts`

Core method: `computeVelocity(userId, goalId): Promise<GoalVelocity>`

```typescript
interface GoalVelocity {
  goalId: string;
  scheduledMilestonesPerWeek: number;  // from week_start grouping
  actualMilestonesPerWeek: number;     // from completed_at grouping
  paceDeltaPercent: number;
  milestonesRemaining: number;
  weeksRemaining: number;              // goal.target_date - today
  weeksNeededAtCurrentPace: number;   // remaining / actualPerWeek
  isOnTrack: boolean;
  daysAheadOrBehind: number;           // negative = behind
  deadlineViable: boolean;
  confidencePercent: number;           // based on sample size
}
```

SQL (avoid N+1):
```sql
SELECT
  COUNT(*) FILTER (WHERE completed = TRUE) AS completed_count,
  COUNT(*) FILTER (WHERE completed = FALSE) AS remaining_count,
  AVG(EXTRACT(DAYS FROM (completed_at - week_start)))
    FILTER (WHERE completed = TRUE AND completed_at IS NOT NULL) AS avg_days_to_complete
FROM milestones
JOIN goal_phases ON milestones.phase_id = goal_phases.id
WHERE goal_phases.goal_id = $1
```

### 4.2 — Migration: `goal_velocity_snapshots`

File: `supabase/migrations/20260318000041_goal_velocity.sql`

```sql
CREATE TABLE goal_velocity_snapshots (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id              UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  goal_id              UUID NOT NULL REFERENCES user_goals(id) ON DELETE CASCADE,
  computed_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  scheduled_per_week   FLOAT NOT NULL DEFAULT 0,
  actual_per_week      FLOAT NOT NULL DEFAULT 0,
  pace_delta_percent   FLOAT NOT NULL DEFAULT 0,
  milestones_remaining INTEGER NOT NULL DEFAULT 0,
  weeks_remaining      FLOAT NOT NULL DEFAULT 0,
  weeks_needed_at_pace FLOAT NOT NULL DEFAULT 0,
  is_on_track          BOOLEAN NOT NULL DEFAULT TRUE,
  days_ahead_or_behind FLOAT NOT NULL DEFAULT 0,
  deadline_viable      BOOLEAN NOT NULL DEFAULT TRUE,
  confidence_percent   FLOAT NOT NULL DEFAULT 0,
  UNIQUE(goal_id, DATE_TRUNC('day', computed_at))
);
CREATE INDEX idx_velocity_user_goal ON goal_velocity_snapshots(user_id, goal_id, computed_at DESC);
-- Standard RLS policy
```

### 4.3 — Velocity refresh cron (daily at 06:30 UTC)

Add to `ProactiveSchedulerService`: fires 30 minutes before daily brief cron.
For each active user/goal: compute velocity → upsert snapshot.
If `is_on_track = false` AND `deadline_viable = false` AND was on-track yesterday → queue velocity alert agent-run:
> "VELOCITY ALERT: You are {N} days behind on '{goalTitle}'. Present recovery options: (1) descope milestones, (2) extend deadline, (3) reduce quality targets. Call reshuffle_plan with a concrete proposal. Do NOT auto-confirm — show the user the tradeoffs."

### 4.4 — Endpoints

- `GET /velocity/:goalId` — latest snapshot for goal
- `GET /velocity/all` — all goal snapshots for authenticated user

### 4.5 — Inject velocity into agent system prompt

When session has `goalId`: fetch snapshot → inject into `buildAgenticSystemPrompt()`:
```
## Goal Velocity (read before any plan changes)
- Current pace: {actualPerWeek} milestones/week (target: {scheduledPerWeek})
- Status: {N} days {ahead/behind} schedule
- Deadline viable: {yes/no}
```

### 4.6 — Webapp: Velocity panel in GoalDetail

In `webapp/src/components/work/GoalDetail.tsx`:
- Progress bar: actual vs scheduled pace
- Days ahead/behind badge: green (<0), amber (0–3), red (>3)
- Label: "On track for {date}" or "Recovery plan available"

### 4.7 — Velocity cards in Home

Two new `HomeCardType` variants:
- `'velocity_ahead'` — "You're {N} days ahead on '{goal}'. Good time for a stretch milestone."
- `'velocity_behind'` — "You're {N} days behind on '{goal}'. VICI has a recovery plan."

### Files

| Action | File |
|--------|------|
| CREATE | `src/velocity/velocity.service.ts` |
| CREATE | `src/velocity/velocity.controller.ts` |
| CREATE | `src/velocity/velocity.module.ts` |
| CREATE | `supabase/migrations/20260318000041_goal_velocity.sql` |
| MODIFY | `src/agentic/proactive-scheduler.service.ts` (add 06:30 velocity cron) |
| MODIFY | `src/home/home.service.ts` (velocity cards) |
| MODIFY | `src/llm/prompts/agentic-system.prompt.ts` (velocity context param) |
| MODIFY | `src/agentic/agent-runner.service.ts` (fetch velocity when goalId present) |
| MODIFY | `webapp/src/components/work/GoalDetail.tsx` (velocity panel) |
| MODIFY | `src/app.module.ts` (import VelocityModule) |

---

## Phase 5 — Cross-Session Behavioral Learning (Mem0 Bridge)

**5 days. Requires Phase 1.**

### What Gap It Closes
Mem0 only stores facts the agent explicitly writes via `memory_store`. Behavioral patterns (skip windows, productivity hours, velocity baseline) live only in `behavioral_profiles` DB table. The agent can't `memory_recall` them.

### 5.1 — New service: `BehavioralMemoryService`

File: `src/behavioral/behavioral-memory.service.ts`

Method: `synthesizeAndStore(userId): Promise<void>`

1. Fetches `behavioral_profiles` row.
2. Fetches last 30 days of `daily_analytics`.
3. Calls `LlmRouterService.complete(BEHAVIORAL_SYNTHESIS)` to generate 3–5 natural language facts from the raw data.
4. For each fact: calls `MemoryService.store(userId, fact)` (through existing density gate → Mem0).

Example output facts:
- "User consistently skips tasks scheduled before 8am (73% skip rate)."
- "User completes ENGINEERING tasks 2.1 days early but PRODUCTIVITY tasks 1.4 days late."
- "User has a 14-day morning run habit streak."
- "Most productive day: Tuesday (78% completion rate)."

### 5.2 — New LLM task type: `BEHAVIORAL_SYNTHESIS`

In `LlmTaskType` enum: add `BEHAVIORAL_SYNTHESIS = 'BEHAVIORAL_SYNTHESIS'`
Route to gpt-4o-mini (Tier 2 — same as MEMORY_SYNTHESIS).
Create prompt at `src/llm/prompts/behavioral-synthesis.prompt.ts`.

### 5.3 — Trigger synthesis weekly + post-session

Two trigger points:
1. After `BehavioralSignalService.analyzeUserPatterns()` completes on Sundays → call `BehavioralMemoryService.synthesizeAndStore()`.
2. In `AgenticQueueProcessor` after session completes: if `completed_sessions_since_last_synthesis >= 3`, trigger synthesis (check via `behavioral_profiles.last_synthesized_at`).

### 5.4 — Passive session metadata capture

In `AgentRunnerService.run()` on completion: write to `agent_sessions.session_metadata`:
- `start_hour: EXTRACT(HOUR FROM created_at)` — time-of-day signal
- `tool_sequence: tool_call_history.map(t => t.tool_name)` — tool usage pattern

New migration: `supabase/migrations/20260319000042_session_metadata.sql`
```sql
ALTER TABLE agent_sessions
  ADD COLUMN IF NOT EXISTS session_metadata JSONB DEFAULT '{}';
```

### 5.5 — Extend `memory_recall` tool with behavioral context

In `src/agentic/tools/base/memory.tool.ts`:
When query contains "schedule", "pattern", "habits", "when I work", "productive":
Also query `behavioral_profiles` → append as additional facts.
The agent sees a unified memory surface: Mem0 + system-inferred behavioral patterns.

### Files

| Action | File |
|--------|------|
| CREATE | `src/behavioral/behavioral-memory.service.ts` |
| CREATE | `src/llm/prompts/behavioral-synthesis.prompt.ts` |
| CREATE | `supabase/migrations/20260319000042_session_metadata.sql` |
| MODIFY | `src/behavioral/behavioral-signal.service.ts` (add session hour aggregation) |
| MODIFY | `src/behavioral/behavioral.module.ts` (export BehavioralMemoryService) |
| MODIFY | `src/agentic/agentic-queue.processor.ts` (trigger synthesis post-session) |
| MODIFY | `src/agentic/agent-runner.service.ts` (write session_metadata on completion) |
| MODIFY | `src/agentic/tools/base/memory.tool.ts` (extend memory_recall) |
| MODIFY | `src/llm/llm-task-type.enum.ts` (add BEHAVIORAL_SYNTHESIS) |
| MODIFY | `src/llm/llm-router.service.ts` (route BEHAVIORAL_SYNTHESIS → gpt-4o-mini) |

---

## Execution Order

### Recommended build sequence (to minimize blocking dependencies):

```
Week 1:   Phase 1 (Behavioral Pattern Detection)
Week 2:   Phase 3 (Interactive Sessions) + start Phase 4
Week 3:   Finish Phase 4 (Velocity)
Week 4:   Phase 5 (Behavioral Memory Bridge)
Week 5-6: Phase 2 (OAuth Integrations)
```

Phases 3 and 4 can be parallelized (zero file overlap).

### Day 1 Starter Checklist (Phase 1):

1. Apply migration `20260317000038_behavioral_profiles.sql` → `npx supabase db push`
2. Create `src/behavioral/` directory and `behavioral-signal.service.ts` with 5 SQL queries
3. Create `behavioral.module.ts` and import in `app.module.ts`
4. Add `GET /behavioral/profile` test endpoint (admin-only, triggers analysis for current user)
5. Verify query output is sane against real data (check numbers manually)

---

## Migration Sequence

| Number | File | Phase |
|--------|------|-------|
| 000038 | `20260317000038_behavioral_profiles.sql` | Phase 1 |
| 000039 | `20260317000039_integration_tokens.sql` | Phase 2 |
| 000040 | `20260318000040_session_replies.sql` | Phase 3 |
| 000041 | `20260318000041_goal_velocity.sql` | Phase 4 |
| 000042 | `20260319000042_session_metadata.sql` | Phase 5 |

---

## Cross-Cutting Rules

### RLS — every new table must follow this exact pattern:
```sql
ALTER TABLE new_table ENABLE ROW LEVEL SECURITY;
CREATE POLICY "srole_newtable" ON new_table FOR ALL TO service_role USING (true) WITH CHECK (true);
CREATE POLICY "user_own_newtable" ON new_table FOR ALL TO authenticated
  USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
```

### LLM routing — all new calls through LlmRouterService:
- `BEHAVIORAL_SYNTHESIS` → gpt-4o-mini (Tier 1/2, fast+cheap)
- No new Anthropic calls in any of the 5 phases

### Statelessness — Phase 2 OAuthService must NOT cache tokens in memory:
- Always read from Supabase, decrypt at call time
- INTEGRATION_ENCRYPTION_KEY stays in env vars, never logged

### System prompt token budget:
- Behavioral profile injection: under 150 tokens
- Format: `"Skip: [22,0,1,2,3] | Peak: [9,10,11] | Offset: -1.2d"` (compact numbers, not verbose prose)
- Velocity context injection: under 100 tokens

### Critical files all 5 phases touch:
- `src/agentic/proactive-scheduler.service.ts` — add crons for Phase 1, 2, 4
- `src/agentic/agent-runner.service.ts` — inject context for Phase 1, 3, 4; write metadata for Phase 5
- `src/llm/prompts/agentic-system.prompt.ts` — behavioral, velocity, hint mode
- `src/app.module.ts` — import BehavioralModule, IntegrationsModule, VelocityModule

---

## What This Unlocks (Constitution Case Coverage After All 5 Phases)

| Constitution Case | Before | After |
|---|---|---|
| PhD student — research paper | 30% | 65% (+ behavioral scheduling, velocity tracking) |
| Founder — benchmark | 65% | 80% (+ GitHub history, integration read tool) |
| CS student — learning | 50% | 75% (+ interactive replies, hint mode, behavioral scheduling) |
| Half-marathon training | 25% | 70% (+ Strava history, behavioral patterns, velocity pacing) |
| UPSC exam prep | 40% | 65% (+ interactive Q&A, behavioral learning, velocity) |

**Overall: ~35% → ~70% of the constitution vision implemented.**

The remaining 30% requires features that are either out-of-scope MVP (native Anki sync, Zotero PDF annotation, Twitter API) or require physical world access (sensor data, actual code execution on user's own machine) that no cloud agent can do.
