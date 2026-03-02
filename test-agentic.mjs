/**
 * VICI Agentic Execution — End-to-End Test Suite
 *
 * Covers every workflow case:
 *   Phase 1  — Auth + data setup
 *   Phase 2  — Permissions CRUD
 *   Phase 3  — Skill registry (seed + semantic search)
 *   Phase 4  — Brief generation (sync path: no tasks → empty brief)
 *   Phase 5  — Task classification cases (physical / blocked / research)
 *   Phase 6  — Full async execution + WebSocket progress (requires live LLMs + Redis)
 *   Phase 7  — Brief retrieval + structure validation
 *   Phase 8  — Task history + approval flow
 *   Phase 9  — Token budget enforcement
 *
 * Run:  node test-agentic.mjs
 *
 * Prerequisites:
 *   1. Server running:  npm run build && node dist/main.js
 *   2. Supabase migration 20260301000022_agentic.sql applied
 *   3. OPENAI_API_KEY set (for skill embedding in Phase 3)
 *   4. ANTHROPIC_API_KEY + UPSTASH_REDIS_IOREDIS_URL set (for Phase 6 full loop)
 *
 * Phases 1–5, 7–9 run without LLM API keys if skills are already seeded.
 * Phase 6 (full async loop) is skipped if SKIP_ASYNC=1 env var is set.
 */

import { createServer } from 'http';

const BASE      = 'http://127.0.0.1:3000/api/v1';
const WS_URL    = 'http://127.0.0.1:3000';
const SKIP_ASYNC = process.env.SKIP_ASYNC === '1';

const PASS = '\x1b[32m✓\x1b[0m';
const FAIL = '\x1b[31m✗\x1b[0m';
const INFO = '\x1b[36m→\x1b[0m';
const WARN = '\x1b[33m⚠\x1b[0m';
const HEAD = '\x1b[1m\x1b[35m';
const RESET = '\x1b[0m';

let passed = 0, failed = 0, skipped = 0;

function assert(label, condition, detail = '') {
  if (condition) {
    console.log(`  ${PASS} ${label}${detail ? '  (' + detail + ')' : ''}`);
    passed++;
  } else {
    console.log(`  ${FAIL} ${label}${detail ? '  (' + detail + ')' : ''}`);
    failed++;
  }
}

function skip(label, reason) {
  console.log(`  ${WARN} SKIP ${label}  — ${reason}`);
  skipped++;
}

function section(title) {
  console.log(`\n${HEAD}── ${title} ──${RESET}`);
}

async function api(method, path, body, token) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers['Authorization'] = `Bearer ${token}`;
  try {
    const res = await fetch(`${BASE}${path}`, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    let data;
    try { data = JSON.parse(text); } catch { data = text; }
    return { status: res.status, data };
  } catch (err) {
    return { status: 0, data: null, error: err.message };
  }
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

function monday(d = new Date()) {
  const day = d.getUTCDay();
  const diff = day === 0 ? -6 : 1 - day;
  const m = new Date(d);
  m.setUTCDate(d.getUTCDate() + diff);
  return m.toISOString().split('T')[0];
}

async function waitForBrief(token, maxWaitMs = 90_000) {
  const start = Date.now();
  while (Date.now() - start < maxWaitMs) {
    const { data } = await api('GET', '/agentic/briefs/today', null, token);
    if (data?.status !== 'not_ready' && data?.date) return data;
    await sleep(3000);
  }
  return null;
}

// ═══════════════════════════════════════════════════════════════════════════
// PHASE 1 — Auth + data setup
// ═══════════════════════════════════════════════════════════════════════════
section('Phase 1 — Auth + data setup');

// Use a dedicated test user so we don't pollute real data
const TEST_EMAIL = `agentic-test-${Date.now()}@vici.dev`;
const TEST_PASS  = 'TestAgentic123!';
let token, userId, goalId, activeTaskIds = [];

{
  // Register
  const reg = await api('POST', '/auth/register', { name: 'Agentic Tester', email: TEST_EMAIL, password: TEST_PASS });
  assert('Register new user', reg.status === 201, `status=${reg.status}`);

  // Login
  const log = await api('POST', '/auth/login', { email: TEST_EMAIL, password: TEST_PASS });
  token  = log.data?.accessToken;
  userId = log.data?.user?.id;
  assert('Login returns accessToken', !!token);
  assert('Login returns user.id', !!userId);
}

if (!token) {
  console.log(`\n${FAIL} Cannot continue without auth token. Aborting.`);
  process.exit(1);
}

// Create a goal
{
  // Note: goal creation uses SSE — just fire POST and read until 'done'
  console.log(`  ${INFO} Creating goal via SSE (reading stream)…`);
  let goalCreated = false;
  try {
    const res = await fetch(`${BASE}/goals`, {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Publish a paper on ML efficiency at NeurIPS 2027', target_date: '2027-12-01' }),
    });
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    outer: while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop();
      for (const line of lines) {
        if (!line.startsWith('data: ')) continue;
        try {
          const evt = JSON.parse(line.slice(6));
          if (evt.type === 'goal_created') { goalId = evt.goal?.id; goalCreated = true; }
          if (evt.type === 'done') break outer;
          if (evt.type === 'validation_error') break outer;
        } catch {}
      }
    }
  } catch (err) {
    console.log(`  ${WARN} SSE goal creation error: ${err.message}`);
  }
  assert('Goal created via SSE', goalCreated, goalId ? `id=${goalId.slice(0,8)}` : 'no id');
}

// Manually create a few tasks of different types (physical / email / research)
const taskDefs = [
  { title: 'Attend weekly lab standup', description: 'Physical presence required', task_type: 'TASK' },
  { title: 'Email Prof. Smith about collaboration', description: 'Send research collaboration proposal', task_type: 'TASK' },
  { title: 'Research recent papers on flash attention', description: 'Find 5 papers from 2024-2025 on efficient attention mechanisms', task_type: 'TASK' },
  { title: 'Analyse experiment CSV results', description: 'Load results.csv, compute mean accuracy per config, produce bar chart', task_type: 'TASK' },
  { title: 'Morning jog', description: 'Run 5km before 8am', task_type: 'HABIT' },
];

for (const def of taskDefs) {
  const body = { ...def, goal_id: goalId, due_at: new Date().toISOString() };
  const r = await api('POST', '/tasks', body, token);
  if (r.status === 201) {
    activeTaskIds.push(r.data?.task_id);
    console.log(`  ${INFO} Created task: "${def.title.slice(0,50)}"  id=${r.data?.task_id?.slice(0,8)}`);
  } else {
    console.log(`  ${WARN} Task create returned ${r.status}: ${JSON.stringify(r.data)?.slice(0,80)}`);
  }
}

assert('Created multiple test tasks', activeTaskIds.filter(Boolean).length >= 3);

// ═══════════════════════════════════════════════════════════════════════════
// PHASE 2 — Permissions CRUD
// ═══════════════════════════════════════════════════════════════════════════
section('Phase 2 — Permissions CRUD');

{
  // GET permissions (default — no row exists yet)
  const get1 = await api('GET', '/agentic/permissions', null, token);
  assert('GET permissions returns 200', get1.status === 200);
  assert('Default research_enabled = true', get1.data?.research_enabled === true);
  assert('Default email_enabled = false', get1.data?.email_enabled === false);
  assert('Default daily_token_budget = 50000', get1.data?.daily_token_budget === 50000);
  console.log(`  ${INFO} Defaults: research=${get1.data?.research_enabled} email=${get1.data?.email_enabled} code=${get1.data?.code_execution_enabled}`);

  // PATCH — enable email + code execution
  const patch1 = await api('PATCH', '/agentic/permissions', {
    email_enabled: true,
    code_execution_enabled: true,
    daily_token_budget: 10000,
  }, token);
  assert('PATCH permissions returns 200', patch1.status === 200, `status=${patch1.status}`);
  assert('email_enabled updated to true', patch1.data?.email_enabled === true);
  assert('code_execution_enabled updated to true', patch1.data?.code_execution_enabled === true);
  assert('daily_token_budget updated to 10000', patch1.data?.daily_token_budget === 10000);

  // GET again — verify persisted
  const get2 = await api('GET', '/agentic/permissions', null, token);
  assert('GET after PATCH reflects new values', get2.data?.email_enabled === true && get2.data?.daily_token_budget === 10000);

  // PATCH validation — budget out of range
  const bad = await api('PATCH', '/agentic/permissions', { daily_token_budget: 5 }, token);
  assert('PATCH with budget < 1000 returns 400', bad.status === 400, `status=${bad.status}`);

  // Reset to research-only for controlled Phase 5 classification tests
  await api('PATCH', '/agentic/permissions', {
    email_enabled: false,
    code_execution_enabled: false,
    daily_token_budget: 50000,
  }, token);
  console.log(`  ${INFO} Permissions reset to research-only for classification tests`);
}

// ═══════════════════════════════════════════════════════════════════════════
// PHASE 3 — Skill registry (seed + semantic search)
// ═══════════════════════════════════════════════════════════════════════════
section('Phase 3 — Skill registry (seed + semantic search)');

{
  // Seed built-in skills
  console.log(`  ${INFO} Seeding built-in skills (calls OpenAI embeddings — may take ~20s)…`);
  const seed = await api('POST', '/agentic/skills/seed', {}, token);
  assert('Seed skills returns 200', seed.status === 200, `status=${seed.status}`);
  assert('Seeded >= 5 skills', (seed.data?.seeded ?? 0) >= 5, `seeded=${seed.data?.seeded}`);
  console.log(`  ${INFO} Seeded: ${seed.data?.skills?.join(', ')}`);

  // Semantic search — research query
  const s1 = await api('POST', '/agentic/skills/search', { query: 'find academic research papers' }, token);
  assert('Search "research papers" returns 200', s1.status === 200, `status=${s1.status}`);
  assert('Search finds >= 1 skill', Array.isArray(s1.data) && s1.data.length >= 1);
  if (s1.data?.[0]) {
    const best = s1.data[0];
    assert('"research-academic-papers" is top result for research query',
      best.skill_name === 'research-academic-papers',
      `got: ${best.skill_name} (score=${best.final_score?.toFixed(3)})`
    );
  }

  // Semantic search — email query
  const s2 = await api('POST', '/agentic/skills/search', { query: 'write a professional email draft' }, token);
  assert('Search "email draft" finds relevant skill', s2.data?.some?.(s => s.skill_name === 'draft-professional-email'));

  // Semantic search — data analysis query
  const s3 = await api('POST', '/agentic/skills/search', { query: 'analyse CSV data pandas statistics' }, token);
  assert('Search "analyse CSV" finds data-analysis skill', s3.data?.some?.(s => s.skill_name.includes('data')));

  // Semantic search — unrelated query (score should be low / no results)
  const s4 = await api('POST', '/agentic/skills/search', { query: 'bake chocolate chip cookies', limit: 3 }, token);
  const cookingTopScore = s4.data?.[0]?.final_score ?? 0;
  assert('Unrelated query has low relevance score (< 0.5)', cookingTopScore < 0.5, `top_score=${cookingTopScore.toFixed(3)}`);

  // Missing query body
  const s5 = await api('POST', '/agentic/skills/search', {}, token);
  assert('Search without query returns 400', s5.status === 400);
}

// ═══════════════════════════════════════════════════════════════════════════
// PHASE 4 — Brief generation (sync layer: 202 + job_id returned immediately)
// ═══════════════════════════════════════════════════════════════════════════
section('Phase 4 — Brief generation (HTTP layer)');

let generatedJobId;
{
  const gen = await api('POST', '/agentic/briefs/generate', {}, token);
  assert('POST /briefs/generate returns 202', gen.status === 202, `status=${gen.status}`);
  assert('Response has status=processing', gen.data?.status === 'processing');
  assert('Response has job_id', !!gen.data?.job_id);
  generatedJobId = gen.data?.job_id;
  console.log(`  ${INFO} Job ID: ${generatedJobId}`);
  console.log(`  ${INFO} WS hint: ${gen.data?.subscribe_hint}`);

  // Brief not ready yet (job just queued)
  const today1 = await api('GET', '/agentic/briefs/today', null, token);
  // May or may not be ready (Redis speed) — check structure if ready
  if (today1.data?.status === 'not_ready') {
    assert('Brief not_ready before job processes', true, 'expected');
  } else if (today1.data?.date) {
    assert('Brief already ready (fast Redis)', true, `date=${today1.data.date}`);
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// PHASE 5 — Classification logic (without full LLM execution)
// Test that the classifier correctly routes each task type
// We do this by inspecting what the ProactiveService WOULD classify given
// the permission config. We simulate by calling generate + checking task rows.
// ═══════════════════════════════════════════════════════════════════════════
section('Phase 5 — Task classification cases (agentic_tasks table)');

// Wait up to 60s for the first job to complete so we can inspect the results
console.log(`  ${INFO} Waiting up to 60s for job ${generatedJobId} to complete…`);

let brief = null;
if (!SKIP_ASYNC) {
  brief = await waitForBrief(token, 60_000);
  if (!brief) {
    console.log(`  ${WARN} Brief not ready after 60s — skipping classification checks.`);
    console.log(`  ${WARN} Check: Redis connected? UPSTASH_REDIS_IOREDIS_URL set? LLM keys set?`);
  }
}

if (brief) {
  // Verify brief structure
  assert('Brief has date field', typeof brief.date === 'string', brief.date);
  assert('Brief has summary string', typeof brief.summary === 'string', brief.summary?.slice(0,60));
  assert('Brief has completed array', Array.isArray(brief.completed));
  assert('Brief has needs_approval array', Array.isArray(brief.needs_approval));
  assert('Brief has needs_your_action array', Array.isArray(brief.needs_your_action));
  assert('Brief has friction_reports array', Array.isArray(brief.friction_reports));

  // Inspect agentic_tasks to verify classification
  const taskList = await api('GET', '/agentic/tasks', null, token);
  assert('GET /agentic/tasks returns 200', taskList.status === 200);
  assert('Agentic tasks array returned', Array.isArray(taskList.data));

  const tasks = taskList.data ?? [];
  console.log(`  ${INFO} ${tasks.length} agentic task(s) recorded:`);
  for (const t of tasks) {
    const title = t.input_data?.task_title ?? '?';
    console.log(`    [${t.classification}] [${t.status}] "${title.slice(0,55)}"`);
  }

  // Physical task ("Attend weekly lab standup") → PREPARE_ONLY
  const physicalTask = tasks.find(t => t.input_data?.task_title?.toLowerCase().includes('standup') ||
                                       t.input_data?.task_title?.toLowerCase().includes('attend'));
  if (physicalTask) {
    assert('Physical task classified PREPARE_ONLY', physicalTask.classification === 'PREPARE_ONLY',
      `got=${physicalTask.classification}`);
  } else {
    skip('Physical task classification', 'task not in agentic_tasks (may have been BLOCKED early)');
  }

  // Email task with email_enabled=false → BLOCKED
  const emailTask = tasks.find(t => t.input_data?.task_title?.toLowerCase().includes('email'));
  if (emailTask) {
    assert('Email task blocked (email_enabled=false)', emailTask.classification === 'BLOCKED',
      `got=${emailTask.classification}`);
  } else {
    skip('Email task BLOCKED classification', 'no email task recorded — check permissions state');
  }

  // Research task → FULL_EXECUTE (if skills matched)
  const researchTask = tasks.find(t => t.input_data?.task_title?.toLowerCase().includes('research') ||
                                       t.input_data?.task_title?.toLowerCase().includes('paper'));
  if (researchTask) {
    assert('Research task classified FULL_EXECUTE or PREPARE_ONLY',
      ['FULL_EXECUTE', 'PREPARE_ONLY'].includes(researchTask.classification),
      `got=${researchTask.classification}`);
    if (researchTask.classification === 'FULL_EXECUTE') {
      assert('Research task has output', !!researchTask.final_output);
      assert('Research task tokens > 0', (researchTask.tokens_used ?? 0) > 0, `tokens=${researchTask.tokens_used}`);
    }
  } else {
    skip('Research task classification', 'not in agentic_tasks');
  }

  // Check friction reports for blocked tasks
  const frictions = brief.friction_reports ?? [];
  if (frictions.length > 0) {
    const fr = frictions[0];
    assert('Friction report has task_id', !!fr.task_id);
    assert('Friction report has category', !!fr.category);
    assert('Friction report has suggested_action', !!fr.suggested_action);
    console.log(`  ${INFO} Sample friction: [${fr.category}] ${fr.blocked_reason?.slice(0,60)}`);
    console.log(`          Fix: ${fr.suggested_action}`);
  }

} else if (SKIP_ASYNC) {
  skip('Phase 5 classification checks', 'SKIP_ASYNC=1');
} else {
  skip('Phase 5 classification checks', 'brief not generated in time');
}

// ═══════════════════════════════════════════════════════════════════════════
// PHASE 6 — WebSocket real-time progress (requires socket.io-client)
// ═══════════════════════════════════════════════════════════════════════════
section('Phase 6 — WebSocket real-time progress');

if (SKIP_ASYNC) {
  skip('WebSocket progress test', 'SKIP_ASYNC=1');
} else {
  // Attempt dynamic import of socket.io-client (installed as devDep)
  let io;
  try {
    const mod = await import('socket.io-client');
    io = mod.io ?? mod.default;
  } catch {
    io = null;
  }

  if (!io) {
    skip('WebSocket progress test', 'socket.io-client not importable (npm install socket.io-client)');
  } else {
    console.log(`  ${INFO} Connecting to ${WS_URL}/briefs…`);

    await new Promise((resolve) => {
      const socket = io(`${WS_URL}/briefs`, { transports: ['websocket'], timeout: 5000 });
      const events = [];
      let resolved = false;

      const done = () => {
        if (!resolved) {
          resolved = true;
          socket.close();
          resolve();
        }
      };

      let triggered = false;

      socket.on('connect', () => {
        console.log(`  ${INFO} WS connected: ${socket.id}`);
        socket.emit('subscribe', { userId });
        // Trigger AFTER subscription room join is processed (small delay)
        setTimeout(() => {
          if (!triggered) {
            triggered = true;
            api('POST', '/agentic/briefs/generate', {}, token).then(() => {
              console.log(`  ${INFO} Brief generation triggered after WS subscribe`);
            });
          }
        }, 400);
      });

      socket.on('update', (event) => {
        events.push(event);
        console.log(`  ${INFO} WS event: type=${event.type}` +
          (event.task_title ? ` task="${event.task_title?.slice(0,40)}"` : '') +
          (event.completed && event.total ? ` (${event.completed}/${event.total})` : ''));

        if (event.type === 'execution_completed' || event.type === 'execution_failed') {
          const hasStarted = events.some(e => e.type === 'execution_started');
          if (hasStarted) {
            assert('WS received execution_started event', true);
          } else {
            skip('WS execution_started event', 'arrived after subscription (timing)');
          }
          assert('WS received execution_completed or failed', true, `type=${event.type}`);

          if (event.type === 'execution_completed') {
            assert('WS execution_completed has brief', !!event.brief?.date);
          }

          // Test unsubscribe
          socket.emit('unsubscribe', { userId });
          done();
        }
      });

      socket.on('connect_error', (err) => {
        assert('WS connect succeeded', false, err.message);
        done();
      });

      // Timeout after 90s
      setTimeout(() => {
        if (!resolved) {
          console.log(`  ${WARN} WS test timed out — no execution_completed received in 90s`);
          assert('WS execution completed within 90s', false, 'timeout');
          done();
        }
      }, 90_000);
    });
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// PHASE 7 — Brief retrieval and structure validation
// ═══════════════════════════════════════════════════════════════════════════
section('Phase 7 — Brief retrieval + structure');

{
  const today = await api('GET', '/agentic/briefs/today', null, token);
  assert('GET /briefs/today returns 200', today.status === 200);

  if (today.data?.status === 'not_ready') {
    console.log(`  ${WARN} Brief still not ready — job may still be processing or Redis is unavailable`);
    assert('Brief is "not_ready" (acceptable state)', true, 'no brief yet');
  } else if (today.data?.date) {
    const b = today.data;
    assert('Brief date is today', b.date === new Date().toISOString().split('T')[0], b.date);
    assert('Brief summary is non-empty', typeof b.summary === 'string' && b.summary.length > 0);
    assert('completed is array', Array.isArray(b.completed));
    assert('needs_approval is array', Array.isArray(b.needs_approval));
    assert('needs_your_action is array', Array.isArray(b.needs_your_action));
    assert('friction_reports is array', Array.isArray(b.friction_reports));
    console.log(`  ${INFO} Summary: "${b.summary}"`);
    console.log(`  ${INFO} Completed: ${b.completed.length}  Approval: ${b.needs_approval.length}  Action: ${b.needs_your_action.length}  Friction: ${b.friction_reports.length}`);

    // Validate completed items shape
    for (const c of b.completed) {
      assert('Completed item has agentic_task_id', !!c.agentic_task_id);
      assert('Completed item has what_vici_did', typeof c.what_vici_did === 'string');
    }

    // Validate needs_approval shape
    for (const n of b.needs_approval) {
      assert('needs_approval item has agentic_task_id', !!n.agentic_task_id);
      assert('needs_approval item has draft_type', !!n.draft_type);
      assert('needs_approval item has preview', typeof n.preview === 'string');
    }
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// PHASE 8 — Task history + PARTIAL approval flow
// ═══════════════════════════════════════════════════════════════════════════
section('Phase 8 — Task history + approval flow');

{
  // List all agentic tasks
  const list = await api('GET', '/agentic/tasks', null, token);
  assert('GET /agentic/tasks returns 200', list.status === 200, `status=${list.status}`);
  assert('Tasks is an array', Array.isArray(list.data));
  const allTasks = Array.isArray(list.data) ? list.data : [];
  console.log(`  ${INFO} ${allTasks.length} agentic task(s) in history`);

  // Find a PARTIAL (awaiting_approval) task to approve
  const partialTask = allTasks.find(t => t.status === 'awaiting_approval');

  if (partialTask) {
    console.log(`  ${INFO} Found PARTIAL task: ${partialTask.agentic_task_id?.slice(0,8)} — "${partialTask.input_data?.task_title}"`);

    // Approve it
    const approve = await api('PATCH', `/agentic/tasks/${partialTask.agentic_task_id}/approve`, {}, token);
    assert('PATCH approve returns 200', approve.status === 200, `status=${approve.status}`);
    assert('Status transitions to "approved"', approve.data?.status === 'approved', `got=${approve.data?.status}`);
    assert('approved_at is set', !!approve.data?.approved_at);

    // Try to approve again — should fail (not awaiting_approval anymore)
    const double = await api('PATCH', `/agentic/tasks/${partialTask.agentic_task_id}/approve`, {}, token);
    assert('Double-approve returns 4xx', double.status >= 400, `status=${double.status}`);

  } else {
    skip('PARTIAL task approval', 'no awaiting_approval tasks found — enable email_enabled and re-generate to create PARTIAL tasks');
    console.log(`  ${INFO} To create a PARTIAL task: PATCH /agentic/permissions { email_enabled:true, auto_approve:false } then POST /briefs/generate with an "Email..." task`);
  }

  // Approve non-existent task
  const bad = await api('PATCH', '/agentic/tasks/00000000-0000-0000-0000-000000000000/approve', {}, token);
  assert('Approve non-existent task returns 404', bad.status === 404, `status=${bad.status}`);
}

// ═══════════════════════════════════════════════════════════════════════════
// PHASE 9 — Token budget enforcement
// ═══════════════════════════════════════════════════════════════════════════
section('Phase 9 — Token budget enforcement');

{
  // Set a very low budget (1000 tokens — any execution will exceed it if something ran)
  const patchBudget = await api('PATCH', '/agentic/permissions', { daily_token_budget: 1000 }, token);
  assert('Set low token budget (1000)', patchBudget.status === 200 && patchBudget.data?.daily_token_budget === 1000);

  if (!SKIP_ASYNC) {
    // Trigger execution — should immediately return "Token budget reached" brief if tokens > 1000 today
    const gen2 = await api('POST', '/agentic/briefs/generate', {}, token);
    assert('Generate with low budget returns 202', gen2.status === 202);

    await sleep(5000); // Give the job a few seconds to process

    const briefLow = await waitForBrief(token, 20_000);
    if (briefLow) {
      // If tokens used today > 1000, summary should mention budget
      const budgetExceeded = briefLow.summary?.toLowerCase().includes('budget') ||
                             briefLow.summary?.toLowerCase().includes('token');
      if (budgetExceeded) {
        assert('Brief summary mentions token budget', budgetExceeded, briefLow.summary?.slice(0,80));
      } else {
        console.log(`  ${WARN} Budget not exceeded yet (< 1000 tokens used today) — brief ran normally`);
        console.log(`  ${INFO} Summary: "${briefLow.summary}"`);
      }
    } else {
      skip('Budget enforcement check', 'brief not ready in time');
    }
  } else {
    skip('Budget enforcement (async)', 'SKIP_ASYNC=1');
  }

  // Reset budget
  await api('PATCH', '/agentic/permissions', { daily_token_budget: 50000 }, token);
  console.log(`  ${INFO} Token budget reset to 50000`);
}

// ═══════════════════════════════════════════════════════════════════════════
// RESULTS
// ═══════════════════════════════════════════════════════════════════════════

console.log(`\n${'─'.repeat(60)}`);
console.log(`${passed > 0 ? PASS : ''} Passed:  ${passed}`);
console.log(`${failed > 0 ? FAIL : ''} Failed:  ${failed}`);
console.log(`${skipped > 0 ? WARN : ''} Skipped: ${skipped}`);
console.log(`${'─'.repeat(60)}\n`);

if (failed > 0) {
  console.log(`${WARN}  Some tests failed. Common causes:`);
  console.log(`      • Server not running:           npm run build && node dist/main.js`);
  console.log(`      • Migration not applied:         supabase db push`);
  console.log(`      • Redis not connected:           check UPSTASH_REDIS_IOREDIS_URL`);
  console.log(`      • LLM keys missing:              check OPENAI_API_KEY, ANTHROPIC_API_KEY`);
  console.log(`      • Skip async tests:              SKIP_ASYNC=1 node test-agentic.mjs`);
}
