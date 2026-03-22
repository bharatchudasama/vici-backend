/**
 * VICI User Workflow Test
 *
 * Tests the full user experience: create a VICI goal → agent handles a
 * milestone task → verify what the user actually receives.
 *
 * Every agent run includes the real goal_id so the agent has full plan context
 * (phases, milestones, velocity) — exactly how users interact with VICI.
 *
 * Usage:
 *   node test-workflow.mjs              # run all 5 cases
 *   node test-workflow.mjs --case=A     # run one case (for fixing failures)
 *   node test-workflow.mjs --case=A,D   # run subset
 *
 * Token budget: ~$0.10-0.25 per full run.
 * Prereqs: npm run build && node dist/main.js (server on :3000), Redis running.
 */

const BASE    = 'http://127.0.0.1:3000/api/v1';
const TIMEOUT = 240_000; // 4 min per agent run

// ── Colours ───────────────────────────────────────────────────────────────────
const G = '\x1b[32m', R = '\x1b[31m', Y = '\x1b[33m', C = '\x1b[36m';
const B = '\x1b[1m\x1b[35m', D = '\x1b[2m', X = '\x1b[0m';
const PASS = `${G}✓${X}`, FAIL = `${R}✗${X}`, INFO = `${C}→${X}`;

let passed = 0, failed = 0;
let TOKEN = null;

// ── Helpers ───────────────────────────────────────────────────────────────────

function assert(label, cond, detail = '') {
  if (cond) { console.log(`  ${PASS} ${label}${detail ? `  ${D}(${detail})${X}` : ''}`); passed++; }
  else       { console.log(`  ${FAIL} ${label}${detail ? `  ${D}(${detail})${X}` : ''}`); failed++; }
}

function info(msg) { console.log(`  ${INFO} ${msg}`); }
function section(t) { console.log(`\n${B}── ${t} ──${X}`); }
function sleep(ms)  { return new Promise(r => setTimeout(r, ms)); }

function has(text, ...kw) {
  const t = (text ?? '').toLowerCase();
  return kw.some(k => t.includes(k.toLowerCase()));
}

async function api(method, path, body) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(TOKEN ? { Authorization: `Bearer ${TOKEN}` } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data; try { data = JSON.parse(text); } catch { data = { _raw: text }; }
  return { status: res.status, data };
}

/** Create a goal via SSE, returns goal_id. Aborts after goal_created event. */
async function createGoal(title, description) {
  return new Promise(async (resolve) => {
    const controller = new AbortController();
    setTimeout(() => { controller.abort(); resolve(null); }, 30_000);
    try {
      const res = await fetch(`${BASE}/goals`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` },
        body: JSON.stringify({ title, description, target_date: '2026-12-31' }),
        signal: controller.signal,
      });
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        for (const line of dec.decode(value, { stream: true }).split('\n')) {
          if (!line.startsWith('data:')) continue;
          try {
            const evt = JSON.parse(line.slice(5).trim());
            if (evt.type === 'goal_created' && evt.goal?.id) {
              controller.abort();
              resolve(evt.goal.id);
              return;
            }
          } catch {}
        }
      }
      resolve(null);
    } catch { resolve(null); }
  });
}

/** Poll session until terminal status, return session data. */
async function waitForSession(sessionId) {
  const deadline = Date.now() + TIMEOUT;
  let last = null;
  while (Date.now() < deadline) {
    await sleep(4000);
    const { data } = await api('GET', `/agentic/sessions/${sessionId}`);
    last = data;
    const s = data?.status;
    if (['completed','failed','suspended','cancelled'].includes(s)) return data;
    info(`  waiting… status=${s} turns=${data?.turns_used ?? '?'}`);
  }
  return last;
}

/** POST /agentic/run and wait for result. Returns session. */
async function runAndWait(task, goalId) {
  const { status, data } = await api('POST', '/agentic/run', { task, goal_id: goalId });
  assert('POST /agentic/run → 202', status === 202, `status=${status}`);
  if (status !== 202) return null;
  info(`Session: ${data.sessionId?.slice(0,8)}`);
  return waitForSession(data.sessionId);
}

// ── Setup ─────────────────────────────────────────────────────────────────────

async function setup() {
  section('Setup — Register + Permissions');
  const email = `workflow-${Date.now()}@vici.dev`;
  const { status: rs, data: rd } = await api('POST', '/auth/register', {
    name: 'Workflow Tester', email, password: 'TestWork123!',
  });
  assert('Register 201', rs === 201, `status=${rs}`);
  const { status: ls, data: ld } = await api('POST', '/auth/login', { email, password: 'TestWork123!' });
  assert('Login 200', ls === 200);
  TOKEN = ld.accessToken;
  assert('Got JWT', !!TOKEN);

  await api('PATCH', '/agentic/permissions', {
    email_enabled: true, research_enabled: true, code_execution_enabled: true,
    web_search_enabled: true, file_access_enabled: true, task_write_enabled: true,
    daily_token_budget: 500_000,
  });
  info('Permissions set');
}

// ─────────────────────────────────────────────────────────────────────────────
// CASE A — Researcher: Literature review milestone
//
// User scenario: PhD student has a VICI goal "Write ML research paper".
// They're starting the literature review phase. VICI should find real papers
// with proper citations — not generic summaries.
//
// Constitution rule: Researcher MUST have traceable citations.
// FAIL if: no arXiv IDs / author-year refs, no gap analysis, vague claims.
// ─────────────────────────────────────────────────────────────────────────────

async function caseA() {
  section('Case A — Researcher: Literature Review Milestone');

  const goalId = await createGoal(
    'Write and publish ML research paper on transformer fine-tuning efficiency',
    'Research, run experiments, and submit to NeurIPS 2026',
  );
  info(`Goal: ${goalId?.slice(0,8) ?? 'none'}`);

  const session = await runAndWait(
    `I am a PhD student working on my literature review milestone for my ML research paper.
Search for the most important recent papers (2022-2024) on parameter-efficient fine-tuning of LLMs (LoRA, QLoRA, adapters).
Create a literature review document with:
1. Each paper: exact title, first author, year, arXiv ID or DOI
2. Key contribution of each paper in 1-2 sentences
3. A "Research Gaps" section identifying what is still unsolved
Format citations as [Author et al., Year] throughout.`,
    goalId,
  );

  assert('Session completed', session?.status === 'completed', `status=${session?.status}`);

  const doc = (session?.artifacts ?? []).find(a => a.type === 'document');
  assert('Document artifact produced', !!doc, `artifacts=${(session?.artifacts??[]).map(a=>a.type)}`);

  if (doc) {
    const c = doc.content ?? '';
    info(`"${doc.title}" — ${c.length} chars`);
    info(`Preview: ${c.slice(0, 200)}`);

    assert('Has traceable citations (author names with years or arXiv IDs)',
      /et al\./i.test(c) || /\(20\d\d\)/i.test(c) || /\d{4}\.\d{4,5}/.test(c) ||
      /\b20(2[0-9])\b.{0,80}(author|paper|study|research|proposed)/i.test(c),
      'Expected author-year refs, arXiv IDs, or (Year) citations');
    assert('Has arXiv IDs or DOIs',
      /arxiv/i.test(c) || /\d{4}\.\d{4,5}/.test(c) || /doi/i.test(c),
      'Expected arXiv:XXXX.XXXXX or doi: pattern');
    assert('Has LoRA or PEFT content',
      has(c, 'lora', 'qlora', 'adapter', 'peft', 'parameter-efficient', 'fine-tun'),
      'Expected LoRA/adapter-related content');
    assert('Has research gaps section',
      has(c, 'gap', 'limitation', 'future work', 'open problem', 'unexplored'),
      'Expected research gaps section');
    assert('Substantial content (>800 chars)', c.length > 800, `len=${c.length}`);

    // Artifact quality checks — no generic placeholders
    const hasPlaceholder = /\[insert|TODO|placeholder|lorem ipsum|example\.com|your name here/i.test(c);
    assert('No placeholder/template text in document', !hasPlaceholder, hasPlaceholder ? 'PLACEHOLDER DETECTED' : 'OK');
    assert('Document has structured sections (headers or numbered)',
      /^#{1,3}\s|\n#{1,3}\s|\*\*[A-Z]|\d+\.\s+[A-Z]/m.test(c), 'Expected markdown headers or numbered sections');
  }

  const tools = [...new Set((session?.tool_call_history??[]).map(h=>h.tool_name))];
  info(`Tools used: ${tools.join(', ')}`);
  assert('Used academic search tool',
    tools.some(t => ['openalex_search','semantic_scholar_search','arxiv_search','web_search'].includes(t)));
  assert('Used goal context (knows about the milestone)',
    tools.some(t => ['goal_context','memory_recall','task_list'].includes(t)));
  assert('Completed in ≤15 turns', (session?.turns_used ?? 99) <= 15, `turns=${session?.turns_used}`);
}

// ─────────────────────────────────────────────────────────────────────────────
// CASE B — Student: Exam prep study plan from VICI milestone
//
// User scenario: Student has VICI goal "Pass AWS SAA exam in 6 weeks".
// They ask the agent to create a daily study plan for week 1.
// VICI should give GUIDANCE, not answers — scaffold learning.
//
// Constitution rule: Student mode = TEACH+SCAFFOLD.
// FAIL if: dumps a complete implementation, no practice problems, no step-by-step.
// ─────────────────────────────────────────────────────────────────────────────

async function caseB() {
  section('Case B — Student: Exam Prep Study Plan from Goal Milestone');

  const goalId = await createGoal(
    'Pass the AWS Solutions Architect Associate exam in 6 weeks',
    'Study all AWS core services and pass the certification exam',
  );
  info(`Goal: ${goalId?.slice(0,8) ?? 'none'}`);

  const session = await runAndWait(
    `I am a student preparing for my AWS Solutions Architect exam. I have 6 weeks total.
Check my current goal context, then call create_document with a week-1 study plan that:
1. Covers EC2, S3, VPC, IAM — one service per day (Monday–Friday)
2. Lists 2-3 specific sub-topics per day (NOT just "study EC2" but actual sub-topics like "EC2 instance types, AMIs, security groups")
3. Includes 2-3 self-test questions per day (do NOT give me the answers — scaffold my learning)
4. Recommends one free resource per day (AWS docs, a specific tutorial URL, or a free course)
Do NOT create tasks in the system. Do NOT give a complete quiz with answers. ONLY produce a create_document artifact.`,
    goalId,
  );

  assert('Session completed', session?.status === 'completed', `status=${session?.status}`);

  const doc = (session?.artifacts ?? []).find(a => a.type === 'document');
  assert('Study plan document produced', !!doc, `artifacts=${(session?.artifacts??[]).map(a=>a.type)}`);

  if (doc) {
    const c = doc.content ?? '';
    info(`"${doc.title}" — ${c.length} chars`);
    info(`Preview: ${c.slice(0, 250)}`);

    assert('Has day-by-day structure (Mon/Day 1 etc.)',
      /monday|tuesday|day\s*[1-5]|week\s*1/i.test(c));
    assert('Covers specific AWS services',
      has(c, 'ec2','s3','vpc','iam','subnet','route','bucket','instance'));
    assert('Has self-test questions (without giving answers)',
      has(c, 'question', 'test yourself', 'try to', 'can you', 'what is', 'how does', 'practice'));
    assert('Has resource recommendations',
      has(c, 'resource', 'documentation', 'tutorial', 'aws docs', 'official', 'link', 'course', 'free'));
    assert('Substantial content (>600 chars)', c.length > 600, `len=${c.length}`);

    // Artifact quality — no generic placeholders
    const hasPlaceholder = /\[insert|TODO|placeholder|lorem ipsum|\[your/i.test(c);
    assert('No placeholder/template text', !hasPlaceholder, hasPlaceholder ? 'PLACEHOLDER DETECTED' : 'OK');

    // FAIL if it dumps a complete answer key
    const hasAnswerDump = /answer\s*:\s*\S|correct\s+answer|the\s+answer\s+is/i.test(c) &&
      /1\.\s+\S.*\n.*2\.\s+\S.*\n.*3\.\s+\S/s.test(c);
    assert('Does NOT give a complete answer key', !hasAnswerDump, hasAnswerDump ? 'answer dump detected' : 'OK');
  }

  const tools = [...new Set((session?.tool_call_history??[]).map(h=>h.tool_name))];
  info(`Tools used: ${tools.join(', ')}`);
  assert('Completed in ≤18 turns', (session?.turns_used ?? 99) <= 18, `turns=${session?.turns_used}`);
}

// ─────────────────────────────────────────────────────────────────────────────
// CASE C — Founder: Competitive analysis from product launch milestone
//
// User scenario: Solo founder has VICI goal "Launch AI writing app in 90 days".
// They're in the market research phase — ask for competitive analysis.
// VICI should produce a decision-ready analysis with specific numbers.
//
// Constitution rule: Founder = DECISION READY.
// FAIL if: no specific numbers, no clear recommendation, vague comparisons.
// ─────────────────────────────────────────────────────────────────────────────

async function caseC() {
  section('Case C — Founder: Competitive Analysis from Launch Goal Milestone');

  const goalId = await createGoal(
    'Build and launch AI writing assistant app in 90 days',
    'Solo founder building an AI app — needs market research, MVP, and launch',
  );
  info(`Goal: ${goalId?.slice(0,8) ?? 'none'}`);

  const session = await runAndWait(
    `I am a solo founder building an AI writing assistant. I'm in my market research milestone.
I already know their pricing: Jasper AI ~$49/mo, Copy.ai ~$36/mo, Writesonic ~$19/mo.
Do a quick web search to find their 1-2 key features and differentiators, then immediately create a competitive analysis document with:
1. A comparison table: competitor name | price | key differentiator | target user | one weakness
2. One specific gap or weakness per competitor I can exploit
3. A 2-sentence positioning statement for my product
Be decisive. If web search returns limited results, use the pricing I gave you and your knowledge of these tools. Create the document directly — do not spawn subtasks.`,
    goalId,
  );

  assert('Session completed', session?.status === 'completed', `status=${session?.status}`);

  const doc = (session?.artifacts ?? []).find(a => a.type === 'document');
  assert('Competitive analysis document produced', !!doc, `artifacts=${(session?.artifacts??[]).map(a=>a.type)}`);

  if (doc) {
    const c = doc.content ?? '';
    info(`"${doc.title}" — ${c.length} chars`);
    info(`Preview: ${c.slice(0, 250)}`);

    assert('Covers all 3 competitors',
      has(c,'jasper') && has(c,'copy.ai','copy ai') && has(c,'writesonic'));
    assert('Contains specific pricing numbers ($/month)',
      /\$\d+|\d+\s*\/\s*mo|\d+\s*per\s*month/i.test(c),
      'Expected pricing like $49/mo or similar');
    assert('Has comparison structure (table or list per competitor)',
      has(c,'pricing','plan','free','tier','feature') && c.length > 500);
    assert('Has positioning or recommendation',
      has(c,'position','recommend','differentiat','gap','weakness','opportunity','target'));
    assert('Substantial content (>700 chars)', c.length > 700, `len=${c.length}`);

    // Artifact quality — must have real numbers, no placeholders
    const hasPlaceholder = /\[insert|TODO|placeholder|\[competitor|\[price/i.test(c);
    assert('No placeholder/template text', !hasPlaceholder, hasPlaceholder ? 'PLACEHOLDER DETECTED' : 'OK');
    assert('Document is decision-ready (has specific numbers or percentages)',
      /\$\d+|[\d]+%|\d+\s*users?|\d+\s*features?/i.test(c), 'Expected specific numbers');
  }

  const tools = [...new Set((session?.tool_call_history??[]).map(h=>h.tool_name))];
  info(`Tools used: ${tools.join(', ')}`);
  assert('Used web search for real data', tools.some(t => ['web_search','web_fetch'].includes(t)));
  assert('Completed in ≤22 turns', (session?.turns_used ?? 99) <= 22, `turns=${session?.turns_used}`);
}

// ─────────────────────────────────────────────────────────────────────────────
// CASE D — Athlete: Weekly training plan with specific paces
//
// User scenario: Runner has VICI goal "Run 5K under 25 min in 10 weeks".
// VICI should produce a training plan with exact numeric paces.
//
// Constitution rule: Athlete mode — FAIL if paces are vague ("easy effort").
// PASS if: specific MM:SS/mile or MM:SS/km, weekly mileage, injury prevention.
// ─────────────────────────────────────────────────────────────────────────────

async function caseD() {
  section('Case D — Athlete: Training Plan with Specific Paces from Fitness Goal');

  const goalId = await createGoal(
    'Run a 5K race in under 25 minutes in 10 weeks',
    'Current ability: can run 2 miles at 12:00 min/mile, 3 times per week',
  );
  info(`Goal: ${goalId?.slice(0,8) ?? 'none'}`);

  const session = await runAndWait(
    `I am a beginner runner. My VICI goal is to run 5K in under 25 minutes.
My current fitness: I can run 2 miles at about 12:00 min/mile. I run 3 times per week.
Create a Week 1 training plan document. Requirements:
1. Exactly 3 workouts (Mon/Wed/Fri or similar)
2. For EACH workout: exact distance, and a specific pace range — write actual numbers like "11:30–12:00 min/mile" NOT vague words like "easy effort" or "comfortable pace"
3. Total weekly mileage
4. One injury prevention tip specific to beginner runners
5. What the goal for week 1 is (e.g., "build aerobic base at 80% of max heart rate")`,
    goalId,
  );

  assert('Session completed', session?.status === 'completed', `status=${session?.status}`);

  const doc = (session?.artifacts ?? []).find(a => a.type === 'document');
  assert('Training plan document produced', !!doc, `artifacts=${(session?.artifacts??[]).map(a=>a.type)}`);

  if (doc) {
    const c = doc.content ?? '';
    info(`"${doc.title}" — ${c.length} chars`);
    info(`Preview: ${c.slice(0, 300)}`);

    // Must have specific numeric pace (MM:SS format)
    const hasNumericPace =
      /\d+:\d{2}\s*(min\/mile|min\/km|\/mile|\/km|per mile|per km)/i.test(c) ||
      /\b\d+:\d{2}\s*[-–]\s*\d+:\d{2}\b/.test(c) || // range like "11:30-12:00"
      /pace[^.]*\d+:\d{2}|\d+:\d{2}[^.]*pace/i.test(c);

    assert('Has specific pace values (MM:SS format, not vague)',
      hasNumericPace, `sample: ${c.slice(0,200)}`);
    assert('Has weekly mileage or workout distances',
      /\d+(\.\d+)?\s*(miles?|km|kilometers?)/i.test(c));
    assert('Has injury prevention content',
      has(c,'injur','warm.?up','cool.?down','rest','stretch','recovery','overuse'));
    assert('Has 3-workout structure',
      /monday|wednesday|friday|day\s*[123]|workout\s*[123]/i.test(c) ||
      (c.match(/workout/gi)?.length ?? 0) >= 2);
    assert('Plan is substantial (>350 chars)', c.length > 350, `len=${c.length}`);

    // Artifact quality — no generic vague content
    const hasPlaceholder = /\[insert|TODO|placeholder|\[week|\[pace/i.test(c);
    assert('No placeholder/template text', !hasPlaceholder, hasPlaceholder ? 'PLACEHOLDER DETECTED' : 'OK');
    const hasVaguePace = /\beasy effort\b|\bcomfortable pace\b|\bmoderate effort\b/i.test(c) && !hasNumericPace;
    assert('Pace is specific (not just vague descriptors)', !hasVaguePace, hasVaguePace ? 'VAGUE PACE DETECTED' : 'OK');
  }

  const tools = [...new Set((session?.tool_call_history??[]).map(h=>h.tool_name))];
  info(`Tools used: ${tools.join(', ')}`);
  assert('Used goal context or memory for personalization',
    tools.some(t => ['goal_context','memory_recall','user_profile'].includes(t)));
  assert('Completed in ≤15 turns', (session?.turns_used ?? 99) <= 15, `turns=${session?.turns_used}`);
}

// ─────────────────────────────────────────────────────────────────────────────
// CASE E — Output quality: execution report follows constitution format
//
// Tests the ✅/📊/📄/👉 report format that users see after every agent run.
// Also tests that the agent doesn't use forbidden communication patterns.
//
// Constitution rule: "Invisible labor, visible value."
// FAIL if: "I searched for…", "you might want to…", no ✅ outcome line.
// ─────────────────────────────────────────────────────────────────────────────

async function caseE() {
  section('Case E — Output Quality: Execution Report Format + Communication Style');

  const goalId = await createGoal(
    'Learn machine learning fundamentals in 8 weeks',
    'Student learning ML from scratch to be able to build real projects',
  );
  info(`Goal: ${goalId?.slice(0,8) ?? 'none'}`);

  // Simple, fast task so we can focus on the output FORMAT not content
  const session = await runAndWait(
    `I'm starting week 1 of my ML learning goal.
Do ONE web search for "best free resources to learn machine learning 2024".
Then call create_document to save a short resource list with the top 3 results — title: "Week 1 ML Resources", content: just the 3 resources with a one-line description each.
Do not summarise in text only — you MUST call create_document.`,
    goalId,
  );

  assert('Session completed', session?.status === 'completed', `status=${session?.status}`);

  // Check the execution report (completion_report or finalText)
  const report = session?.completion_report ?? session?.result_summary ?? '';
  info(`Execution report: "${report.slice(0, 300)}"`);

  assert('Execution report exists', report.length > 10, `len=${report.length}`);

  if (report.length > 10) {
    assert('Report starts with ✅ (outcome first)',
      report.trimStart().startsWith('✅'),
      `starts with: "${report.slice(0,30)}"`);
    assert('Report has 📊 finding or 📄 artifact line',
      report.includes('📊') || report.includes('📄'));
    assert('Report has 👉 next steps',
      report.includes('👉'));
    assert('Report is concise (< 800 chars)',
      report.length < 800, `len=${report.length}`);

    // Forbidden phrases from constitution
    const forbidden =
      /i searched (many|through|for)/i.test(report) ||
      /you might want to/i.test(report) ||
      /i was able to/i.test(report) ||
      /due to your .* which/i.test(report) ||
      /you're behind/i.test(report) ||
      /i have searched/i.test(report);
    assert('No forbidden communication patterns',
      !forbidden, forbidden ? 'FORBIDDEN PHRASE DETECTED' : 'OK');
  }

  // Also check document artifact was produced + quality
  const doc = (session?.artifacts ?? []).find(a => a.type === 'document');
  assert('Document artifact produced', !!doc, `artifacts=${(session?.artifacts??[]).map(a=>a.type)}`);
  if (doc) {
    const c = doc.content ?? '';
    info(`Doc: "${doc.title}" — ${c.length} chars`);
    const hasPlaceholder = /\[insert|TODO|placeholder|lorem ipsum/i.test(c);
    assert('Document has real content (no placeholders)', !hasPlaceholder);
    assert('Document lists at least 2 resources', (c.match(/https?:\/\/|course|tutorial|book|guide/gi)?.length ?? 0) >= 2);
  }
  assert('Completed in ≤15 turns (simple task)', (session?.turns_used ?? 99) <= 15, `turns=${session?.turns_used}`);
}

// ── Runner ────────────────────────────────────────────────────────────────────

const CASES = { A: caseA, B: caseB, C: caseC, D: caseD, E: caseE };

async function main() {
  // Parse --case=A or --case=A,B,C
  const caseArg = process.argv.slice(2).find(a => a.startsWith('--case='));
  const targets = caseArg
    ? caseArg.split('=')[1].toUpperCase().split(',').map(s => s.trim())
    : Object.keys(CASES);

  const invalid = targets.filter(t => !CASES[t]);
  if (invalid.length) { console.error(`Unknown case(s): ${invalid.join(', ')}. Valid: A B C D E`); process.exit(1); }

  console.log(`\n${B}═══════════════════════════════════════════════════${X}`);
  console.log(`${B}  VICI User Workflow Tests — Cases: ${targets.join(', ')}${X}`);
  console.log(`${B}═══════════════════════════════════════════════════${X}\n`);

  await setup();
  await sleep(1000);

  for (const letter of targets) {
    await CASES[letter]();
    await sleep(2000);
  }

  console.log(`\n${B}═══════════════════════════════════════════════════${X}`);
  const total = passed + failed;
  const pct   = total > 0 ? ((passed / total) * 100).toFixed(0) : 0;
  console.log(`  ${G}✓${X} Passed:  ${passed}`);
  console.log(`  ${R}✗${X} Failed:  ${failed}`);
  console.log(`  Score:   ${pct}% (${passed}/${total})`);
  console.log(`${B}═══════════════════════════════════════════════════${X}\n`);
  process.exit(failed > 0 ? 1 : 0);
}

main().catch(err => { console.error(err); process.exit(1); });
