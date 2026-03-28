# VICI Production Sprint — 30-Day Design Spec

**Date:** 2026-03-27
**Deadline:** 2026-04-26 (30 days)
**Goal:** Ship VICI to real users. Not perfect — functional, usable, feedback-ready.
**Structure:** 15 days build + 15 days polish/test/bugfix

## Team Structure

| Person | Workstream | Scope | Repos |
|--------|-----------|-------|-------|
| **Rudra** | Agent + Integrations | Agentic engine, 32+ tools, OAuth integrations, Telegram, push infra, NLP parser, security | Both |
| **Person A** | Goals/Tasks | Todoist/Trello-level task management, NLP input, tags, filters, reminders, team collaboration, conflict resolution | Both |
| **Person B** | Community/Cohort/Circles | Usable chat/social: blocking, media, read receipts, profiles, cohort hierarchy, push notifications | Both |

Each person owns their feature **end-to-end** (backend NestJS + Flutter frontend).

## Repos

- `vici-backend` — NestJS API (this repo)
- `vici-frontend` — Flutter app (`vici_app/`)

## Git Workflow — Option B: Feature branches + develop buffer

### Branch Structure

```
main              <- production-ready, protected, deploy triggers here
  └── develop     <- integration branch, staging deploys, all PRs target here
       ├── goals/nlp-task-input
       ├── goals/tags-filters
       ├── community/blocking-reporting
       ├── community/media-messages
       ├── agent/tavily-search
       └── agent/integration-writes
```

### Rules

1. **Nobody pushes directly to `main` or `develop`.** All work goes through PRs.
2. **All PRs target `develop`**, not main.
3. **Feature branches live max 2 days.** Keep PRs small and focused.
4. **Branch naming:** `{workstream}/{feature-name}`
   - Goals: `goals/nlp-input`, `goals/subtask-hierarchy`, `goals/kanban-view`
   - Community: `community/blocking`, `community/media-messages`, `community/read-receipts`
   - Agent: `agent/tavily`, `agent/oauth-tools`, `agent/telegram`
5. **PR requires:** 1 approval from any teammate + CI passing.
6. **`develop` -> `main` merge:** End of each week (Friday) after smoke test.
7. **Shared files:** If your PR touches `app.module.ts`, `main.ts`, `package.json`, or `app_router.dart` — mention it in PR description and ping the team.
8. **Conflict resolution:** If two PRs touch the same file, the second one rebases. Whoever merges second handles the rebase.
9. **Commit messages:** Conventional commits — `feat:`, `fix:`, `refactor:`, `chore:`, `docs:`.

### CODEOWNERS (backend: `.github/CODEOWNERS`)

```
src/goals/          @goals-person
src/tasks/          @goals-person
src/calendar/       @goals-person
src/reshuffling/    @goals-person
src/community/      @community-person
src/messaging/      @community-person
src/agentic/        @rudra
src/integrations/   @rudra
src/llm/            @rudra
src/memory/         @rudra
src/home/           @rudra
src/analytics/      @rudra
```

### CODEOWNERS (frontend: `.github/CODEOWNERS`)

```
lib/features/roadmap/     @goals-person
lib/features/work/        @goals-person
lib/features/home/        @rudra
lib/features/agent/       @rudra
lib/features/activity/    @rudra
lib/features/community/   @community-person
lib/features/settings/    @community-person (profile) + @rudra (integrations)
lib/core/                 @rudra
lib/shared/               anyone (coordinate)
```

### CI/CD (GitHub Actions)

**Backend (`vici-backend`):**
- On PR to `develop`: `tsc --noEmit` + `eslint` + `npm run build`
- On merge to `main`: Deploy to Railway

**Frontend (`vici-frontend`):**
- On PR to `develop`: `flutter analyze` + `flutter build apk --debug`
- On merge to `main`: Build release APK/IPA

### Weekly Integration Cadence

- **Friday Week 1 (Day 5):** All merge to develop. Smoke test.
- **Friday Week 2 (Day 10):** Merge to develop. Full integration test.
- **Day 15:** Merge develop -> main. Feature-complete milestone.
- **Days 16-30:** PRs to develop, merge to main every Wed + Fri.

---

## Workstream 1: Goals/Tasks (Person A) — 15 Days

### Mission
Take goals+tasks from MVP to Todoist/Trello/Superlist quality. Tasks become first-class citizens — standalone tasks (no goal required) alongside goal-linked tasks.

### Current State
- Goal CRUD with phases -> milestones -> AI breakdown
- Tasks table with basic fields (title, status, priority, due_at, assigned_to, parent_task_id, recurrence_rule)
- Task generation from milestones (LLM)
- Habit logging, auto-verify hooks
- Flutter: Roadmap screen with goals, phase stepper, task list with filters

### Backend Schedule (Days 1-10)

| Day | Feature | Details |
|-----|---------|---------|
| 1 | **Standalone tasks + Projects** | Tasks without goal_id. `projects` table (workspace containers, link to cohorts for team projects). Update DTOs, remove goal_id NOT NULL constraint. `sort_order` column for manual ordering. |
| 2 | **NLP task input** | `POST /tasks/parse` — send natural text ("Pick Sam from school tomorrow 3pm"), returns structured task data. Uses `NlpParserService` from Agent workstream (shipped Day 1). Confidence score — if low, return suggestions. |
| 3 | **Tags system** | `tags` + `entity_tags` tables (from constitution schema). CRUD endpoints. Filter tasks by tags. Bulk tag operations. Auto-suggest tags based on task content. |
| 4 | **Subtask hierarchy** | Use existing `parent_task_id` + `root_task_id`. Indented fetch (tree query). Progress rollup (3/5 subtasks done = 60%). Reparent via PATCH. Max depth limit (5 levels). |
| 5 | **Filters + sort + search** | Query params: `?status=TODO&priority=1&tag=urgent&assignee=uuid&due_before=date&q=text`. Full-text search via Supabase `to_tsvector`. Saved filter presets table. |
| 6 | **Reminders** | `task_reminders` table (task_id, remind_at, type: push/in_app, sent: bool). BullMQ scheduled jobs that fire at remind_at. Push via `PushNotificationService` (from Agent workstream Day 1). |
| 7 | **Task comments + attachments** | `task_comments` table with CRUD. `task_attachments` via Supabase Storage upload. File size limits (10MB). Thumbnail generation for images. |
| 8 | **Team collaboration** | Projects link to cohorts via `cohort_id`. Task assignment within cohort. `task_activity_log` table (created, status_changed, assigned, commented). Role-based permissions (admin can assign, viewer can only read). |
| 9 | **Conflict resolution** | `updated_at` optimistic locking — if stale, return 409 with both versions. Client shows merge UI. `PATCH /tasks/bulk` for batch operations (status, tags, assign). |
| 10 | **Recurrence engine** | Expand `recurrence_rule` JSONB into recurring instances. Support: daily, weekly (specific days), monthly, custom interval. "Complete today" generates next occurrence. Skip/reschedule support. |

### Flutter Schedule (Days 6-15, overlapping with backend)

| Day | Screen | Details |
|-----|--------|---------|
| 6 | **Task creation** | NLP text input bar with live-parsed preview (title, date, tags extracted). Manual form fallback. Quick-add from any screen via enhanced FAB. |
| 7 | **Task detail** | Full screen: title, description, subtasks (indented checklist), comments thread, attachments grid, assignee picker, tag chips, reminder picker, recurrence selector, activity timeline. |
| 8 | **List + Board views** | Toggle between list view (current) and Kanban board (columns = status: TODO, IN_PROGRESS, BLOCKED, REVIEW, DONE). Drag-and-drop between columns. |
| 9 | **Calendar view** | Month/week toggle. Tasks shown on due dates. Tap date to create. Drag task to reschedule. Color-coded by priority/project. |
| 10 | **Filters + search UI** | Filter bar with tappable chips (status, priority, tag, assignee). Search field with results. Saved filter presets. |
| 11 | **Project/workspace screens** | Project list, project detail (tasks grouped), member management, invite flow (link to cohort). |
| 12 | **Team features** | Assignee picker with cohort members. Handoff flow with reason. Activity timeline per task. |
| 13 | **Reminders + recurrence UI** | Reminder picker (relative: "30 min before", "1 day before" / absolute). Recurrence rule builder (daily, weekly on Mon/Wed/Fri, monthly). Notification permission request. |
| 14 | **Drag-and-drop + bulk ops** | Reorder tasks in list. Multi-select mode (long press). Bulk actions bar: change status, assign, tag, delete. |
| 15 | **Polish** | Empty states, error recovery, optimistic UI updates, pull-to-refresh, pagination for long lists. |

### Schema Changes

```sql
-- Projects (workspace containers)
CREATE TABLE projects (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  description TEXT,
  cohort_id UUID REFERENCES cohorts(cohort_id),
  created_by UUID REFERENCES users(id),
  color TEXT,
  icon TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX idx_projects_cohort ON projects(cohort_id);

-- Tasks updates
ALTER TABLE tasks ADD COLUMN project_id UUID REFERENCES projects(id);
ALTER TABLE tasks ADD COLUMN sort_order INTEGER DEFAULT 0;
ALTER TABLE tasks ALTER COLUMN goal_id DROP NOT NULL;

-- Tags (from constitution)
CREATE TABLE tags (
  tag_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tag_text TEXT UNIQUE NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE TABLE entity_tags (
  entity_type TEXT NOT NULL,
  entity_id UUID NOT NULL,
  tag_id UUID REFERENCES tags(tag_id),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  PRIMARY KEY (entity_type, entity_id, tag_id)
);
CREATE INDEX idx_entity_tags ON entity_tags(entity_type, entity_id);

-- Reminders
CREATE TABLE task_reminders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id UUID REFERENCES tasks(task_id),
  user_id UUID REFERENCES users(id),
  remind_at TIMESTAMPTZ NOT NULL,
  type TEXT DEFAULT 'push',
  sent BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX idx_reminders_pending ON task_reminders(remind_at) WHERE sent = FALSE;

-- Comments
CREATE TABLE task_comments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id UUID REFERENCES tasks(task_id),
  user_id UUID REFERENCES users(id),
  content TEXT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Attachments
CREATE TABLE task_attachments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id UUID REFERENCES tasks(task_id),
  user_id UUID REFERENCES users(id),
  file_name TEXT NOT NULL,
  file_url TEXT NOT NULL,
  file_size INTEGER,
  mime_type TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Activity log
CREATE TABLE task_activity_log (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id UUID REFERENCES tasks(task_id),
  user_id UUID REFERENCES users(id),
  action TEXT NOT NULL,
  details JSONB,
  created_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX idx_task_activity ON task_activity_log(task_id, created_at DESC);

-- Saved filters
CREATE TABLE saved_filters (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES users(id),
  name TEXT NOT NULL,
  filter_config JSONB NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW()
);
```

---

## Workstream 2: Community/Cohort/Circles (Person B) — 15 Days

### Mission
Make community usable. Not perfect, but no missing essentials. Users should be able to chat, share, block, and organize without hitting broken features.

### Current State
- Community matching (pgvector + scoring, accept/reject)
- Cohorts (CRUD, 13 endpoints, channels, messages, roles: admin/member)
- Circles (DM + group, messages)
- WebSocket messaging (Socket.io + Redis adapter)
- Feed (posts, comments, reactions)
- Notifications (4 endpoints)
- Flutter: Community screen with 4 tabs (Feed, Discover, Cohorts, Circles + chat)

### Backend Schedule (Days 1-10)

| Day | Feature | Details |
|-----|---------|---------|
| 1 | **Blocking + reporting** | `user_blocks` table. `content_reports` table. Block filters across ALL queries: feed, matches, messages, search. Blocked user can't message or see your content. Report with reason (spam, harassment, inappropriate, other). |
| 2 | **Media messages** | Supabase Storage upload endpoint `POST /media/upload`. `message_attachments` table (message_id, message_type, file_url, mime_type, thumbnail_url). Support in circles + cohort channels. Image thumbnail generation. Max file size 25MB. |
| 3 | **Read receipts** | `message_reads` table (message_id, user_id, read_at). WebSocket event `message:read`. Batch mark-read on conversation open. Return last_read_at per member in circle/channel queries. Unread count per conversation. |
| 4 | **Message edit + delete + reply** | Soft delete via `deleted_at` column. Edit with `edited_at` timestamp. "edited" indicator in UI. "This message was deleted" placeholder. `reply_to_id` for threaded replies. Only author can edit; author + admin can delete. |
| 5 | **Online presence** | WebSocket heartbeat tracking. Redis hash `user:presence:{id}` with TTL. Emit `presence:update` events. Online/offline/last-seen status. Presence in circle member list + chat header. |
| 6 | **Cohort hierarchy + permissions** | Roles: `owner`, `admin`, `moderator`, `member`. Permission matrix: invite (admin+), kick (admin+), create channels (mod+), pin messages (mod+), manage roles (owner+admin). Store as role column on `cohort_members`. |
| 7 | **Cohort invites + discovery** | `cohort_invites` table with code, expiry, max_uses. `GET /cohorts/discover` for public cohorts. Join request flow for private cohorts (`cohort_join_requests` table). Cohort categories/tags. |
| 8 | **Pin + mute** | Pin messages in channels (pinned_at, pinned_by). `muted_conversations` table (user_id, entity_type, entity_id, muted_until). Mute suppresses push notifications but not in-app badge. |
| 9 | **Public profiles** | `user_profile_entries` table (education, work, project, certification). `GET /users/:id/profile` — bio, profession, education, projects, ongoing/completed goals (if shared), community stats, connected integrations as badges. Edit own profile endpoints. |
| 10 | **Push notification triggers** | Wire `PushNotificationService` (from Agent workstream) into: new message (if not muted), cohort invite, match suggestion, mention in post/comment. Respect mute + DND settings. Batch notifications (don't spam). |

### Flutter Schedule (Days 6-15)

| Day | Screen | Details |
|-----|--------|---------|
| 6 | **Chat UI upgrade** | Message bubbles with timestamp + delivery status (sent/delivered/read ticks). Long-press menu (reply, edit, delete, pin). Scroll-to-unread marker. Media preview in bubbles. |
| 7 | **Media picker + preview** | Camera + gallery image picker. File picker for documents. Image preview before send. In-chat media viewer (tap to fullscreen, pinch zoom). Video player. Upload progress indicator. |
| 8 | **Block + report UI** | Block from profile page or chat (long-press → block). Report modal with reason picker + optional details. Blocked users list in settings with unblock option. |
| 9 | **Profile pages** | View profile: avatar (large), name, bio, profession, education history, projects/works portfolio, ongoing goals (progress bars), completed goals by domain, community stats. Edit own profile form. Tap any avatar anywhere → navigate to profile. |
| 10 | **Cohort management** | Cohort settings: edit name/description/avatar, member list with roles, role assignment (tap member → change role), kick member, invite link generator with copy/share, join request approval queue. |
| 11 | **Cohort discovery** | Browse public cohorts (grid/list). Search by name/category. Category filter chips. Join button (instant for public, request for private). Create cohort screen. |
| 12 | **Notification center** | Full notification list grouped by type (messages, invites, matches, tasks). Tap to navigate to source. Mark individual/all as read. Clear all. Badge count on bottom nav bell icon. |
| 13 | **Presence + reply threads** | Green dot on online avatars. "Last seen 5m ago" in chat header. Reply preview in chat (quoted message above reply). Tap reply to scroll to original. |
| 14 | **Mute + notification settings** | Per-conversation mute toggle (in chat header). Global notification preferences screen (toggle each type). DND schedule picker (e.g., 10pm-8am). |
| 15 | **Polish** | Empty states for all lists. Error recovery (retry buttons). Pagination for messages (load more on scroll up). Smooth animations. Keyboard handling in chat. |

### Schema Changes

```sql
-- Blocking
CREATE TABLE user_blocks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  blocker_id UUID REFERENCES users(id),
  blocked_id UUID REFERENCES users(id),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(blocker_id, blocked_id)
);
CREATE INDEX idx_blocks_blocker ON user_blocks(blocker_id);
CREATE INDEX idx_blocks_blocked ON user_blocks(blocked_id);

-- Reporting
CREATE TABLE content_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_id UUID REFERENCES users(id),
  entity_type TEXT NOT NULL,
  entity_id UUID NOT NULL,
  reason TEXT NOT NULL,
  details TEXT,
  status TEXT DEFAULT 'pending',
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Message attachments
CREATE TABLE message_attachments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id UUID NOT NULL,
  message_type TEXT NOT NULL,
  file_url TEXT NOT NULL,
  file_name TEXT NOT NULL,
  mime_type TEXT,
  file_size INTEGER,
  thumbnail_url TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Read receipts
CREATE TABLE message_reads (
  message_id UUID NOT NULL,
  message_type TEXT NOT NULL,
  user_id UUID REFERENCES users(id),
  read_at TIMESTAMPTZ DEFAULT NOW(),
  PRIMARY KEY (message_id, user_id)
);

-- Message updates (apply to both circle_messages and cohort_messages)
ALTER TABLE circle_messages ADD COLUMN edited_at TIMESTAMPTZ;
ALTER TABLE circle_messages ADD COLUMN deleted_at TIMESTAMPTZ;
ALTER TABLE circle_messages ADD COLUMN reply_to_id UUID;
ALTER TABLE circle_messages ADD COLUMN pinned_at TIMESTAMPTZ;
ALTER TABLE circle_messages ADD COLUMN pinned_by UUID;
ALTER TABLE cohort_messages ADD COLUMN edited_at TIMESTAMPTZ;
ALTER TABLE cohort_messages ADD COLUMN deleted_at TIMESTAMPTZ;
ALTER TABLE cohort_messages ADD COLUMN reply_to_id UUID;
ALTER TABLE cohort_messages ADD COLUMN pinned_at TIMESTAMPTZ;
ALTER TABLE cohort_messages ADD COLUMN pinned_by UUID;

-- Mute
CREATE TABLE muted_conversations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES users(id),
  entity_type TEXT NOT NULL,
  entity_id UUID NOT NULL,
  muted_until TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(user_id, entity_type, entity_id)
);

-- Cohort invites
CREATE TABLE cohort_invites (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  cohort_id UUID REFERENCES cohorts(cohort_id),
  code TEXT UNIQUE NOT NULL,
  created_by UUID REFERENCES users(id),
  max_uses INTEGER,
  use_count INTEGER DEFAULT 0,
  expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Cohort join requests
CREATE TABLE cohort_join_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  cohort_id UUID REFERENCES cohorts(cohort_id),
  user_id UUID REFERENCES users(id),
  status TEXT DEFAULT 'pending',
  reviewed_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(cohort_id, user_id)
);

-- Device tokens (push notifications)
CREATE TABLE device_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES users(id),
  token TEXT NOT NULL,
  platform TEXT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(user_id, token)
);

-- Profile entries (rich profiles)
CREATE TABLE user_profile_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES users(id),
  entry_type TEXT NOT NULL,
  title TEXT NOT NULL,
  subtitle TEXT,
  description TEXT,
  url TEXT,
  image_url TEXT,
  start_date DATE,
  end_date DATE,
  sort_order INTEGER DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX idx_profile_entries ON user_profile_entries(user_id, entry_type);
```

---

## Workstream 3: Agent + Integrations (Rudra) — 15 Days

### Mission
Make the agent genuinely useful with 32+ tools, real integrations, proactive intelligence, and the shared infrastructure (NLP, push, FCM) that the other workstreams depend on.

### Current State
- Agent execution engine (23 tools, DomainPlanner, TaskClassifier, tool pipeline with 6 wrappers)
- OAuth for 5 providers (GitHub, Strava, Google, Notion, Linear) — read-only
- Integration reader, Lambda sandbox (Python 3.12, Node 20)
- Memory system (Mem0), daily briefs (BullMQ)
- Pipeline state table (shipped)

### Backend Schedule (Days 1-15)

| Day | Feature | Details |
|-----|---------|---------|
| 1 | **NLP parser + Push infra** | `NlpParserService.parse(text)` → `{title, due_at, priority, tags[], recurrence}`. Tier 1 LLM call. `PushNotificationService` using firebase-admin. `device_tokens` table + `POST /devices/register` endpoint. **Unblocks Goals (Day 2) and Community (Day 10).** |
| 2 | **Tavily + Perplexity + Google Maps** | Swap `web_search` to Tavily SDK (same tool name, better results). Add `perplexity_search` tool for research/learning domains. Add `local_search` tool (Google Maps Places API). Update DomainPlanner briefs. |
| 3 | **Dynamic tool loading architecture** | Refactor `ToolRegistryService` for 3 tiers: A (always in prompt, ~20 core tools), B (injected based on task classification, ~10), C (discoverable via `search_tools` meta-tool). Prevents prompt bloat as tools scale to 100+. |
| 4 | **Platform-key tools batch 1** (10 tools) | `youtube_transcript`, `arxiv_search_enhanced`, `wikipedia_fetch`, `news_search`, `google_scholar`, `patent_search`, `stack_overflow`, `weather`, `stock_crypto`, `pdf_parse`. No OAuth needed — platform API keys. Each tool ~50-100 lines. |
| 5 | **Platform-key tools batch 2** (12 tools) | `translate`, `chart_generate`, `nutrition_lookup`, `currency_convert`, `product_hunt`, `crunchbase`, `url_screenshot`, `qr_code`, `kaggle`, `huggingface`, `image_generate` (upgrade from DALL-E only to DALL-E + Flux), `flashcard_generate`. Completes all 22 no-OAuth tools. |
| 6 | **Nango OAuth hub** | Set up Nango for managed OAuth. Single `POST /integrations/connect/:provider` → Nango handles token exchange, refresh, storage. Migrate existing 5 providers (GitHub, Strava, Google, Notion, Linear) to Nango. Unified `IntegrationTokenService` with auto-refresh. |
| 7 | **OAuth tools batch 1** (5 tools) | `gmail` (send/draft/read/search), `google_calendar` (create/list/update/free_time), `google_docs` (create/read/export), `google_sheets` (create/read/write), `slack` (send/read/search). Google = 1 OAuth flow for 4 tools. |
| 8 | **OAuth tools batch 2** (5 tools) | `notion` (create/update/query), `github` (create_issue/create_pr/get_file — upgrade from read-only), `strava` (activities/stats — upgrade), `todoist` (create/complete — sync with VICI tasks), `apple_health` (workouts/steps/sleep via HealthKit bridge in Flutter). |
| 9 | **Integration writes + auto-verify** | `IntegrationWriterService` — create calendar events, GitHub issues, Notion pages, Linear issues via OAuth tools. `AutoVerifyService` — when integration data confirms task completion (PR merged, run logged, event attended), auto-mark VICI task done. Webhook receivers for GitHub/Strava/Google. |
| 10 | **Telegram channel** | Inbound webhook → classify intent → BullMQ agent queue → response via Telegram Bot API. `user_channel_connections` table (user_id, channel, channel_user_id). Proactive nudges: deadline warnings, daily brief, slip detection via Telegram. **Start WhatsApp Business API approval today** (long lead time). |
| 11 | **Agent proactive intelligence** | Smart daily briefs (not summaries — actionable: "You have 3 tasks due today, your energy pattern says do X first"). Slip detection → auto-suggest reshuffle. Deadline warning push (3 days, 1 day, today). Scheduled BullMQ cron: daily brief at 7am user-local, weekly review Sunday evening. |
| 12 | **Agent chat + streaming** | Multi-turn context (session memory across messages). SSE streaming tokens in chat responses. Artifact rendering (markdown docs, code blocks, charts). Session resume after suspension (user approves → agent continues). Better error UX when tools fail. |
| 13 | **Security hardening** | Prompt injection detection layer in tool pipeline (pattern matching + LLM classifier). Per-user rate limiting (Redis sliding window: 100 req/min API, 20 agent sessions/day). Input sanitization on all LLM-facing fields. Agent action audit log table. OWASP review of auth + file upload + SSE endpoints. |
| 14 | **Flutter — Agent + Settings + Integrations** | Agent chat with SSE streaming + markdown rendering + artifact cards. Settings screen: profile edit, notification prefs, agent permission toggles. Integration connection page: list providers, OAuth flow (in-app browser → deep link callback), connected/disconnected status, disconnect. Push notification token registration on app start. |
| 15 | **Flutter — Onboarding + cross-team** | First-time user flow: welcome → set first goal → SSE breakdown → agent introduces itself (skippable). Wire NLP parser into Goals person's task creation. Wire push service into Community person's message notifications. Shared widget polish. |

### Polish Phase (Days 16-30)

| Days | Focus |
|------|-------|
| 16-18 | **Tool testing** — Run every tool through real scenarios per domain (researcher, student, founder, athlete, professional). Fix failures. Update DomainPlanner domain briefs to correctly assign new tools. |
| 19-20 | **MCP server integrations** — Drop in `@modelcontextprotocol/server-github`, `server-google-maps`, Notion MCP, Linear MCP as supplementary tool sources. |
| 21-22 | **WhatsApp integration** (if Meta approval lands). Slack channel integration (reuse Telegram pattern). |
| 23-25 | **E2E testing** — New comprehensive test suite covering all 3 workstreams end-to-end. Stress test agent with 50+ diverse goals across all domains. Fix edge cases. |
| 26-27 | **Performance** — Tool response time audit, LLM token optimization (are prompts too long?), Redis caching on hot paths, Supavisor connection pool tuning. |
| 28-29 | **Bug fixes** — From team testing + early user feedback. |
| 30 | **Production deploy** — Railway env vars verified, health checks passing, `develop` → `main` final merge, team walkthrough, monitoring setup. |

### New Tools Summary (32 total in P1)

**Platform-key (no OAuth) — 22 tools:**
perplexity_search, youtube_transcript, arxiv_search_enhanced, wikipedia_fetch, news_search, google_scholar, patent_search, stack_overflow, weather, stock_crypto, pdf_parse, translate, chart_generate, nutrition_lookup, currency_convert, product_hunt, crunchbase, url_screenshot, qr_code, kaggle, huggingface, flashcard_generate

**OAuth tools — 10 tools:**
gmail, google_calendar, google_docs, google_sheets, slack, notion (write), github (write), strava (enhanced), todoist, apple_health

---

## Cross-Workstream Dependencies

```
Day 1: Rudra ships NLP parser + Push infra
         |
Day 2: Goals person uses NlpParserService for task input
         |
Day 10: Community person wires PushNotificationService for messages

Day 6: Rudra ships Nango OAuth hub
         |
Day 8+: Goals person can use integration data for auto-verify
         Community person can show integration badges on profiles

Day 15: Feature-complete milestone — all merge to main
```

### Shared Files Coordination

These files will be touched by multiple people. Rules:
- `src/app.module.ts` — imports new modules. Add yours, don't remove others. PR description must say "adds XModule".
- `package.json` — new dependencies. Use exact versions. Don't upgrade existing deps without team approval.
- `lib/core/router/app_router.dart` — new routes. Add under your branch in the StatefulShellRoute.
- `lib/shared/theme/app_theme.dart` — don't change existing colors. Add new ones if needed.
- `lib/features/shell/shell_screen.dart` — bottom nav. Coordinate any tab changes.

---

## Constitution Updates Required

The Product Constitution v2.1 needs these amendments:

1. **Tasks are first-class.** Section 1.2 currently says "Tasks are optional." Amend to: "Tasks are the atomic execution unit. They can be standalone (unlinked to any goal) or goal-linked (generated from milestones). Users can add tasks freely — 'pick Sam from school' is as valid as a goal milestone."

2. **Projects/workspaces.** Add new section 1.6: "Projects group tasks into workspaces. Projects can be personal or team-linked (via cohort_id). Team projects inherit cohort membership and roles."

3. **Team collaboration.** Section 4 currently describes community as matching + cohorts. Add: "Cohorts serve dual purpose — social communities AND team workspaces. Hierarchical roles (owner > admin > moderator > member) enable enterprise use: project management, task delegation, role-based access."

4. **Rich profiles.** Add section 4.6: "User profiles are living portfolios — profession, education, projects/works, ongoing goals, completed achievements, connected integrations. Profiles are inferred from interactions AND manually editable."

5. **Messaging channels.** Add section 5.4: "VICI is reachable via Telegram (launch), WhatsApp (post-approval), and Slack. Inbound messages route through the same agentic pipeline. Proactive nudges (briefs, warnings, slip detection) delivered via connected channels."
