-- Pipeline state table: tracks inter-task data handoff for chained agent sessions.
-- Solves: task N+1 can't find the file/path task N produced, because mem0 doesn't store paths.
-- Design: linked-list per goal — each step writes its output key; next step reads the last entry.
-- Cleared after goal pipeline completes (not mid-chain).

create table if not exists pipeline_state (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references auth.users(id) on delete cascade,
  goal_id         uuid not null references user_goals(id) on delete cascade,
  pipeline_run_id uuid not null,          -- groups all steps of one generate-week run
  step_name       text not null,          -- e.g. "download_dataset", "eda", "feature_engineering"
  step_number     int  not null default 0,
  output_storage_key text,                -- Supabase Storage path (e.g. "pipelines/{goal_id}/data.csv")
  output_summary  text,                   -- ≤300 chars: what was produced
  status          text not null default 'completed' check (status in ('completed', 'failed', 'skipped')),
  created_at      timestamptz not null default now()
);

-- Index for the most common read: latest step for a given goal
create index pipeline_state_goal_step_idx
  on pipeline_state(goal_id, step_number desc, created_at desc);

-- RLS: users can only read/write their own pipeline state
alter table pipeline_state enable row level security;

create policy "pipeline_state_user_access" on pipeline_state
  for all using (user_id = auth.uid());

-- Service role bypasses RLS (used by backend)
create policy "pipeline_state_service_role" on pipeline_state
  for all to service_role using (true);
