import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { getSessions, runAgent, approveSession, rejectSession, cancelSession, cancelAllSessions, getSessionFiles, triggerIntegrationEvent, triggerDailyBrief, replyToSession, getDocuments } from '../api/agentic';
import type { AgentDocument } from '../api/agentic';
import { getGoals, generateWeekTasks } from '../api/goals';
import { getRecommendations, getRecommendationCount, acceptRecommendation, rejectRecommendation } from '../api/tasks';
import type { Task } from '../types/task';
import type { AgentSession, AgentArtifact, AgentFile, AgentSessionStatus } from '../types/agentic';

// ── Goal Task Generator (Behavior Testing) ────────────────────────────────────

const BEHAVIOR_PRESETS = [
  {
    label: 'UPSC Prelims Paper Analysis',
    emoji: '📊',
    prompt: `EXAM PREP analytical task for UPSC Civil Services.
YOUR SINGLE TASK: Analyze UPSC Prelims question patterns (2020-2024)
EXECUTION MODE: Analysis and synthesis. DO the work, deliver findings.

STEP 1 — RECALL: Call memory_recall("UPSC Civil Services 2027") to retrieve prior context.
STEP 2 — RESEARCH: Use web_search to find UPSC Prelims question papers 2020-2024.
  Search: "UPSC Prelims GS paper 1 topic distribution 2020 2021 2022 2023 2024"
  Search: "UPSC Prelims question paper analysis subject wise frequency"
  Fetch top 1-2 results with web_fetch.
STEP 3 — CREATE DOCUMENT: Call create_document with:
  - Topic frequency table (rows = subjects: History, Geography, Polity, Economy, Environment, Science; columns = years 2020-2024)
  - Year-over-year trend analysis: which subjects grew/declined
  - High-priority topics to focus on based on recurring patterns
  - Key insights and what changed post-2022
DO NOT produce a resource list. Produce ACTUAL ANALYSIS from what you find.`,
  },
  {
    label: 'Optional Subject Decision Matrix',
    emoji: '⚖️',
    prompt: `EXAM PREP analytical task for UPSC optional subject selection.
YOUR SINGLE TASK: Build a decision matrix to choose between UPSC optional subjects
EXECUTION MODE: Analysis and synthesis. DO the work, deliver a decision matrix.

STEP 1 — RECALL: Call memory_recall("UPSC Civil Services 2027") to retrieve prior context.
STEP 2 — RESEARCH: For each of these 5 optional subjects, research with web_search:
  History, Geography, Public Administration, Sociology, Political Science & IR
  For each: research syllabus scope, scoring ease, success rates, resource availability.
  Searches: "[subject] UPSC optional syllabus scoring pattern", "[subject] UPSC optional toppers strategy"
STEP 3 — CREATE DOCUMENT: Call create_document with:
  - Weighted decision matrix: rows = 5 subjects; columns = Interest Fit (30%), Scoring Ease (25%), Resource Availability (20%), GS Overlap (25%)
  - Score each subject 1-10 on each criterion
  - Weighted total score per subject
  - Final ranked recommendation with justification
DO NOT provide general advice. Produce a real weighted matrix with scores.`,
  },
  {
    label: 'UPSC 6-Month Study Schedule',
    emoji: '📅',
    prompt: `EXAM PREP planning task for UPSC Civil Services Prelims.
YOUR SINGLE TASK: Create a 6-month Prelims preparation study schedule
EXECUTION MODE: Study planning. Research syllabus, create a real schedule.

STEP 1 — RECALL: Call memory_recall("UPSC Civil Services 2027") to retrieve prior context.
STEP 2 — RESEARCH:
  Search: "UPSC Prelims GS Paper 1 official syllabus 2024 topic list"
  Search: "UPSC Prelims Paper 2 CSAT syllabus"
  Use web_fetch to extract the actual topic lists from official/authoritative sources.
STEP 3 — CREATE DOCUMENT: Call create_document with:
  - Month-by-month plan (6 months): which subjects to cover when, hours/week
  - Week-by-week breakdown for Month 1 (most granular)
  - Daily study split: GS topics + CSAT practice + current affairs
  - Revision cycles: when to start revision of already-covered subjects
  - Mock test schedule: when to start full mock tests
Based on real syllabus content retrieved, not generic advice.`,
  },
  {
    label: 'Engineering: Data Analysis',
    emoji: '🔬',
    prompt: `Data science task: Analyze the UCI Wine Quality dataset.
YOUR SINGLE TASK: EDA on Wine Quality dataset + quality classifier

STEP 1 — RECALL: Call memory_recall("Wine Quality Analysis") to check for prior work.
STEP 2 — EXECUTE CODE:
  Use execute_code (Python) to:
  - Load sklearn.datasets.load_wine() OR fetch UCI Wine Quality from URL
  - EDA: shape, dtypes, null check, distributions of all features
  - Correlation matrix: which features correlate most with quality
  - Train a RandomForestClassifier, report accuracy + feature importances
  - Save outputs to /tmp/output/wine_analysis.csv
  Print ALL results.
STEP 3 — CREATE DOCUMENT: Call create_document with:
  - Dataset overview (shape, features, target distribution)
  - Key EDA findings (distribution skewness, outliers)
  - Top 5 features correlated with quality (from correlation matrix)
  - Model accuracy + confusion matrix
  - Recommendations for improving wine quality based on findings
STEP 4 — SAVE: Call memory_store with key findings and file path.`,
  },
] as const;

function BehaviorTester() {
  const qc = useQueryClient();
  const [loading, setLoading] = useState<string | null>(null);
  const [results, setResults] = useState<Record<string, string>>({});
  const [expanded, setExpanded] = useState(false);
  const [goalExpanded, setGoalExpanded] = useState(false);
  const [selectedGoalId, setSelectedGoalId] = useState('');
  const [genResult, setGenResult] = useState<string>('');
  const [genPending, setGenPending] = useState(false);

  const { data: goals } = useQuery({ queryKey: ['goals'], queryFn: getGoals });

  async function firePreset(label: string, prompt: string) {
    setLoading(label);
    try {
      const res = await runAgent(prompt);
      setResults((r) => ({ ...r, [label]: `Session ${res.sessionId?.slice(0, 8)}…` }));
      void qc.invalidateQueries({ queryKey: ['sessions'] });
    } catch (e: unknown) {
      setResults((r) => ({ ...r, [label]: `Error: ${(e as Error).message}` }));
    } finally {
      setLoading(null);
    }
  }

  async function forceGenerateWeek() {
    if (!selectedGoalId) return;
    setGenPending(true);
    setGenResult('');
    try {
      const res = await generateWeekTasks(selectedGoalId, undefined, true);
      setGenResult(`✓ ${(res as unknown as { generated: unknown[] }).generated?.length ?? 0} tasks queued for "${res.goal_title}"`);
      void qc.invalidateQueries({ queryKey: ['sessions'] });
    } catch (e: unknown) {
      setGenResult(`Error: ${(e as Error).message}`);
    } finally {
      setGenPending(false);
    }
  }

  return (
    <div className="card" style={{ marginBottom: 24, border: '1px dashed rgba(124,58,237,0.3)' }}>
      <button
        onClick={() => setExpanded((x) => !x)}
        style={{ width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'space-between', background: 'none', border: 'none', cursor: 'pointer', padding: 0 }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{ fontSize: 10, fontWeight: 700, letterSpacing: '0.1em', textTransform: 'uppercase', color: '#7C3AED' }}>
            🧠 Behavior Tester
          </span>
          <span style={{ fontSize: 10, background: 'rgba(124,58,237,0.1)', color: '#7C3AED', padding: '2px 6px', borderRadius: 6, fontWeight: 600 }}>
            DEV
          </span>
        </div>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#9CA3AF" strokeWidth="2">
          {expanded ? <polyline points="18 15 12 9 6 15" /> : <polyline points="6 9 12 15 18 9" />}
        </svg>
      </button>

      {expanded && (
        <div style={{ marginTop: 14 }}>
          <p style={{ fontSize: 12, color: '#6B7280', marginBottom: 12, lineHeight: 1.5 }}>
            Fire pre-built behavioral test prompts to verify agent produces correct artifacts (documents, matrices, schedules — not resource lists).
          </p>

          {/* Force-generate week tasks for a goal */}
          <div style={{ marginBottom: 14 }}>
            <button
              onClick={() => setGoalExpanded((x) => !x)}
              style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 600, color: '#374151', background: 'rgba(0,0,0,0.04)', border: '1px solid rgba(0,0,0,0.1)', borderRadius: 8, padding: '7px 12px', cursor: 'pointer' }}
            >
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                {goalExpanded ? <polyline points="18 15 12 9 6 15" /> : <polyline points="6 9 12 15 18 9" />}
              </svg>
              Force-Generate Week Tasks for Goal
            </button>
            {goalExpanded && (
              <div style={{ marginTop: 8, display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                <select
                  value={selectedGoalId}
                  onChange={(e) => setSelectedGoalId(e.target.value)}
                  className="input-base"
                  style={{ flex: 1, minWidth: 200, padding: '7px 10px', fontSize: 12 }}
                >
                  <option value="">Select a goal…</option>
                  {(goals ?? []).map((g) => (
                    <option key={g.id} value={g.id}>{g.title.slice(0, 60)} ({g.domain})</option>
                  ))}
                </select>
                <button
                  onClick={() => void forceGenerateWeek()}
                  disabled={genPending || !selectedGoalId}
                  className="btn-accent"
                  style={{ padding: '7px 14px', fontSize: 12 }}
                >
                  {genPending ? (
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" style={{ animation: 'spin 1s linear infinite' }}><path d="M21 12a9 9 0 1 1-6.219-8.56" /></svg>
                  ) : '⚡ Generate'}
                </button>
                {genResult && <span style={{ fontSize: 11, color: genResult.startsWith('✓') ? '#059669' : '#DC2626' }}>{genResult}</span>}
              </div>
            )}
          </div>

          <p style={{ fontSize: 11, fontWeight: 600, color: '#9CA3AF', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 8 }}>Direct Behavior Tests</p>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {BEHAVIOR_PRESETS.map((preset) => (
              <div key={preset.label} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 12px', borderRadius: 10, border: '1px solid rgba(0,0,0,0.08)', background: '#F9FAFB' }}>
                <span style={{ fontSize: 18, flexShrink: 0 }}>{preset.emoji}</span>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <p style={{ fontSize: 12, fontWeight: 600, color: '#374151' }}>{preset.label}</p>
                  {results[preset.label] && (
                    <p style={{ fontSize: 11, color: '#9CA3AF', marginTop: 2 }}>{results[preset.label]}</p>
                  )}
                </div>
                <button
                  onClick={() => void firePreset(preset.label, preset.prompt)}
                  disabled={loading !== null}
                  style={{
                    padding: '5px 14px', fontSize: 12, fontWeight: 600,
                    color: '#7C3AED', background: 'rgba(124,58,237,0.08)',
                    border: '1px solid rgba(124,58,237,0.2)', borderRadius: 8,
                    cursor: loading !== null ? 'not-allowed' : 'pointer',
                    opacity: loading !== null && loading !== preset.label ? 0.5 : 1,
                    flexShrink: 0,
                    display: 'flex', alignItems: 'center', gap: 6,
                  }}
                >
                  {loading === preset.label ? (
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" style={{ animation: 'spin 1s linear infinite' }}><path d="M21 12a9 9 0 1 1-6.219-8.56" /></svg>
                  ) : 'Run'}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

// ── Integration Tester ───────────────────────────────────────────────────────

const INTEGRATION_PRESETS = [
  {
    label: 'GitHub Push',
    emoji: '⚡',
    integration: 'github',
    event: 'push',
    data: {
      commit_message: 'feat: implement user authentication',
      repo: 'my-project',
      branch: 'main',
      author: 'dev@example.com',
    },
  },
  {
    label: 'Strava Run',
    emoji: '🏃',
    integration: 'strava',
    event: 'activity_created',
    data: {
      type: 'Run',
      distance_km: 8.4,
      duration_min: 45,
      pace: '5:21/km',
      name: 'Morning run',
    },
  },
  {
    label: 'Linear Done',
    emoji: '📋',
    integration: 'linear',
    event: 'issue_status_changed',
    data: {
      title: 'Fix login bug',
      issue_id: 'ENG-142',
      old_status: 'In Progress',
      new_status: 'Done',
      assignee: 'me@example.com',
    },
  },
  {
    label: 'Stripe Payment',
    emoji: '💳',
    integration: 'stripe',
    event: 'charge_succeeded',
    data: {
      amount: 2999,
      currency: 'usd',
      customer_email: 'customer@example.com',
      description: 'Pro subscription',
    },
  },
  {
    label: 'Slack Message',
    emoji: '💬',
    integration: 'slack',
    event: 'message_created',
    data: {
      channel: '#engineering',
      text: 'Hey, can you write a summary of this week\'s sprint progress?',
      user: 'U012AB3CD',
      username: 'john.doe',
    },
  },
] as const;

function IntegrationTester() {
  const [result, setResult] = useState<{ sessionId?: string; status: string } | null>(null);
  const [loading, setLoading] = useState<string | null>(null);
  const [error, setError] = useState('');
  const qc = useQueryClient();
  const [expanded, setExpanded] = useState(false);

  async function fire(preset: typeof INTEGRATION_PRESETS[number]) {
    setLoading(preset.label);
    setResult(null);
    setError('');
    try {
      const res = await triggerIntegrationEvent(
        preset.integration,
        preset.event,
        preset.data as Record<string, unknown>,
      );
      setResult(res);
      void qc.invalidateQueries({ queryKey: ['sessions'] });
    } catch (e: unknown) {
      setError((e as Error).message ?? 'Failed');
    } finally {
      setLoading(null);
    }
  }

  return (
    <div className="card" style={{ marginBottom: 24, border: '1px dashed rgba(16,185,129,0.3)' }}>
      <button
        onClick={() => setExpanded((x) => !x)}
        style={{ width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'space-between', background: 'none', border: 'none', cursor: 'pointer', padding: 0 }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{ fontSize: 10, fontWeight: 700, letterSpacing: '0.1em', textTransform: 'uppercase', color: '#10B981' }}>
            🧪 Integration Tester
          </span>
          <span style={{ fontSize: 10, background: 'rgba(16,185,129,0.1)', color: '#059669', padding: '2px 6px', borderRadius: 6, fontWeight: 600 }}>
            DEV
          </span>
        </div>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#9CA3AF" strokeWidth="2">
          {expanded ? <polyline points="18 15 12 9 6 15" /> : <polyline points="6 9 12 15 18 9" />}
        </svg>
      </button>

      {expanded && (
        <div style={{ marginTop: 14 }}>
          <p style={{ fontSize: 12, color: '#6B7280', marginBottom: 12, lineHeight: 1.5 }}>
            Simulate incoming integration events. Each fires a real agent session via <code style={{ fontSize: 11, background: 'rgba(0,0,0,0.06)', padding: '1px 4px', borderRadius: 4 }}>POST /agentic/integrations/event</code>.
          </p>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginBottom: 12 }}>
            {INTEGRATION_PRESETS.map((preset) => (
              <button
                key={preset.label}
                onClick={() => void fire(preset)}
                disabled={loading !== null}
                style={{
                  display: 'flex', alignItems: 'center', gap: 8,
                  padding: '10px 12px', borderRadius: 10,
                  border: '1px solid rgba(0,0,0,0.1)', background: '#F9FAFB',
                  cursor: loading !== null ? 'not-allowed' : 'pointer',
                  opacity: loading !== null && loading !== preset.label ? 0.5 : 1,
                  transition: 'all 0.15s',
                }}
              >
                {loading === preset.label ? (
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#10B981" strokeWidth="2.5" style={{ animation: 'spin 1s linear infinite', flexShrink: 0 }}>
                    <path d="M21 12a9 9 0 1 1-6.219-8.56" />
                  </svg>
                ) : (
                  <span style={{ fontSize: 14, flexShrink: 0 }}>{preset.emoji}</span>
                )}
                <span style={{ fontSize: 12, fontWeight: 600, color: '#374151', textAlign: 'left' }}>{preset.label}</span>
              </button>
            ))}
          </div>

          {result && (
            <div style={{ background: 'rgba(16,185,129,0.06)', border: '1px solid rgba(16,185,129,0.2)', borderRadius: 10, padding: '10px 12px' }}>
              <p style={{ fontSize: 11, fontWeight: 700, color: '#059669', marginBottom: 4 }}>
                ✓ Queued — Agent session started
              </p>
              {result.sessionId && (
                <p style={{ fontSize: 11, color: '#6B7280', fontFamily: 'var(--font-mono)' }}>
                  Session: {result.sessionId.slice(0, 8)}…
                </p>
              )}
            </div>
          )}
          {error && (
            <div style={{ background: 'rgba(239,68,68,0.06)', border: '1px solid rgba(239,68,68,0.2)', borderRadius: 10, padding: '10px 12px' }}>
              <p style={{ fontSize: 12, color: '#DC2626' }}>{error}</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ── Daily Brief Trigger ───────────────────────────────────────────────────────

function DailyBriefTester() {
  const [result, setResult] = useState<string>('');
  const [loading, setLoading] = useState(false);
  const qc = useQueryClient();

  async function trigger() {
    setLoading(true);
    setResult('');
    try {
      const res = await triggerDailyBrief();
      setResult(`Queued — job #${res.job_id}`);
      void qc.invalidateQueries({ queryKey: ['sessions'] });
    } catch (e: unknown) {
      setResult(`Error: ${(e as Error).message}`);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 14px', background: 'rgba(59,130,246,0.04)', border: '1px dashed rgba(59,130,246,0.25)', borderRadius: 12, marginBottom: 24 }}>
      <span style={{ fontSize: 10, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.1em', color: '#3B82F6' }}>📬 Daily Brief</span>
      <button
        onClick={() => void trigger()}
        disabled={loading}
        style={{ padding: '5px 12px', fontSize: 12, fontWeight: 600, color: '#2563EB', background: 'rgba(59,130,246,0.1)', border: '1px solid rgba(59,130,246,0.2)', borderRadius: 8, cursor: loading ? 'wait' : 'pointer' }}
      >
        {loading ? '...' : 'Generate Now'}
      </button>
      {result && <span style={{ fontSize: 11, color: '#6B7280', flex: 1 }}>{result}</span>}
    </div>
  );
}

// ── AskVici input ────────────────────────────────────────────────────────────

function AskVici() {
  const [text, setText] = useState('');
  const [toast, setToast] = useState('');
  const qc = useQueryClient();

  function showToast(msg: string) {
    setToast(msg);
    setTimeout(() => setToast(''), 3000);
  }

  const { mutate, isPending } = useMutation({
    mutationFn: () => runAgent(text.trim()),
    onSuccess: () => {
      setText('');
      showToast('VICI is on it!');
      void qc.invalidateQueries({ queryKey: ['sessions'] });
    },
    onError: (e: Error) => showToast(e.message || 'Failed to start task'),
  });

  function handleSubmit() {
    if (!text.trim() || isPending) return;
    mutate();
  }

  return (
    <div style={{ position: 'relative', marginBottom: 24 }}>
      {toast && (
        <div style={{
          position: 'absolute', top: -44, left: 0, right: 0,
          display: 'flex', justifyContent: 'center',
          zIndex: 10,
        }}>
          <span style={{ background: '#111827', color: 'white', fontSize: 12, fontWeight: 500, padding: '6px 14px', borderRadius: 20 }}>
            {toast}
          </span>
        </div>
      )}
      <div className="card">
        <p style={{ fontSize: 10, fontWeight: 700, letterSpacing: '0.1em', textTransform: 'uppercase', color: '#9CA3AF', marginBottom: 10 }}>
          Ask VICI
        </p>
        <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end' }}>
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                handleSubmit();
              }
            }}
            placeholder="Research, write, send email, analyze data..."
            rows={2}
            className="input-base"
            style={{ flex: 1, resize: 'none' }}
          />
          <button
            onClick={handleSubmit}
            disabled={isPending || !text.trim()}
            className="btn-icon accent"
            style={{ height: 42, alignSelf: 'flex-end' }}
          >
            {isPending ? (
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" style={{ animation: 'spin 1s linear infinite' }}>
                <path d="M21 12a9 9 0 1 1-6.219-8.56" />
              </svg>
            ) : (
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                <line x1="22" y1="2" x2="11" y2="13" /><polygon points="22 2 15 22 11 13 2 9 22 2" />
              </svg>
            )}
          </button>
        </div>
      </div>
      <style>{`@keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }`}</style>
    </div>
  );
}

// ── File Download Card ────────────────────────────────────────────────────────

function FileCard({ file }: { file: AgentFile }) {
  const ext = String(file.filename ?? '').split('.').pop()?.toUpperCase() || 'FILE';
  const sizeStr = file.size != null
    ? file.size > 1024 * 1024
      ? `${(file.size / 1024 / 1024).toFixed(1)} MB`
      : `${(file.size / 1024).toFixed(1)} KB`
    : null;

  return (
    <a
      href={file.download_url ?? '#'}
      download={file.filename}
      target="_blank"
      rel="noopener noreferrer"
      style={{
        display: 'flex', alignItems: 'center', gap: 12,
        background: '#F9FAFB', border: '1px solid rgba(0,0,0,0.08)',
        borderRadius: 12, padding: '10px 14px',
        textDecoration: 'none', color: 'inherit',
        opacity: file.download_url ? 1 : 0.5,
        pointerEvents: file.download_url ? 'auto' : 'none',
      }}
    >
      {/* File type badge */}
      <div style={{
        width: 36, height: 36, borderRadius: 8,
        background: 'rgba(16,185,129,0.1)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        flexShrink: 0,
      }}>
        <span style={{ fontSize: 9, fontWeight: 800, color: '#10B981', letterSpacing: '0.05em' }}>{ext}</span>
      </div>

      <div style={{ flex: 1, minWidth: 0 }}>
        <p style={{ fontSize: 13, fontWeight: 600, color: '#111827', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {String(file.filename ?? 'file')}
        </p>
        {sizeStr && <p style={{ fontSize: 11, color: '#9CA3AF', marginTop: 1 }}>{sizeStr}</p>}
      </div>

      {/* Download arrow */}
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#10B981" strokeWidth="2.5" style={{ flexShrink: 0 }}>
        <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
        <polyline points="7 10 12 15 17 10" />
        <line x1="12" y1="15" x2="12" y2="3" />
      </svg>
    </a>
  );
}

// ── Session Files Panel ───────────────────────────────────────────────────────

function SessionFilesPanel({ sessionId }: { sessionId: string }) {
  const { data, isLoading } = useQuery({
    queryKey: ['session-files', sessionId],
    queryFn: () => getSessionFiles(sessionId),
    staleTime: 30_000,
  });

  const files = data?.files ?? [];
  if (isLoading) return null;
  if (!files.length) return null;

  return (
    <div style={{ marginTop: 12 }}>
      <p style={{ fontSize: 10, fontWeight: 700, letterSpacing: '0.1em', textTransform: 'uppercase', color: '#9CA3AF', marginBottom: 8 }}>
        Files ({files.length})
      </p>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {files.map((f, i) => <FileCard key={i} file={f} />)}
      </div>
    </div>
  );
}

// ── Artifact Viewer ──────────────────────────────────────────────────────────

/** Render inline download links extracted from markdown [text](url) patterns */
function InlineLinks({ content }: { content: string }) {
  const linkRegex = /\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g;
  const links: Array<{ label: string; url: string }> = [];
  let m;
  while ((m = linkRegex.exec(content)) !== null) {
    links.push({ label: m[1], url: m[2] });
  }
  if (!links.length) return null;
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
      {links.map((l, i) => (
        <a key={i} href={l.url} download target="_blank" rel="noopener noreferrer"
          style={{
            display: 'inline-flex', alignItems: 'center', gap: 4,
            fontSize: 11, fontWeight: 600, color: '#10B981',
            background: 'rgba(16,185,129,0.08)', borderRadius: 8,
            padding: '4px 10px', textDecoration: 'none',
          }}
        >
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
            <polyline points="7 10 12 15 17 10" />
            <line x1="12" y1="15" x2="12" y2="3" />
          </svg>
          {l.label}
        </a>
      ))}
    </div>
  );
}

function ArtifactView({ artifact }: { artifact: AgentArtifact }) {
  const meta = artifact.metadata as Record<string, unknown> | undefined;

  // File download card
  if (artifact.type === 'file') {
    const file: AgentFile = {
      filename: String((meta?.['filename'] ?? artifact.title) ?? 'file'),
      download_url: (meta?.['download_url'] as string | undefined) ?? null,
      storage_path: (meta?.['storage_path'] as string | undefined) ?? null,
      size: meta?.['size'] as number | undefined,
      mime_type: meta?.['mime_type'] as string | undefined,
      source: 'file_write',
    };
    return <FileCard file={file} />;
  }

  if (artifact.type === 'email_draft') {
    return (
      <div style={{ background: '#F9FAFB', borderRadius: 12, padding: '12px 14px', fontSize: 13 }}>
        {!!meta?.['to'] && (
          <div style={{ display: 'flex', gap: 8, marginBottom: 4, color: '#6B7280' }}>
            <span style={{ fontWeight: 600, minWidth: 50 }}>To:</span>{String(meta['to'])}
          </div>
        )}
        {!!meta?.['subject'] && (
          <div style={{ display: 'flex', gap: 8, marginBottom: 10, color: '#6B7280' }}>
            <span style={{ fontWeight: 600, minWidth: 50 }}>Subject:</span>{String(meta['subject'])}
          </div>
        )}
        <div style={{ borderTop: '1px solid rgba(0,0,0,0.07)', paddingTop: 10, whiteSpace: 'pre-wrap', color: '#374151', lineHeight: 1.6 }}>
          {artifact.content}
        </div>
      </div>
    );
  }

  if (artifact.type === 'code') {
    // Strip markdown link lines from the code block display — show them as real buttons
    const displayContent = artifact.content.replace(/^\s*\[Download\]\(https?:\/\/[^)]+\)\s*$/gm, '').trimEnd();
    return (
      <div>
        {artifact.title && (
          <p style={{ fontSize: 11, fontWeight: 600, color: '#6B7280', marginBottom: 4 }}>{artifact.title}</p>
        )}
        <pre style={{ background: '#0C0C14', color: '#E5E7EB', borderRadius: 12, padding: '14px', fontSize: 11, overflowX: 'auto', whiteSpace: 'pre-wrap', fontFamily: 'var(--font-mono)', lineHeight: 1.6 }}>
          <code>{displayContent}</code>
        </pre>
        <InlineLinks content={artifact.content} />
      </div>
    );
  }

  return (
    <div style={{ background: '#F9FAFB', borderRadius: 12, padding: '12px 14px' }}>
      {artifact.title && (
        <p style={{ fontSize: 11, fontWeight: 700, color: '#6B7280', marginBottom: 8 }}>{artifact.title}</p>
      )}
      <MarkdownContent content={artifact.content} />
    </div>
  );
}

// ── Lightweight markdown renderer ────────────────────────────────────────────
// Handles the subset the agent actually produces: headings, bold, tables, bullets, code blocks.

function MarkdownContent({ content }: { content: string }) {
  const lines = content.split('\n');
  const elements: React.ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    // Code block
    if (line.startsWith('```')) {
      const lang = line.slice(3).trim();
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].startsWith('```')) {
        codeLines.push(lines[i]);
        i++;
      }
      elements.push(
        <pre key={i} style={{ background: '#1E1E2E', color: '#CDD6F4', borderRadius: 8, padding: '10px 12px', fontSize: 11, overflowX: 'auto', margin: '6px 0', fontFamily: 'var(--font-mono)', lineHeight: 1.55 }}>
          {lang && <span style={{ color: '#6C7086', fontSize: 10, display: 'block', marginBottom: 4 }}>{lang}</span>}
          <code>{codeLines.join('\n')}</code>
        </pre>
      );
      i++; // skip closing ```
      continue;
    }

    // Table row
    if (line.includes('|') && line.trim().startsWith('|')) {
      const tableLines: string[] = [];
      while (i < lines.length && lines[i].includes('|') && lines[i].trim().startsWith('|')) {
        tableLines.push(lines[i]);
        i++;
      }
      const rows = tableLines.filter((l) => !/^\|[-| :]+\|$/.test(l.trim())); // skip separator rows
      if (rows.length > 0) {
        const header = rows[0];
        const body = rows.slice(1);
        const parseCells = (r: string) => r.split('|').map((c) => c.trim()).filter((_c, idx, arr) => idx > 0 && idx < arr.length - 1);
        elements.push(
          <div key={i} style={{ overflowX: 'auto', margin: '6px 0' }}>
            <table style={{ borderCollapse: 'collapse', fontSize: 12, width: '100%' }}>
              <thead>
                <tr>{parseCells(header).map((c, ci) => (
                  <th key={ci} style={{ padding: '4px 10px', background: '#E5E7EB', borderBottom: '2px solid #D1D5DB', textAlign: 'left', fontWeight: 700, color: '#374151', whiteSpace: 'nowrap' }}>{inlineMarkdown(c)}</th>
                ))}</tr>
              </thead>
              <tbody>
                {body.map((row, ri) => (
                  <tr key={ri} style={{ background: ri % 2 === 0 ? '#FFFFFF' : '#F9FAFB' }}>
                    {parseCells(row).map((c, ci) => (
                      <td key={ci} style={{ padding: '4px 10px', borderBottom: '1px solid #F3F4F6', color: '#374151' }}>{inlineMarkdown(c)}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      }
      continue;
    }

    // H1
    if (line.startsWith('# ')) {
      elements.push(<h1 key={i} style={{ fontSize: 15, fontWeight: 800, color: '#111827', margin: '10px 0 4px', lineHeight: 1.3 }}>{inlineMarkdown(line.slice(2))}</h1>);
      i++; continue;
    }
    // H2
    if (line.startsWith('## ')) {
      elements.push(<h2 key={i} style={{ fontSize: 13, fontWeight: 700, color: '#1F2937', margin: '10px 0 3px', lineHeight: 1.3, borderBottom: '1px solid #E5E7EB', paddingBottom: 3 }}>{inlineMarkdown(line.slice(3))}</h2>);
      i++; continue;
    }
    // H3
    if (line.startsWith('### ')) {
      elements.push(<h3 key={i} style={{ fontSize: 12, fontWeight: 700, color: '#374151', margin: '8px 0 2px' }}>{inlineMarkdown(line.slice(4))}</h3>);
      i++; continue;
    }
    // Bullet
    if (line.match(/^[-*] /)) {
      elements.push(<li key={i} style={{ fontSize: 13, color: '#374151', margin: '2px 0 2px 16px', lineHeight: 1.5, listStyle: 'disc' }}>{inlineMarkdown(line.slice(2))}</li>);
      i++; continue;
    }
    // Numbered
    if (line.match(/^\d+\. /)) {
      const text = line.replace(/^\d+\. /, '');
      elements.push(<li key={i} style={{ fontSize: 13, color: '#374151', margin: '2px 0 2px 16px', lineHeight: 1.5, listStyle: 'decimal' }}>{inlineMarkdown(text)}</li>);
      i++; continue;
    }
    // Blank line
    if (line.trim() === '') {
      elements.push(<div key={i} style={{ height: 4 }} />);
      i++; continue;
    }
    // Regular paragraph
    elements.push(<p key={i} style={{ fontSize: 13, color: '#374151', lineHeight: 1.6, margin: '2px 0' }}>{inlineMarkdown(line)}</p>);
    i++;
  }

  return <div style={{ lineHeight: 1.6 }}>{elements}</div>;
}

/** Render inline markdown: **bold**, `code`, and plain text */
function inlineMarkdown(text: string): React.ReactNode {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return (
    <>
      {parts.map((part, i) => {
        if (part.startsWith('**') && part.endsWith('**')) {
          return <strong key={i} style={{ fontWeight: 700 }}>{part.slice(2, -2)}</strong>;
        }
        if (part.startsWith('`') && part.endsWith('`')) {
          return <code key={i} style={{ background: '#E5E7EB', borderRadius: 3, padding: '1px 4px', fontSize: 11, fontFamily: 'var(--font-mono)', color: '#374151' }}>{part.slice(1, -1)}</code>;
        }
        return part;
      })}
    </>
  );
}

// ── Approval Panel ───────────────────────────────────────────────────────────

function ApprovalPanel({ session }: { session: AgentSession }) {
  const [notes, setNotes] = useState('');
  const [showNotes, setShowNotes] = useState(false);
  const qc = useQueryClient();

  const { mutate: approve, isPending: approving } = useMutation({
    mutationFn: () => approveSession(session.id, notes || undefined),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['sessions'] }),
  });

  const { mutate: reject, isPending: rejecting } = useMutation({
    mutationFn: () => rejectSession(session.id),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['sessions'] }),
  });

  const pa = session.pending_approval;

  return (
    <div style={{ borderTop: '1px solid rgba(0,0,0,0.07)', paddingTop: 12, marginTop: 12 }}>
      {pa && (
        <div style={{ background: 'rgba(245,158,11,0.06)', border: '1px solid rgba(245,158,11,0.2)', borderRadius: 12, padding: '10px 12px', marginBottom: 10 }}>
          <p style={{ fontSize: 11, fontWeight: 700, color: '#D97706', marginBottom: 4 }}>
            Action Required: {pa.tool_name}
          </p>
          {pa.preview ? (
            <p style={{ fontSize: 13, color: '#374151' }}>{pa.preview}</p>
          ) : (
            <pre style={{ fontSize: 11, color: '#6B7280', overflow: 'hidden', maxHeight: 80, fontFamily: 'var(--font-mono)' }}>
              {JSON.stringify(pa.params, null, 2)}
            </pre>
          )}
        </div>
      )}

      {showNotes && (
        <textarea
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Optional notes or modifications..."
          rows={2}
          className="input-base"
          style={{ marginBottom: 8, resize: 'none' }}
        />
      )}

      <div style={{ display: 'flex', gap: 8 }}>
        <button
          onClick={() => setShowNotes(!showNotes)}
          className="btn-ghost"
          style={{ fontSize: 12 }}
        >
          {showNotes ? 'Hide' : 'Add note'}
        </button>
        <button
          onClick={() => reject()}
          disabled={rejecting}
          className="btn-danger"
        >
          {rejecting ? '...' : 'Reject'}
        </button>
        <button
          onClick={() => approve()}
          disabled={approving}
          className="btn-accent"
          style={{ flex: 1, textAlign: 'center' }}
        >
          {approving ? 'Approving...' : 'Approve'}
        </button>
      </div>
    </div>
  );
}

// ── Reply Panel ───────────────────────────────────────────────────────────────

function ReplyPanel({ session }: { session: AgentSession }) {
  const [text, setText] = useState('');
  const qc = useQueryClient();

  const { mutate, isPending } = useMutation({
    mutationFn: () => replyToSession(session.id, text.trim()),
    onSuccess: () => {
      setText('');
      void qc.invalidateQueries({ queryKey: ['sessions'] });
    },
  });

  function handleSubmit() {
    if (!text.trim() || isPending) return;
    mutate();
  }

  return (
    <div style={{ borderTop: '1px solid rgba(0,0,0,0.07)', paddingTop: 12, marginTop: 12 }}>
      <p style={{ fontSize: 10, fontWeight: 700, color: '#9CA3AF', textTransform: 'uppercase', letterSpacing: '0.07em', marginBottom: 8 }}>
        Follow-up
        {(session.reply_count ?? 0) > 0 && (
          <span style={{ marginLeft: 6, background: 'rgba(124,58,237,0.1)', color: '#7C3AED', borderRadius: 20, padding: '1px 6px', fontSize: 9, fontWeight: 700 }}>
            {session.reply_count} repl{session.reply_count === 1 ? 'y' : 'ies'}
          </span>
        )}
      </p>
      <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end' }}>
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleSubmit(); } }}
          placeholder="Ask a follow-up or request changes..."
          rows={2}
          className="input-base"
          style={{ flex: 1, resize: 'none', fontSize: 13 }}
        />
        <button
          onClick={handleSubmit}
          disabled={isPending || !text.trim()}
          className="btn-icon accent"
          style={{ height: 42, alignSelf: 'flex-end' }}
        >
          {isPending ? (
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" style={{ animation: 'spin 1s linear infinite' }}><path d="M21 12a9 9 0 1 1-6.219-8.56" /></svg>
          ) : (
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><line x1="22" y1="2" x2="11" y2="13" /><polygon points="22 2 15 22 11 13 2 9 22 2" /></svg>
          )}
        </button>
      </div>
    </div>
  );
}

// ── Session Card ─────────────────────────────────────────────────────────────

const statusMeta = {
  needs_approval: { label: 'Needs Approval', dot: '#F59E0B', bg: 'rgba(245,158,11,0.08)', border: 'rgba(245,158,11,0.25)' },
  running: { label: 'Running', dot: '#3B82F6', bg: 'rgba(59,130,246,0.06)', border: 'rgba(59,130,246,0.15)' },
  pending: { label: 'Pending', dot: '#9CA3AF', bg: 'rgba(0,0,0,0.03)', border: 'rgba(0,0,0,0.08)' },
  completed: { label: 'Completed', dot: '#10B981', bg: 'transparent', border: 'rgba(0,0,0,0.07)' },
  failed: { label: 'Failed', dot: '#EF4444', bg: 'rgba(239,68,68,0.04)', border: 'rgba(239,68,68,0.15)' },
  rejected: { label: 'Rejected', dot: '#9CA3AF', bg: 'transparent', border: 'rgba(0,0,0,0.07)' },
  cancelled: { label: 'Cancelled', dot: '#9CA3AF', bg: 'transparent', border: 'rgba(0,0,0,0.07)' },
} as const;

function SessionCard({ session }: { session: AgentSession }) {
  const qc = useQueryClient();
  const hasArtifacts = (session.artifacts?.length ?? 0) > 0;
  const [expanded, setExpanded] = useState(
    session.status === 'needs_approval' || (session.status === 'completed' && hasArtifacts),
  );
  const meta = statusMeta[session.status] ?? statusMeta.pending;
  const taskText = (session.trigger_data?.task as string | undefined) ?? 'Agent task';
  const isBrief = session.trigger_type === 'brief';
  const hasMore = session.status === 'needs_approval' || hasArtifacts || session.status === 'failed' || session.status === 'completed';
  const cancellable = session.status === 'running' || session.status === 'pending' || session.status === 'needs_approval';

  const { mutate: cancel, isPending: cancelling } = useMutation({
    mutationFn: () => cancelSession(session.id),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['sessions'] }),
  });

  const timeStr = new Date(session.created_at).toLocaleString('en-US', {
    month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
  });

  return (
    <div style={{
      background: '#FFFFFF',
      borderRadius: 16,
      border: `1px solid ${meta.border}`,
      overflow: 'hidden',
      boxShadow: '0 1px 3px rgba(0,0,0,0.06)',
    }}>
      <div style={{
        background: meta.bg,
        padding: '14px 16px',
        display: 'flex',
        alignItems: 'flex-start',
        gap: 12,
      }}>
        {/* Status dot */}
        <div style={{ display: 'flex', alignItems: 'center', paddingTop: 2 }}>
          <span style={{
            width: 8, height: 8, borderRadius: '50%', background: meta.dot, display: 'block', flexShrink: 0,
            ...(session.status === 'running' ? { animation: 'pulse 1.5s ease-in-out infinite' } : {}),
          }} />
        </div>

        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 4 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span style={{ fontSize: 11, fontWeight: 700, color: meta.dot, textTransform: 'uppercase', letterSpacing: '0.06em' }}>
                {meta.label}
              </span>
              {isBrief && (
                <span style={{
                  fontSize: 10, fontWeight: 700, background: 'rgba(59,130,246,0.1)',
                  color: '#2563EB', borderRadius: 6, padding: '1px 6px',
                  letterSpacing: '0.05em', textTransform: 'uppercase',
                }}>
                  Daily Brief
                </span>
              )}
            </div>
            <span style={{ fontSize: 11, color: '#9CA3AF', flexShrink: 0 }}>{timeStr}</span>
          </div>
          <p style={{ fontSize: 13, color: '#374151', overflow: 'hidden', display: '-webkit-box', WebkitLineClamp: expanded ? 999 : 2, WebkitBoxOrient: 'vertical', lineHeight: 1.5 }}>
            {taskText}
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
          {cancellable && (
            <button
              onClick={() => cancel()}
              disabled={cancelling}
              title="Stop session"
              style={{ background: 'rgba(239,68,68,0.08)', border: '1px solid rgba(239,68,68,0.2)', borderRadius: 8, cursor: 'pointer', color: '#EF4444', padding: '3px 8px', fontSize: 11, fontWeight: 600, display: 'flex', alignItems: 'center', gap: 4 }}
            >
              <svg width="10" height="10" viewBox="0 0 24 24" fill="currentColor"><rect x="4" y="4" width="16" height="16" rx="2"/></svg>
              {cancelling ? '...' : 'Stop'}
            </button>
          )}
          {hasMore && (
            <button
              onClick={() => setExpanded((x) => !x)}
              style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#9CA3AF', padding: 4, marginTop: -2 }}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                {expanded
                  ? <polyline points="18 15 12 9 6 15" />
                  : <polyline points="6 9 12 15 18 9" />}
              </svg>
            </button>
          )}
        </div>
      </div>

      {expanded && (
        <div style={{ padding: '0 16px 16px' }}>
          {session.status === 'needs_approval' && (
            <ApprovalPanel session={session} />
          )}
          {session.status === 'completed' && (
            <div style={{ borderTop: '1px solid rgba(0,0,0,0.07)', paddingTop: 12, marginTop: 0 }}>
              {/* Structured completion report — ✅ 📄 ⚠️ 👉 rendered with visual hierarchy */}
              {session.completion_report && (
                <CompletionReport report={session.completion_report} />
              )}
              {hasArtifacts ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {session.artifacts
                    .filter((a) => a.type !== 'file') // file cards shown in SessionFilesPanel
                    .map((a) => (
                      <ArtifactView key={a.id} artifact={a} />
                    ))}
                </div>
              ) : (
                !session.completion_report && (
                  <p style={{ fontSize: 12, color: '#9CA3AF', fontStyle: 'italic' }}>
                    Agent completed — tasks marked done, no documents created.
                  </p>
                )
              )}
              <SessionFilesPanel sessionId={session.id} />
              <ReplyPanel session={session} />
            </div>
          )}
          {session.status === 'failed' && session.error_message && (
            <div style={{ borderTop: '1px solid rgba(239,68,68,0.15)', paddingTop: 12, marginTop: 0, background: 'rgba(239,68,68,0.04)', borderRadius: '0 0 12px 12px', margin: '0 -16px -16px', padding: '12px 16px' }}>
              <p style={{ fontSize: 13, color: '#DC2626' }}>{session.error_message}</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ── Section group ────────────────────────────────────────────────────────────

function Section({ title, sessions }: { title: string; sessions: AgentSession[] }) {
  if (!sessions.length) return null;
  return (
    <div style={{ marginBottom: 24 }}>
      <p className="section-label">{title}</p>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {sessions.map((s) => <SessionCard key={s.id} session={s} />)}
      </div>
    </div>
  );
}

// ── Page ─────────────────────────────────────────────────────────────────────

// Normalize DB status values to UI status values
function normalizeSession(s: AgentSession): AgentSession {
  const statusMap: Record<string, AgentSessionStatus> = {
    suspended: 'needs_approval',
  };
  return { ...s, status: (statusMap[s.status] ?? s.status) as AgentSessionStatus };
}

// ── Completion Report — structured rendering for ✅ 📄 ⚠️ 👉 format ──────────

function CompletionReport({ report }: { report: string }) {
  // Parse the 4-line format the agent produces
  const lines = report.split('\n').map((l) => l.trim()).filter(Boolean);

  type ParsedLine = { type: 'actions' | 'artifacts' | 'warning' | 'next' | 'plain'; text: string };
  const parsed: ParsedLine[] = lines.map((line): ParsedLine => {
    if (line.startsWith('✅')) return { type: 'actions', text: line.slice(1).trim() };
    if (line.startsWith('📄')) return { type: 'artifacts', text: line.slice(1).trim() };
    if (line.startsWith('⚠️')) return { type: 'warning', text: line.slice(2).trim() };
    if (line.startsWith('👉')) return { type: 'next', text: line.slice(1).trim() };
    return { type: 'plain', text: line };
  });

  const lineStyles: Record<ParsedLine['type'], React.CSSProperties> = {
    actions: { color: '#111827', fontWeight: 500 },
    artifacts: { color: '#2563EB', fontWeight: 500 },
    warning: { color: '#92400E', fontWeight: 600, background: 'rgba(245,158,11,0.1)', borderRadius: 8, padding: '6px 10px', border: '1px solid rgba(245,158,11,0.25)' },
    next: { color: '#4F46E5', fontWeight: 600 },
    plain: { color: '#374151' },
  };

  const icons: Record<ParsedLine['type'], string> = {
    actions: '✅',
    artifacts: '📄',
    warning: '⚠️',
    next: '👉',
    plain: '',
  };

  return (
    <div style={{
      background: 'linear-gradient(135deg, rgba(16,185,129,0.06) 0%, rgba(59,130,246,0.04) 100%)',
      border: '1px solid rgba(16,185,129,0.18)',
      borderRadius: 12,
      padding: '12px 14px',
      marginBottom: 12,
      display: 'flex',
      flexDirection: 'column',
      gap: 6,
    }}>
      {parsed.map((line, i) => (
        <div key={i} style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 13, lineHeight: 1.6, ...lineStyles[line.type] }}>
          {icons[line.type] && (
            <span style={{ flexShrink: 0, fontSize: 14, lineHeight: 1.5 }}>{icons[line.type]}</span>
          )}
          <span>{line.text}</span>
        </div>
      ))}
    </div>
  );
}

// ── Rec group (top-level — must NOT be defined inside another component) ──────

function RecGroup({ items, label, icon, onAccept, onReject, accepting, rejecting }: {
  items: Task[];
  label: string;
  icon: string;
  onAccept: (id: string) => void;
  onReject: (id: string) => void;
  accepting: boolean;
  rejecting: boolean;
}) {
  if (!items.length) return null;
  return (
    <div style={{ marginBottom: 20 }}>
      <p style={{ fontSize: 10, fontWeight: 700, letterSpacing: '0.1em', textTransform: 'uppercase', color: '#9CA3AF', marginBottom: 10 }}>
        {icon} {label}
      </p>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {items.map((rec: Task) => (
          <div key={rec.task_id} style={{
            background: '#fff', borderRadius: 14, border: '1px solid rgba(0,0,0,0.08)',
            padding: '12px 14px', display: 'flex', alignItems: 'flex-start', gap: 12,
            boxShadow: '0 1px 3px rgba(0,0,0,0.05)',
          }}>
            <div style={{
              width: 32, height: 32, borderRadius: 10, flexShrink: 0,
              background: rec.task_type === 'HABIT' ? 'rgba(124,58,237,0.1)' : 'rgba(16,185,129,0.1)',
              display: 'flex', alignItems: 'center', justifyContent: 'center', marginTop: 1,
            }}>
              <span style={{ fontSize: 15 }}>{rec.task_type === 'HABIT' ? '🔄' : '✓'}</span>
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <p style={{ fontSize: 13, fontWeight: 600, color: '#111827', lineHeight: 1.4 }}>{rec.title}</p>
              {rec.description && (
                <p style={{ fontSize: 12, color: '#6B7280', marginTop: 3, lineHeight: 1.5 }}>{rec.description}</p>
              )}
              <p style={{ fontSize: 11, color: '#9CA3AF', marginTop: 4 }}>
                Suggested by VICI · {new Date(rec.created_at).toLocaleDateString()}
              </p>
            </div>
            <div style={{ display: 'flex', gap: 6, flexShrink: 0, alignItems: 'flex-start' }}>
              <button
                onClick={() => onReject(rec.task_id)}
                disabled={rejecting}
                style={{ padding: '5px 12px', fontSize: 12, fontWeight: 600, color: '#6B7280', background: 'rgba(0,0,0,0.05)', border: '1px solid rgba(0,0,0,0.1)', borderRadius: 8, cursor: 'pointer' }}
              >
                Dismiss
              </button>
              <button
                onClick={() => onAccept(rec.task_id)}
                disabled={accepting}
                style={{ padding: '5px 12px', fontSize: 12, fontWeight: 600, color: '#fff', background: rec.task_type === 'HABIT' ? '#7C3AED' : '#10B981', border: 'none', borderRadius: 8, cursor: 'pointer' }}
              >
                Add to plan
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

// ── Recommendations view ──────────────────────────────────────────────────────

function RecommendationsView() {
  const qc = useQueryClient();

  const { data: recs, isLoading } = useQuery({
    queryKey: ['recommendations'],
    queryFn: getRecommendations,
    staleTime: 30_000,
  });

  const { mutate: accept, isPending: accepting } = useMutation({
    mutationFn: (id: string) => acceptRecommendation(id),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['recommendations'] }),
  });

  const { mutate: reject, isPending: rejecting } = useMutation({
    mutationFn: (id: string) => rejectRecommendation(id),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['recommendations'] }),
  });

  if (isLoading) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {[1, 2, 3].map((i) => <div key={i} className="skeleton" style={{ height: 72 }} />)}
      </div>
    );
  }

  if (!recs?.length) {
    return (
      <div className="empty-state">
        <div className="empty-icon">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#10B981" strokeWidth="2">
            <path d="M9 12l2 2 4-4" /><circle cx="12" cy="12" r="9" />
          </svg>
        </div>
        <h3 style={{ fontSize: 16, fontWeight: 700, color: '#111827', marginBottom: 6 }}>All caught up</h3>
        <p style={{ fontSize: 13, color: '#9CA3AF', textAlign: 'center', maxWidth: 240 }}>
          No pending recommendations. VICI will suggest tasks and habits here as it works.
        </p>
      </div>
    );
  }

  const tasks = recs.filter((r: Task) => r.task_type === 'TASK');
  const habits = recs.filter((r: Task) => r.task_type === 'HABIT');

  return (
    <div>
      <p style={{ fontSize: 13, color: '#6B7280', marginBottom: 16, lineHeight: 1.5 }}>
        VICI suggested these based on your goals. Accept to add them to your plan, or dismiss to skip.
      </p>
      <RecGroup items={habits} label="Habit Suggestions" icon="🔄" onAccept={accept} onReject={reject} accepting={accepting} rejecting={rejecting} />
      <RecGroup items={tasks} label="Task Suggestions" icon="✓" onAccept={accept} onReject={reject} accepting={accepting} rejecting={rejecting} />
    </div>
  );
}

// ── Documents view ────────────────────────────────────────────────────────────

function DocumentsView() {
  const [expanded, setExpanded] = useState<string | null>(null);
  const { data, isLoading } = useQuery({
    queryKey: ['documents'],
    queryFn: () => getDocuments(50),
    staleTime: 60_000,
  });

  const docs = data?.documents ?? [];

  if (isLoading) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {[1, 2, 3].map((i) => <div key={i} className="skeleton" style={{ height: 60 }} />)}
      </div>
    );
  }

  if (docs.length === 0) {
    return (
      <div className="empty-state">
        <p style={{ fontSize: 13, color: '#9CA3AF' }}>No documents yet — they appear here when the agent creates one.</p>
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      {docs.map((doc: AgentDocument) => (
        <div key={doc.artifact_id} style={{ background: '#fff', borderRadius: 14, border: '1px solid rgba(0,0,0,0.08)', overflow: 'hidden' }}>
          <button
            onClick={() => setExpanded(expanded === doc.artifact_id ? null : doc.artifact_id)}
            style={{ width: '100%', display: 'flex', alignItems: 'flex-start', gap: 10, padding: '14px 16px', background: 'none', border: 'none', cursor: 'pointer', textAlign: 'left' }}
          >
            <span style={{ fontSize: 18, flexShrink: 0, marginTop: 1 }}>📄</span>
            <div style={{ flex: 1, minWidth: 0 }}>
              <p style={{ fontSize: 14, fontWeight: 700, color: '#111827', margin: 0, lineHeight: 1.3 }}>{doc.title}</p>
              <p style={{ fontSize: 11, color: '#9CA3AF', margin: '3px 0 0' }}>
                {doc.doc_type !== 'other' ? `${doc.doc_type} · ` : ''}{new Date(doc.created_at).toLocaleString()}
              </p>
            </div>
            <span style={{ color: '#9CA3AF', fontSize: 16, flexShrink: 0 }}>{expanded === doc.artifact_id ? '▲' : '▼'}</span>
          </button>
          {expanded === doc.artifact_id && (
            <div style={{ borderTop: '1px solid rgba(0,0,0,0.06)', padding: '14px 16px', maxHeight: 500, overflowY: 'auto' }}>
              <MarkdownContent content={doc.content} />
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

// ── Helpers shared between views ──────────────────────────────────────────────

/** Group sessions by calendar date (YYYY-MM-DD), newest date first */
function groupByDate(sessions: AgentSession[]): Array<{ date: string; label: string; items: AgentSession[] }> {
  const map = new Map<string, AgentSession[]>();
  for (const s of sessions) {
    const d = s.created_at.slice(0, 10);
    if (!map.has(d)) map.set(d, []);
    map.get(d)!.push(s);
  }
  const today = new Date().toISOString().slice(0, 10);
  const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  return Array.from(map.entries())
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([date, items]) => ({
      date,
      label: date === today ? 'Today' : date === yesterday ? 'Yesterday' : new Date(date + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }),
      items,
    }));
}

// ── Goal View ─────────────────────────────────────────────────────────────────
// Filter sessions by goal, displayed grouped by date

function GoalView() {
  const [selectedGoalId, setSelectedGoalId] = useState('');
  const { data: goals } = useQuery({ queryKey: ['goals'], queryFn: getGoals });

  const { data: rawSessions, isLoading } = useQuery({
    queryKey: ['sessions', 'goal', selectedGoalId],
    queryFn: () => getSessions({ goalId: selectedGoalId, limit: 100 }),
    enabled: !!selectedGoalId,
    staleTime: 30_000,
  });

  const sessions = (rawSessions ?? []).map(normalizeSession);
  const grouped = groupByDate(sessions);

  const selectedGoal = (goals ?? []).find((g) => g.id === selectedGoalId);

  return (
    <div>
      {/* Goal selector */}
      <div style={{ marginBottom: 20 }}>
        <select
          value={selectedGoalId}
          onChange={(e) => setSelectedGoalId(e.target.value)}
          className="input-base"
          style={{ fontSize: 13, padding: '10px 12px', width: '100%' }}
        >
          <option value="">Select a goal…</option>
          {(goals ?? []).map((g) => (
            <option key={g.id} value={g.id}>{g.title}</option>
          ))}
        </select>
      </div>

      {!selectedGoalId && (
        <div className="empty-state">
          <p style={{ fontSize: 13, color: '#9CA3AF' }}>Pick a goal above to see all agent actions for it.</p>
        </div>
      )}

      {selectedGoalId && isLoading && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {[1, 2].map((i) => <div key={i} className="skeleton" style={{ height: 76 }} />)}
        </div>
      )}

      {selectedGoalId && !isLoading && sessions.length === 0 && (
        <div className="empty-state">
          <p style={{ fontSize: 13, color: '#9CA3AF' }}>No agent sessions for "{selectedGoal?.title ?? selectedGoalId}" yet.</p>
        </div>
      )}

      {grouped.map(({ date, label, items }) => (
        <div key={date} style={{ marginBottom: 28 }}>
          {/* Date header */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12 }}>
            <span style={{ fontSize: 11, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', color: '#9CA3AF' }}>
              {label}
            </span>
            <div style={{ flex: 1, height: 1, background: 'rgba(0,0,0,0.07)' }} />
            <span style={{ fontSize: 10, color: '#D1D5DB', fontWeight: 500 }}>{items.length} action{items.length !== 1 ? 's' : ''}</span>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {items.map((s) => <SessionCard key={s.id} session={s} />)}
          </div>
        </div>
      ))}
    </div>
  );
}

// ── Day View ──────────────────────────────────────────────────────────────────
// Navigate to any past date and see all sessions from that day

function DayView() {
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const today = new Date().toISOString().slice(0, 10);
  const { data: goals } = useQuery({ queryKey: ['goals'], queryFn: getGoals });

  const { data: rawSessions, isLoading } = useQuery({
    queryKey: ['sessions', 'day', date],
    queryFn: () => getSessions({ date, limit: 100 }),
    staleTime: 60_000,
  });

  const sessions = (rawSessions ?? []).map(normalizeSession);

  function prevDay() {
    const d = new Date(date + 'T12:00:00');
    d.setDate(d.getDate() - 1);
    setDate(d.toISOString().slice(0, 10));
  }

  function nextDay() {
    const d = new Date(date + 'T12:00:00');
    d.setDate(d.getDate() + 1);
    const next = d.toISOString().slice(0, 10);
    if (next <= today) setDate(next);
  }

  const isToday = date === today;
  const dateLabel = isToday
    ? 'Today'
    : new Date(date + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });

  // Group by goal for day view
  const byGoal = new Map<string, { goalId: string; items: AgentSession[] }>();
  for (const s of sessions) {
    const goalId = (s.trigger_data?.goalId as string | undefined) ?? '__none__';
    if (!byGoal.has(goalId)) byGoal.set(goalId, { goalId, items: [] });
    byGoal.get(goalId)!.items.push(s);
  }
  const groups = Array.from(byGoal.values());

  return (
    <div>
      {/* Date navigator */}
      <div style={{
        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        background: '#fff', border: '1px solid rgba(0,0,0,0.08)', borderRadius: 14,
        padding: '10px 16px', marginBottom: 20, boxShadow: '0 1px 3px rgba(0,0,0,0.05)',
      }}>
        <button
          onClick={prevDay}
          style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#6B7280', padding: '4px 8px', borderRadius: 8, display: 'flex', alignItems: 'center' }}
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
            <polyline points="15 18 9 12 15 6" />
          </svg>
        </button>

        <div style={{ textAlign: 'center' }}>
          <p style={{ fontSize: 15, fontWeight: 700, color: '#111827', margin: 0 }}>{dateLabel}</p>
          {!isToday && (
            <button
              onClick={() => setDate(today)}
              style={{ fontSize: 11, color: '#7C3AED', background: 'none', border: 'none', cursor: 'pointer', fontWeight: 600, marginTop: 2, padding: 0 }}
            >
              Back to today
            </button>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          <input
            type="date"
            value={date}
            max={today}
            onChange={(e) => e.target.value && setDate(e.target.value)}
            style={{ opacity: 0, position: 'absolute', pointerEvents: 'none', width: 0 }}
            id="day-picker"
          />
          <button
            onClick={nextDay}
            disabled={isToday}
            style={{ background: 'none', border: 'none', cursor: isToday ? 'not-allowed' : 'pointer', color: isToday ? '#D1D5DB' : '#6B7280', padding: '4px 8px', borderRadius: 8, display: 'flex', alignItems: 'center' }}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
              <polyline points="9 18 15 12 9 6" />
            </svg>
          </button>
        </div>
      </div>

      {isLoading && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {[1, 2].map((i) => <div key={i} className="skeleton" style={{ height: 76 }} />)}
        </div>
      )}

      {!isLoading && sessions.length === 0 && (
        <div className="empty-state">
          <p style={{ fontSize: 13, color: '#9CA3AF' }}>No agent sessions on {isToday ? 'today' : dateLabel}.</p>
        </div>
      )}

      {!isLoading && groups.map(({ goalId, items }) => (
        <div key={goalId} style={{ marginBottom: 24 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10 }}>
            <span style={{
              fontSize: 10, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase',
              color: goalId === '__none__' ? '#9CA3AF' : '#7C3AED',
              background: goalId === '__none__' ? 'rgba(0,0,0,0.04)' : 'rgba(124,58,237,0.08)',
              borderRadius: 8, padding: '2px 8px',
            }}>
              {goalId === '__none__'
                ? 'General'
                : (goals ?? []).find((g) => g.id === goalId)?.title ?? `Goal · ${goalId.slice(0, 8)}…`}
            </span>
            <div style={{ flex: 1, height: 1, background: 'rgba(0,0,0,0.07)' }} />
            <span style={{ fontSize: 10, color: '#D1D5DB', fontWeight: 500 }}>{items.length} session{items.length !== 1 ? 's' : ''}</span>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {items.map((s) => <SessionCard key={s.id} session={s} />)}
          </div>
        </div>
      ))}
    </div>
  );
}

export default function Agent() {
  const [mainTab, setMainTab] = useState<'sessions' | 'recommendations' | 'documents'>('sessions');
  const [sessionsView, setSessionsView] = useState<'all' | 'goal' | 'day'>('all');
  const qc = useQueryClient();
  const { mutate: killAll, isPending: killing } = useMutation({
    mutationFn: cancelAllSessions,
    onSuccess: (res) => void qc.invalidateQueries({ queryKey: ['sessions'] })
      .then(() => alert(`${res.cancelled} session(s) killed`)),
  });

  const { data: rawSessions, isLoading } = useQuery({
    queryKey: ['sessions', 'all'],
    queryFn: () => getSessions({ limit: 50 }),
    enabled: sessionsView === 'all',
    refetchInterval: (query) => {
      const data = query.state.data as AgentSession[] | undefined;
      const hasRunning = data?.some((s) => s.status === 'running' || s.status === 'pending' || s.status === 'suspended' as string);
      return hasRunning ? 5000 : 30_000;
    },
  });

  const { data: recCount } = useQuery({
    queryKey: ['recommendations-count'],
    queryFn: getRecommendationCount,
    refetchInterval: 60_000,
    staleTime: 30_000,
  });

  const sessions = (rawSessions ?? []).map(normalizeSession);

  const needsApproval = sessions.filter((s) => s.status === 'needs_approval');
  const running = sessions.filter((s) => s.status === 'running' || s.status === 'pending');
  const completed = sessions.filter((s) => ['completed', 'failed', 'rejected', 'cancelled'].includes(s.status));

  return (
    <div className="page">
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 20 }}>
        <h1 style={{ fontSize: 26, fontWeight: 800, color: '#111827', letterSpacing: '-0.02em' }}>Agent</h1>
        {(running.length > 0 || needsApproval.length > 0) && (
          <button
            onClick={() => killAll()}
            disabled={killing}
            style={{
              display: 'flex', alignItems: 'center', gap: 6,
              background: 'rgba(239,68,68,0.1)', border: '1px solid rgba(239,68,68,0.3)',
              borderRadius: 10, padding: '7px 14px', cursor: 'pointer',
              fontSize: 12, fontWeight: 700, color: '#EF4444',
            }}
          >
            <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><rect x="4" y="4" width="16" height="16" rx="2"/></svg>
            {killing ? 'Killing...' : 'Kill All'}
          </button>
        )}
      </div>

      <AskVici />
      <BehaviorTester />
      <DailyBriefTester />
      <IntegrationTester />

      {/* Tab bar */}
      <div style={{ display: 'flex', gap: 4, marginBottom: 16, background: 'rgba(0,0,0,0.04)', borderRadius: 12, padding: 4 }}>
        {(['sessions', 'recommendations', 'documents'] as const).map((tab) => (
          <button
            key={tab}
            onClick={() => setMainTab(tab)}
            style={{
              flex: 1, padding: '8px 4px', border: 'none', cursor: 'pointer', borderRadius: 9,
              fontSize: 12, fontWeight: 600,
              background: mainTab === tab ? '#fff' : 'transparent',
              color: mainTab === tab ? '#111827' : '#9CA3AF',
              boxShadow: mainTab === tab ? '0 1px 4px rgba(0,0,0,0.1)' : 'none',
              transition: 'all 0.15s',
              display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 5,
            }}
          >
            {tab === 'sessions' && 'Sessions'}
            {tab === 'documents' && 'Documents'}
            {tab === 'recommendations' && (
              <>
                Inbox
                {(recCount?.count ?? 0) > 0 && (
                  <span style={{
                    background: '#7C3AED', color: '#fff',
                    borderRadius: 20, fontSize: 10, fontWeight: 700,
                    padding: '1px 6px', lineHeight: 1.4,
                  }}>
                    {recCount!.count}
                  </span>
                )}
              </>
            )}
          </button>
        ))}
      </div>

      {mainTab === 'documents' ? (
        <DocumentsView />
      ) : mainTab === 'recommendations' ? (
        <RecommendationsView />
      ) : (
        <>
          {/* Sessions sub-view toggle */}
          <div style={{ display: 'flex', gap: 6, marginBottom: 16 }}>
            {(['all', 'goal', 'day'] as const).map((v) => (
              <button
                key={v}
                onClick={() => setSessionsView(v)}
                style={{
                  padding: '6px 14px', border: 'none', cursor: 'pointer', borderRadius: 20,
                  fontSize: 12, fontWeight: 600,
                  background: sessionsView === v ? '#111827' : 'rgba(0,0,0,0.05)',
                  color: sessionsView === v ? '#fff' : '#6B7280',
                  transition: 'all 0.15s',
                }}
              >
                {v === 'all' && 'All'}
                {v === 'goal' && 'By Goal'}
                {v === 'day' && 'By Day'}
              </button>
            ))}
          </div>

          {sessionsView === 'goal' ? (
            <GoalView />
          ) : sessionsView === 'day' ? (
            <DayView />
          ) : isLoading ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {[1, 2].map((i) => <div key={i} className="skeleton" style={{ height: 76 }} />)}
            </div>
          ) : (
            <>
              <Section title="Needs Approval" sessions={needsApproval} />
              <Section title="Running" sessions={running} />
              <Section title="Completed" sessions={completed} />
              {!sessions?.length && (
                <div className="empty-state">
                  <div className="empty-icon">
                    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#10B981" strokeWidth="2">
                      <rect x="3" y="11" width="18" height="10" rx="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" />
                    </svg>
                  </div>
                  <h3 style={{ fontSize: 16, fontWeight: 700, color: '#111827', marginBottom: 6 }}>No tasks yet</h3>
                  <p style={{ fontSize: 13, color: '#9CA3AF' }}>Use the input above to ask VICI to do something</p>
                </div>
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}
