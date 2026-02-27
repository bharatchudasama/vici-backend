/**
 * End-to-end test for the Tasks & Habits system.
 * Run: node test-tasks.mjs
 */
const BASE = 'http://127.0.0.1:3000/api/v1';
const PASS = '\x1b[32m✓\x1b[0m';
const FAIL = '\x1b[31m✗\x1b[0m';
const INFO = '\x1b[36m→\x1b[0m';

let passed = 0, failed = 0;

function assert(label, condition, extra = '') {
  if (condition) {
    console.log(`  ${PASS} ${label}${extra ? ' — ' + extra : ''}`);
    passed++;
  } else {
    console.log(`  ${FAIL} ${label}${extra ? ' — ' + extra : ''}`);
    failed++;
  }
}

async function api(method, path, body, token) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers['Authorization'] = `Bearer ${token}`;
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data;
  try { data = JSON.parse(text); } catch { data = text; }
  return { status: res.status, data };
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function monday(date = new Date()) {
  const d = new Date(date);
  const day = d.getUTCDay();
  const diff = day === 0 ? -6 : 1 - day;
  d.setUTCDate(d.getUTCDate() + diff);
  return d.toISOString().split('T')[0];
}

// ── Main ──────────────────────────────────────────────────────────────────────

async function run() {
  console.log('\n\x1b[1m═══ VICI Tasks & Habits E2E Test ═══\x1b[0m\n');

  // ── 1. Auth ───────────────────────────────────────────────────────────────
  console.log('\x1b[1m[1] Auth — register + login\x1b[0m');

  const email = `tasks_test_${Date.now()}@vici.test`;
  const password = 'TaskTest123!';

  const reg = await api('POST', '/auth/register', { email, password, name: 'Task Tester' });
  assert('register returns 201', reg.status === 201, `status=${reg.status}`);

  const login = await api('POST', '/auth/login', { email, password });
  assert('login returns 200', login.status === 200, `status=${login.status}`);
  const token = login.data?.accessToken;
  assert('accessToken present', !!token);
  if (!token) { console.log('\n\x1b[31mCannot proceed without token.\x1b[0m\n'); process.exit(1); }

  // ── 2. Create a goal (needed for generate-week-tasks) ────────────────────
  console.log('\n\x1b[1m[2] Create Goal + breakdown (SSE — waits for done event)\x1b[0m');

  let goalId = null;
  let milestoneId = null;
  let hasBreakdown = false;

  await new Promise((resolve) => {
    const ctrl = new AbortController();
    const timeout = setTimeout(() => { ctrl.abort(); resolve(); }, 30000);

    fetch(`${BASE}/goals`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        title: 'Run a 5k in under 30 minutes',
        description: 'Build aerobic base with daily runs and track progress',
        target_date: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().split('T')[0],
      }),
      signal: ctrl.signal,
    }).then(async (res) => {
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = '';
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        const lines = buf.split('\n');
        buf = lines.pop();
        for (const line of lines) {
          if (!line.startsWith('data:')) continue;
          try {
            const ev = JSON.parse(line.slice(5).trim());
            if (ev.type === 'goal_created') {
              goalId = ev.goal?.id;
              console.log(`  ${INFO} goal_created: id=${goalId}`);
            }
            if (ev.type === 'done') {
              hasBreakdown = true;
              if (ev.phases?.length > 0 && ev.phases[0].milestones?.length > 0) {
                milestoneId = ev.phases[0].milestones[0].id;
              }
              console.log(`  ${INFO} done event: phases=${ev.phases?.length ?? 0}`);
              clearTimeout(timeout);
              ctrl.abort();
              resolve();
            }
          } catch {}
        }
      }
    }).catch(() => resolve());
  });

  assert('goal created (SSE)', !!goalId, `id=${goalId}`);
  if (!goalId) { console.log('\n\x1b[31mCannot proceed without goalId.\x1b[0m\n'); process.exit(1); }

  // Small wait to ensure milestones are persisted
  await new Promise(r => setTimeout(r, 1000));

  // Confirm milestones exist in DB (fetch goal detail)
  const goalDetail = await api('GET', `/goals/${goalId}`, null, token);
  assert('GET /goals/:id returns 200', goalDetail.status === 200);
  const phases = goalDetail.data?.phases ?? [];
  const totalMilestones = phases.reduce((sum, p) => sum + (p.milestones?.length ?? 0), 0);
  assert('goal has at least 1 milestone', totalMilestones >= 1, `milestones=${totalMilestones}`);
  assert('breakdown done event OR milestones in DB', hasBreakdown || totalMilestones >= 1);

  // If we didn't catch milestoneId from SSE, get it from phases
  if (!milestoneId && phases.length > 0 && phases[0].milestones?.length > 0) {
    milestoneId = phases[0].milestones[0].id;
  }

  // ── 3. Generate week tasks ────────────────────────────────────────────────
  console.log('\n\x1b[1m[3] Generate Week Tasks (LLM: TASK_BREAKDOWN)\x1b[0m');

  const weekStart = monday();
  console.log(`  ${INFO} week_start=${weekStart}`);

  const genRes = await api('POST', `/goals/${goalId}/tasks/generate-week`, { week_start: weekStart }, token);
  if (genRes.status !== 200) console.log(`  generate-week error:`, JSON.stringify(genRes.data));
  assert('generate-week returns 200', genRes.status === 200, `status=${genRes.status}`);

  const generated = genRes.data?.generated ?? [];
  assert('at least 1 task generated', generated.length >= 1, `count=${generated.length}`);

  // Print task summary
  const tasks = generated;
  const habits = tasks.filter(t => t.task_type === 'HABIT');
  const oneTasks = tasks.filter(t => t.task_type === 'TASK');
  console.log(`  ${INFO} tasks=${oneTasks.length}, habits=${habits.length}`);
  tasks.slice(0, 3).forEach(t =>
    console.log(`    - [${t.task_type}] "${t.title}" (priority=${t.priority}, energy=${t.energy_level_required})`)
  );

  const firstTaskId = oneTasks[0]?.task_id ?? tasks[0]?.task_id;
  const firstHabitId = habits[0]?.task_id;

  // Idempotency: call again without force — should return existing tasks without LLM
  const gen2 = await api('POST', `/goals/${goalId}/tasks/generate-week`, { week_start: weekStart }, token);
  assert('idempotent: 2nd call same count', gen2.data?.generated?.length === generated.length,
    `2nd=${gen2.data?.generated?.length} vs 1st=${generated.length}`);

  // ── 4. GET today tasks ────────────────────────────────────────────────────
  console.log('\n\x1b[1m[4] GET /tasks/today\x1b[0m');

  const todayRes = await api('GET', '/tasks/today', null, token);
  assert('GET /tasks/today returns 200', todayRes.status === 200, `status=${todayRes.status}`);
  const todayTasks = todayRes.data ?? [];
  assert('today tasks is array', Array.isArray(todayTasks), `type=${typeof todayTasks}`);
  console.log(`  ${INFO} today tasks count=${todayTasks.length}`);

  // ── 5. GET week tasks ─────────────────────────────────────────────────────
  console.log('\n\x1b[1m[5] GET /tasks/week\x1b[0m');

  const weekRes = await api('GET', `/tasks/week?week_start=${weekStart}`, null, token);
  assert('GET /tasks/week returns 200', weekRes.status === 200, `status=${weekRes.status}`);
  const weekTasks = weekRes.data ?? [];
  assert('week tasks has generated count', Array.isArray(weekTasks) && weekTasks.length >= generated.length,
    `count=${weekTasks.length}`);

  // ── 6. Manually create a TASK with scheduled time ─────────────────────────
  console.log('\n\x1b[1m[6] Create manual TASK with scheduled_at + scheduled_end_at\x1b[0m');

  // Schedule for tomorrow at 10:00–11:30 UTC
  const tomorrow = new Date(Date.now() + 86400000);
  tomorrow.setUTCHours(10, 0, 0, 0);
  const tomorrowEnd = new Date(tomorrow.getTime() + 90 * 60000); // +90 min

  const manualTask = await api('POST', '/tasks', {
    title: 'Morning run — 5k at steady pace',
    description: 'Easy aerobic pace, track distance on watch',
    task_type: 'TASK',
    goal_id: goalId,
    priority: 2,
    energy_level_required: 'high',
    optimal_time_of_day: 'morning',
    expected_duration_minutes: 35,
    scheduled_at: tomorrow.toISOString(),
    scheduled_end_at: tomorrowEnd.toISOString(),
  }, token);

  assert('create manual task returns 201', manualTask.status === 201, `status=${manualTask.status}`);
  assert('scheduled_at persisted', !!manualTask.data?.scheduled_at,
    `value=${manualTask.data?.scheduled_at}`);
  assert('scheduled_end_at persisted', !!manualTask.data?.scheduled_end_at,
    `value=${manualTask.data?.scheduled_end_at}`);
  const manualTaskId = manualTask.data?.task_id;
  console.log(`  ${INFO} task_id=${manualTaskId}, scheduled=${manualTask.data?.scheduled_at}`);

  // ── 7. Manually create a HABIT ────────────────────────────────────────────
  console.log('\n\x1b[1m[7] Create manual HABIT (daily)\x1b[0m');

  const habitRes = await api('POST', '/tasks', {
    title: 'Drink 3L water',
    description: 'Track water intake throughout the day',
    task_type: 'HABIT',
    goal_id: goalId,
    priority: 3,
    recurrence_rule: { frequency: 'daily', interval: 1 },
    content: { habit_target_value: 3, habit_target_unit: 'L' },
  }, token);

  assert('create habit returns 201', habitRes.status === 201, `status=${habitRes.status}`);
  assert('task_type is HABIT', habitRes.data?.task_type === 'HABIT');
  assert('recurrence_rule saved', !!habitRes.data?.recurrence_rule,
    `value=${JSON.stringify(habitRes.data?.recurrence_rule)}`);
  const manualHabitId = habitRes.data?.task_id;

  // ── 8. GET /tasks/habits ──────────────────────────────────────────────────
  console.log('\n\x1b[1m[8] GET /tasks/habits\x1b[0m');

  const habitsRes = await api('GET', '/tasks/habits', null, token);
  assert('GET /tasks/habits returns 200', habitsRes.status === 200);
  const allHabits = habitsRes.data ?? [];
  assert('habits array contains new habit', allHabits.some(h => h.task_id === manualHabitId),
    `count=${allHabits.length}`);

  // ── 9. Complete a TASK ────────────────────────────────────────────────────
  console.log('\n\x1b[1m[9] Complete a TASK\x1b[0m');

  if (firstTaskId) {
    const completeRes = await api('PATCH', `/tasks/${firstTaskId}/complete`, null, token);
    assert('complete task returns 200', completeRes.status === 200, `status=${completeRes.status}`);
    assert('status is DONE', completeRes.data?.status === 'DONE');
    assert('completed_at set', !!completeRes.data?.completed_at);

    // Completing again → 400
    const dupComplete = await api('PATCH', `/tasks/${firstTaskId}/complete`, null, token);
    assert('re-complete → 400', dupComplete.status === 400, `status=${dupComplete.status}`);
  } else {
    console.log(`  ${INFO} no one-off task to complete (all generated were HABIT type), skipping`);
  }

  // ── 10. Cannot use complete on HABIT ─────────────────────────────────────
  console.log('\n\x1b[1m[10] Complete endpoint rejects HABIT type\x1b[0m');

  const habitCompleteTarget = firstHabitId ?? manualHabitId;
  if (habitCompleteTarget) {
    const badComplete = await api('PATCH', `/tasks/${habitCompleteTarget}/complete`, null, token);
    assert('complete on HABIT → 400', badComplete.status === 400, `status=${badComplete.status}`);
    assert('error message mentions log', typeof badComplete.data?.message === 'string' &&
      badComplete.data.message.toLowerCase().includes('log'), `msg="${badComplete.data?.message}"`);
  }

  // ── 11. Log a HABIT (quantitative) ───────────────────────────────────────
  console.log('\n\x1b[1m[11] Log HABIT completion (quantitative)\x1b[0m');

  const logTarget = firstHabitId ?? manualHabitId;
  if (logTarget) {
    const logRes = await api('POST', `/habits/${logTarget}/log`, {
      value: 2.7,
      unit: 'L',
      notes: 'Had tea and water throughout the day',
    }, token);
    assert('log habit returns 201', logRes.status === 201, `status=${logRes.status}`);
    assert('value saved', logRes.data?.value == 2.7, `value=${logRes.data?.value}`);
    assert('unit saved', logRes.data?.unit === 'L');
    assert('source is manual', logRes.data?.source === 'manual');
    assert('auto_verified false', logRes.data?.auto_verified === false);

    // Log same day again → upsert (same log_id)
    const log2 = await api('POST', `/habits/${logTarget}/log`, {
      value: 3.1,
      unit: 'L',
    }, token);
    assert('idempotent upsert (same day) → 201', log2.status === 201, `status=${log2.status}`);
    assert('value updated on upsert', log2.data?.value == 3.1, `value=${log2.data?.value}`);
    assert('same log_id (upsert not insert)', log2.data?.log_id === logRes.data?.log_id,
      `same=${log2.data?.log_id === logRes.data?.log_id}`);
  }

  // ── 12. Log HABIT for different date ─────────────────────────────────────
  console.log('\n\x1b[1m[12] Log HABIT for a specific past date\x1b[0m');

  const logTarget2 = firstHabitId ?? manualHabitId;
  if (logTarget2) {
    const yesterday = new Date(Date.now() - 86400000).toISOString().split('T')[0];
    const logPast = await api('POST', `/habits/${logTarget2}/log`, {
      value: 2.5,
      unit: 'L',
      logged_date: yesterday,
    }, token);
    assert('log for past date → 201', logPast.status === 201, `status=${logPast.status}`);
    assert('logged_date correct', logPast.data?.logged_date === yesterday, `date=${logPast.data?.logged_date}`);
  }

  // ── 13. GET habit logs ────────────────────────────────────────────────────
  console.log('\n\x1b[1m[13] GET /habits/:id/logs\x1b[0m');

  const logTarget3 = firstHabitId ?? manualHabitId;
  if (logTarget3) {
    const logsRes = await api('GET', `/habits/${logTarget3}/logs`, null, token);
    assert('GET /habits/:id/logs → 200', logsRes.status === 200, `status=${logsRes.status}`);
    const logs = logsRes.data ?? [];
    assert('at least 2 logs (today + yesterday)', logs.length >= 2, `count=${logs.length}`);
    console.log(`  ${INFO} logs: ${logs.map(l => `${l.logged_date}=${l.value}${l.unit ?? ''}`).join(', ')}`);
  }

  // ── 14. Reschedule task (proper datetime) ──────────────────────────────────
  console.log('\n\x1b[1m[14] Reschedule task (set scheduled_at + scheduled_end_at)\x1b[0m');

  if (manualTaskId) {
    const nextDay = new Date(Date.now() + 2 * 86400000);
    nextDay.setUTCHours(15, 0, 0, 0);
    const nextDayEnd = new Date(nextDay.getTime() + 45 * 60000);

    const reschedRes = await api('POST', `/tasks/${manualTaskId}/reschedule`, {
      scheduled_at: nextDay.toISOString(),
      scheduled_end_at: nextDayEnd.toISOString(),
    }, token);
    assert('reschedule → 200', reschedRes.status === 200, `status=${reschedRes.status}`);
    // Supabase returns +00:00 suffix instead of Z; compare date values
    const returnedAt = new Date(reschedRes.data?.scheduled_at ?? '').getTime();
    const expectedAt = nextDay.getTime();
    assert('scheduled_at updated', Math.abs(returnedAt - expectedAt) < 1000,
      `value=${reschedRes.data?.scheduled_at}`);
    console.log(`  ${INFO} rescheduled to ${reschedRes.data?.scheduled_at} → ${reschedRes.data?.scheduled_end_at}`);
  }

  // ── 15. PATCH /tasks/:id (update title + priority) ───────────────────────
  console.log('\n\x1b[1m[15] PATCH /tasks/:id — update task fields\x1b[0m');

  if (manualTaskId) {
    const patchRes = await api('PATCH', `/tasks/${manualTaskId}`, {
      priority: 1,
      description: 'Updated: sub-30min goal, not just completion',
    }, token);
    assert('PATCH → 200', patchRes.status === 200, `status=${patchRes.status}`);
    assert('priority updated', patchRes.data?.priority === 1);
  }

  // ── 16. Auto-verify flag ──────────────────────────────────────────────────
  console.log('\n\x1b[1m[16] Enable auto_verify_enabled (integration flag)\x1b[0m');

  if (manualTaskId) {
    const avRes = await api('PATCH', `/tasks/${manualTaskId}`, {
      auto_verify_enabled: true,
      integration_source: 'apple_health',
      integration_config: { metric: 'distance', unit: 'km', minimum: 5 },
    }, token);
    assert('auto_verify update → 200', avRes.status === 200, `status=${avRes.status}`);
    assert('auto_verify_enabled true', avRes.data?.auto_verify_enabled === true);
    assert('integration_source saved', avRes.data?.integration_source === 'apple_health');
  }

  // ── 17. Delete task ───────────────────────────────────────────────────────
  console.log('\n\x1b[1m[17] DELETE /tasks/:id\x1b[0m');

  // Create a throwaway task to delete
  const tmpTask = await api('POST', '/tasks', { title: 'Temp task to delete' }, token);
  assert('create tmp task → 201', tmpTask.status === 201);
  const tmpId = tmpTask.data?.task_id;

  if (tmpId) {
    const delRes = await api('DELETE', `/tasks/${tmpId}`, null, token);
    assert('DELETE → 204', delRes.status === 204, `status=${delRes.status}`);

    // Verify gone
    const afterDel = await api('PATCH', `/tasks/${tmpId}/complete`, null, token);
    assert('after delete → 404', afterDel.status === 404, `status=${afterDel.status}`);
  }

  // ── 18. Force regenerate ──────────────────────────────────────────────────
  console.log('\n\x1b[1m[18] generate-week with ?force=true (regenerate)\x1b[0m');

  const forceRes = await api('POST', `/goals/${goalId}/tasks/generate-week?force=true`,
    { week_start: weekStart }, token);
  assert('force regenerate → 200', forceRes.status === 200, `status=${forceRes.status}`);
  assert('new tasks generated', (forceRes.data?.generated?.length ?? 0) >= 1,
    `count=${forceRes.data?.generated?.length}`);
  console.log(`  ${INFO} regenerated ${forceRes.data?.generated?.length} tasks`);

  // ── Summary ───────────────────────────────────────────────────────────────
  console.log(`\n\x1b[1m═══ Results: ${passed} passed, ${failed} failed ═══\x1b[0m\n`);
  if (failed > 0) process.exit(1);
}

run().catch(err => {
  console.error('\x1b[31mTest runner error:\x1b[0m', err);
  process.exit(1);
});
