import { useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { getGoal, completeMilestone, generateWeekTasks, getGoalStats } from '../../api/goals';
import { completeTask } from '../../api/tasks';
import { getGoalVelocity } from '../../api/velocity';
import type { GenerateWeekResult, GoalStats } from '../../api/goals';
import type { GoalPhase } from '../../types/goal';

const domainStyle: Record<string, { bg: string; color: string }> = {
  ENGINEERING: { bg: 'rgba(59,130,246,0.1)', color: '#2563EB' },
  FITNESS: { bg: 'rgba(16,185,129,0.1)', color: '#059669' },
  LEARNING: { bg: 'rgba(245,158,11,0.1)', color: '#D97706' },
  ENTREPRENEURSHIP: { bg: 'rgba(249,115,22,0.1)', color: '#EA580C' },
  CAREER: { bg: 'rgba(139,92,246,0.1)', color: '#7C3AED' },
  FINANCE: { bg: 'rgba(5,150,105,0.1)', color: '#059669' },
  CREATIVE: { bg: 'rgba(236,72,153,0.1)', color: '#DB2777' },
  EXAM_PREP: { bg: 'rgba(245,158,11,0.1)', color: '#B45309' },
  ACADEMIA: { bg: 'rgba(99,102,241,0.1)', color: '#4F46E5' },
  PRODUCTIVITY: { bg: 'rgba(20,184,166,0.1)', color: '#0D9488' },
  OTHER: { bg: 'rgba(107,114,128,0.1)', color: '#6B7280' },
};

function StatCard({ label, value, sub, color = '#111827' }: { label: string; value: string | number; sub?: string; color?: string }) {
  return (
    <div style={{ background: '#FAFAFA', border: '1px solid rgba(0,0,0,0.06)', borderRadius: 12, padding: '10px 14px', flex: 1 }}>
      <p style={{ fontSize: 11, color: '#9CA3AF', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: 4 }}>{label}</p>
      <p style={{ fontSize: 22, fontWeight: 800, color, lineHeight: 1 }}>{value}</p>
      {sub && <p style={{ fontSize: 11, color: '#9CA3AF', marginTop: 3 }}>{sub}</p>}
    </div>
  );
}

function WeekProgressRing({ pct, size = 72 }: { pct: number; size?: number }) {
  const r = (size - 8) / 2;
  const circ = 2 * Math.PI * r;
  const fill = circ * (pct / 100);
  return (
    <svg width={size} height={size} style={{ transform: 'rotate(-90deg)' }}>
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#E5E7EB" strokeWidth={8} />
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#7C3AED" strokeWidth={8}
        strokeDasharray={`${fill} ${circ}`} strokeLinecap="round"
        style={{ transition: 'stroke-dasharray 0.4s ease' }}
      />
    </svg>
  );
}

function WeekTaskRow({
  task, onComplete,
}: {
  task: GoalStats['week_tasks'][0];
  onComplete: (id: string) => void;
}) {
  const done = task.status === 'DONE';
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 0',
      borderBottom: '1px solid rgba(0,0,0,0.04)', opacity: done ? 0.6 : 1 }}>
      <button
        onClick={() => !done && onComplete(task.task_id)}
        disabled={done}
        style={{
          width: 20, height: 20, borderRadius: '50%', flexShrink: 0,
          border: done ? 'none' : '2px solid #D1D5DB',
          background: done ? '#10B981' : 'transparent',
          cursor: done ? 'default' : 'pointer',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
        }}
      >
        {done && <svg width="10" height="10" viewBox="0 0 10 10"><polyline points="1.5,5 4,7.5 8.5,2.5" stroke="white" strokeWidth="1.8" fill="none" /></svg>}
      </button>
      <span style={{ fontSize: 13, color: done ? '#9CA3AF' : '#374151', textDecoration: done ? 'line-through' : 'none', flex: 1, lineHeight: 1.35 }}>
        {task.title}
      </span>
      {task.task_type === 'HABIT' && (
        <span style={{ fontSize: 10, fontWeight: 700, color: '#7C3AED', background: 'rgba(124,58,237,0.08)', padding: '2px 6px', borderRadius: 6 }}>HABIT</span>
      )}
    </div>
  );
}

function PhaseAccordion({ phase, goalId }: { phase: GoalPhase; goalId: string }) {
  const [expanded, setExpanded] = useState(phase.status === 'in_progress');
  const qc = useQueryClient();

  const { mutate: complete, isPending } = useMutation({
    mutationFn: (milestoneId: string) => completeMilestone(goalId, milestoneId),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['goal', goalId] });
      void qc.invalidateQueries({ queryKey: ['goal-stats', goalId] });
    },
  });

  const completedCount = phase.milestones.filter((m) => m.status === 'completed').length;
  const totalCount = phase.milestones.length;
  const phasePct = totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;

  const phaseStatusColor: Record<string, string> = {
    completed: '#10B981',
    in_progress: '#7C3AED',
    pending: '#9CA3AF',
  };
  const statusColor = phaseStatusColor[phase.status] ?? '#9CA3AF';

  return (
    <div style={{ border: '1px solid rgba(0,0,0,0.08)', borderRadius: 14, overflow: 'hidden', marginBottom: 10 }}>
      <button
        onClick={() => setExpanded(!expanded)}
        style={{
          width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          padding: '12px 14px', background: expanded ? '#FAFAFA' : '#FFFFFF',
          border: 'none', cursor: 'pointer', textAlign: 'left',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flex: 1, minWidth: 0 }}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke={statusColor} strokeWidth="2.5"
            style={{ flexShrink: 0, transform: expanded ? 'rotate(90deg)' : 'none', transition: 'transform 0.2s' }}>
            <polyline points="9 18 15 12 9 6" />
          </svg>
          <span style={{ fontSize: 13, fontWeight: 700, color: '#111827' }}>Phase {phase.phase_number}</span>
          {phase.title && <span style={{ fontSize: 13, color: '#6B7280', overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis' }}>· {phase.title}</span>}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
          <span style={{ fontSize: 11, color: '#9CA3AF' }}>{completedCount}/{totalCount}</span>
          <span style={{ fontSize: 10, fontWeight: 700, padding: '2px 8px', borderRadius: 8, background: statusColor + '15', color: statusColor }}>
            {phasePct}%
          </span>
        </div>
      </button>

      {expanded && (
        <div>
          <div style={{ padding: '0 14px 2px', background: '#FAFAFA' }}>
            <div className="progress-bar" style={{ height: 3 }}>
              <div className="progress-bar-fill" style={{ width: `${phasePct}%` }} />
            </div>
          </div>
          <div style={{ borderTop: '1px solid rgba(0,0,0,0.06)', background: '#FFFFFF' }}>
            {phase.milestones.map((m, idx) => {
              const done = m.status === 'completed';
              return (
                <div key={m.id} style={{
                  display: 'flex', alignItems: 'flex-start', gap: 12,
                  padding: '10px 14px',
                  borderBottom: idx < phase.milestones.length - 1 ? '1px solid rgba(0,0,0,0.04)' : 'none',
                  opacity: done ? 0.7 : 1,
                }}>
                  <button
                    onClick={() => !done && complete(m.id)}
                    disabled={isPending || done}
                    style={{
                      width: 20, height: 20, borderRadius: '50%', flexShrink: 0, marginTop: 1,
                      border: done ? 'none' : '2px solid #D1D5DB',
                      background: done ? '#10B981' : 'transparent',
                      cursor: done ? 'default' : 'pointer',
                      display: 'flex', alignItems: 'center', justifyContent: 'center',
                    }}
                  >
                    {done && <svg width="10" height="10" viewBox="0 0 10 10"><polyline points="1.5,5 4,7.5 8.5,2.5" stroke="white" strokeWidth="1.8" fill="none" /></svg>}
                  </button>
                  <div style={{ flex: 1 }}>
                    <p style={{ fontSize: 13, color: done ? '#9CA3AF' : '#374151', textDecoration: done ? 'line-through' : 'none', lineHeight: 1.4 }}>
                      {m.title}
                    </p>
                    {m.effort_score != null && !done && (
                      <div style={{ display: 'flex', gap: 2, marginTop: 4 }}>
                        {Array.from({ length: 5 }).map((_, i) => (
                          <div key={i} style={{ width: 7, height: 7, borderRadius: '50%', background: i < m.effort_score ? '#F59E0B' : '#E5E7EB' }} />
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
            {phase.milestones.length === 0 && (
              <p style={{ fontSize: 12, color: '#9CA3AF', fontStyle: 'italic', padding: '10px 14px' }}>No milestones</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

type TabId = 'dashboard' | 'phases';

export default function GoalDetail() {
  const { goalId } = useParams<{ goalId: string }>();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [tab, setTab] = useState<TabId>('dashboard');
  const [genResult, setGenResult] = useState<GenerateWeekResult | null>(null);

  const { data: goal, isLoading } = useQuery({
    queryKey: ['goal', goalId],
    queryFn: () => getGoal(goalId!),
    enabled: !!goalId,
  });

  const { data: stats, isLoading: statsLoading } = useQuery({
    queryKey: ['goal-stats', goalId],
    queryFn: () => getGoalStats(goalId!),
    enabled: !!goalId,
    refetchInterval: 30000,
  });

  const { data: velocity } = useQuery({
    queryKey: ['goal-velocity', goalId],
    queryFn: () => getGoalVelocity(goalId!),
    enabled: !!goalId,
    staleTime: 300_000, // refresh every 5min
  });

  // Compute next Monday's date string for "generate next week" button
  const nextWeekStart = (() => {
    const d = new Date();
    const day = d.getUTCDay();
    const diff = day === 0 ? 1 : 8 - day; // days until next Monday
    d.setUTCDate(d.getUTCDate() + diff);
    return d.toISOString().slice(0, 10);
  })();

  const thisWeekDone = stats
    ? stats.week_tasks_total > 0 && stats.week_tasks_done === stats.week_tasks_total
    : false;

  const { mutate: genTasks, isPending: genPending } = useMutation({
    mutationFn: (weekStart?: string) => generateWeekTasks(goalId!, weekStart),
    onSuccess: (result) => {
      setGenResult(result);
      void qc.invalidateQueries({ queryKey: ['tasks'] });
      void qc.invalidateQueries({ queryKey: ['goal-stats', goalId] });
    },
  });

  const { mutate: doneTask } = useMutation({
    mutationFn: (taskId: string) => completeTask(taskId),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['goal-stats', goalId] });
      void qc.invalidateQueries({ queryKey: ['tasks'] });
    },
  });

  if (isLoading) {
    return (
      <div style={{ padding: 16 }}>
        <div className="skeleton" style={{ height: 24, width: 80, marginBottom: 16 }} />
        <div className="skeleton" style={{ height: 140, marginBottom: 12 }} />
        <div className="skeleton" style={{ height: 60 }} />
      </div>
    );
  }

  if (!goal) {
    return (
      <div style={{ padding: 16 }}>
        <button onClick={() => navigate(-1)} style={{ fontSize: 13, color: '#6B7280', background: 'none', border: 'none', cursor: 'pointer', marginBottom: 16 }}>
          ← Back
        </button>
        <p style={{ fontSize: 14, color: '#9CA3AF' }}>Goal not found</p>
      </div>
    );
  }

  const ds = domainStyle[goal.domain] ?? domainStyle.OTHER;
  const overallPct = stats?.milestones_pct ?? 0;
  const weekPct = stats?.week_completion_pct ?? 0;

  // Days to deadline
  let daysLeft: number | null = null;
  let onTrack: 'ahead' | 'on_track' | 'behind' | null = null;
  if (goal.target_date) {
    daysLeft = Math.ceil((new Date(goal.target_date).getTime() - Date.now()) / 86400000);
    if (stats) {
      const expectedPct = daysLeft < 0 ? 100 : Math.max(0, Math.min(100, 100 - (daysLeft / 365) * 100));
      onTrack = overallPct >= expectedPct + 10 ? 'ahead' : overallPct < expectedPct - 15 ? 'behind' : 'on_track';
    }
  }

  const onTrackStyle = {
    ahead: { color: '#059669', bg: 'rgba(16,185,129,0.08)', label: 'Ahead' },
    on_track: { color: '#D97706', bg: 'rgba(245,158,11,0.08)', label: 'On Track' },
    behind: { color: '#DC2626', bg: 'rgba(239,68,68,0.08)', label: 'Behind' },
  };

  return (
    <div style={{ padding: '16px 16px 80px' }}>
      {/* Back */}
      <button
        onClick={() => navigate(-1)}
        style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 500, color: '#6B7280', background: 'none', border: 'none', cursor: 'pointer', marginBottom: 14, padding: 0 }}
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="15 18 9 12 15 6" /></svg>
        Back
      </button>

      {/* Goal header */}
      <div className="card" style={{ marginBottom: 14 }}>
        <div style={{ display: 'flex', gap: 8, marginBottom: 8 }}>
          <span style={{ fontSize: 10, fontWeight: 700, padding: '3px 8px', borderRadius: 8, background: ds.bg, color: ds.color }}>{goal.domain}</span>
          {onTrack && (
            <span style={{ fontSize: 10, fontWeight: 700, padding: '3px 8px', borderRadius: 8, background: onTrackStyle[onTrack].bg, color: onTrackStyle[onTrack].color }}>
              {onTrackStyle[onTrack].label}
            </span>
          )}
        </div>
        <h1 style={{ fontSize: 19, fontWeight: 800, color: '#111827', lineHeight: 1.25, letterSpacing: '-0.01em', marginBottom: 10 }}>{goal.title}</h1>

        {/* Stats row */}
        <div style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
          <StatCard label="Overall" value={`${overallPct}%`} sub={`${stats?.milestones_done ?? 0}/${stats?.milestones_total ?? 0} milestones`} color="#7C3AED" />
          <StatCard label="Streak" value={stats?.streak_days ?? 0} sub="days in a row" color={stats?.streak_days ? '#F59E0B' : '#9CA3AF'} />
          {daysLeft != null && (
            <StatCard label="Deadline" value={daysLeft > 0 ? `${daysLeft}d` : 'Past'} sub={goal.target_date ? new Date(goal.target_date).toLocaleDateString('en-US', { month: 'short', year: 'numeric' }) : ''} color={daysLeft < 30 ? '#DC2626' : '#374151'} />
          )}
        </div>

        {/* Overall progress bar */}
        <div className="progress-bar">
          <div className="progress-bar-fill" style={{ width: `${overallPct}%` }} />
        </div>
        {stats?.overdue_milestones ? (
          <p style={{ fontSize: 11, color: '#DC2626', marginTop: 6 }}>
            ⚠ {stats.overdue_milestones} overdue milestone{stats.overdue_milestones > 1 ? 's' : ''}
          </p>
        ) : null}
      </div>

      {/* Tab switcher */}
      <div style={{ display: 'flex', background: '#F3F4F6', borderRadius: 10, padding: 3, marginBottom: 14 }}>
        {(['dashboard', 'phases'] as TabId[]).map((t) => (
          <button key={t} onClick={() => setTab(t)} style={{
            flex: 1, padding: '7px 0', fontSize: 13, fontWeight: tab === t ? 700 : 500,
            color: tab === t ? '#111827' : '#6B7280',
            background: tab === t ? '#FFFFFF' : 'transparent',
            border: 'none', borderRadius: 8, cursor: 'pointer',
            boxShadow: tab === t ? '0 1px 3px rgba(0,0,0,0.08)' : 'none',
            transition: 'all 0.15s',
          }}>
            {t === 'dashboard' ? 'This Week' : 'All Phases'}
          </button>
        ))}
      </div>

      {tab === 'dashboard' && (
        <div>
          {/* This week progress */}
          <div className="card" style={{ marginBottom: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
              <div>
                <p style={{ fontSize: 13, fontWeight: 700, color: '#111827' }}>This Week</p>
                <p style={{ fontSize: 12, color: '#6B7280', marginTop: 2 }}>
                  {stats?.week_tasks_done ?? 0}/{stats?.week_tasks_total ?? 0} tasks complete
                  {stats?.current_week_milestones ? ` · ${stats.current_week_milestones} milestone${stats.current_week_milestones > 1 ? 's' : ''} due` : ''}
                </p>
              </div>
              <div style={{ position: 'relative', width: 72, height: 72 }}>
                <WeekProgressRing pct={weekPct} />
                <span style={{ position: 'absolute', top: '50%', left: '50%', transform: 'translate(-50%,-50%)', fontSize: 14, fontWeight: 800, color: '#111827' }}>
                  {weekPct}%
                </span>
              </div>
            </div>

            {/* Week tasks */}
            {!statsLoading && stats && stats.week_tasks.length > 0 ? (
              <div>
                {stats.week_tasks.map((t) => (
                  <WeekTaskRow key={t.task_id} task={t} onComplete={(id) => doneTask(id)} />
                ))}
              </div>
            ) : statsLoading ? (
              <div className="skeleton" style={{ height: 40 }} />
            ) : (
              <p style={{ fontSize: 13, color: '#9CA3AF', fontStyle: 'italic', paddingTop: 4 }}>No tasks generated yet for this week.</p>
            )}
          </div>

          {/* Generate button — adapts based on week completion */}
          <div style={{ display: 'flex', gap: 8, marginBottom: 8 }}>
            {!thisWeekDone && (
              <button
                onClick={() => { setGenResult(null); genTasks(undefined); }}
                disabled={genPending}
                className="btn-accent"
                style={{ flex: 1, textAlign: 'center', padding: '12px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8 }}
              >
                {genPending && (
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" style={{ animation: 'spin 1s linear infinite' }}>
                    <path d="M21 12a9 9 0 1 1-6.219-8.56" />
                  </svg>
                )}
                {genPending ? 'Generating...' : stats?.week_tasks_total ? 'Regenerate This Week' : "Generate This Week's Tasks"}
              </button>
            )}
            {thisWeekDone && (
              <button
                onClick={() => { setGenResult(null); genTasks(nextWeekStart); }}
                disabled={genPending}
                className="btn-accent"
                style={{ flex: 1, textAlign: 'center', padding: '12px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, background: 'linear-gradient(135deg,#059669,#047857)' }}
              >
                {genPending && (
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" style={{ animation: 'spin 1s linear infinite' }}>
                    <path d="M21 12a9 9 0 1 1-6.219-8.56" />
                  </svg>
                )}
                {genPending ? 'Generating...' : '✓ Week Done — Generate Next Week'}
              </button>
            )}
          </div>
          {genResult && !genPending && (
            <p style={{ fontSize: 12, textAlign: 'center', marginBottom: 12, color: genResult.generated.length > 0 ? '#059669' : '#D97706' }}>
              {genResult.generated.length > 0
                ? `✓ ${genResult.generated.length} task${genResult.generated.length !== 1 ? 's' : ''} generated`
                : 'No milestones scheduled for this period yet'}
            </p>
          )}

          {/* Velocity panel */}
          {velocity && velocity.confidencePercent >= 30 && (
            <div className="card" style={{ marginBottom: 12 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
                <p style={{ fontSize: 12, fontWeight: 700, color: '#374151' }}>Velocity</p>
                <span style={{
                  fontSize: 10, fontWeight: 700, padding: '2px 8px', borderRadius: 8,
                  background: velocity.isOnTrack ? 'rgba(16,185,129,0.1)' : 'rgba(239,68,68,0.1)',
                  color: velocity.isOnTrack ? '#059669' : '#DC2626',
                }}>
                  {velocity.isOnTrack
                    ? velocity.daysAheadOrBehind > 0 ? `${velocity.daysAheadOrBehind.toFixed(1)}d ahead` : 'On track'
                    : `${Math.abs(velocity.daysAheadOrBehind).toFixed(1)}d behind`}
                </span>
              </div>

              {/* Pace bar: actual vs scheduled */}
              <div style={{ marginBottom: 8 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
                  <span style={{ fontSize: 11, color: '#9CA3AF' }}>Actual pace</span>
                  <span style={{ fontSize: 11, fontWeight: 600, color: '#374151' }}>
                    {velocity.actualMilestonesPerWeek.toFixed(2)}/wk
                  </span>
                </div>
                <div style={{ height: 6, background: '#E5E7EB', borderRadius: 3, overflow: 'hidden' }}>
                  <div style={{
                    height: '100%', borderRadius: 3,
                    background: velocity.isOnTrack ? '#10B981' : '#EF4444',
                    width: `${Math.min(100, (velocity.actualMilestonesPerWeek / Math.max(0.01, velocity.scheduledMilestonesPerWeek)) * 100)}%`,
                    transition: 'width 0.4s ease',
                  }} />
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 2 }}>
                  <span style={{ fontSize: 10, color: '#9CA3AF' }}>Target: {velocity.scheduledMilestonesPerWeek.toFixed(2)}/wk</span>
                  <span style={{ fontSize: 10, color: '#9CA3AF' }}>{velocity.confidencePercent}% confidence</span>
                </div>
              </div>

              {!velocity.deadlineViable && (
                <div style={{ background: 'rgba(239,68,68,0.06)', border: '1px solid rgba(239,68,68,0.15)', borderRadius: 8, padding: '7px 10px', fontSize: 12, color: '#DC2626' }}>
                  At current pace, needs {velocity.weeksNeededAtCurrentPace.toFixed(1)}w but only {velocity.weeksRemaining.toFixed(1)}w remain.
                </div>
              )}
            </div>
          )}

          {/* Agent activity */}
          {stats && stats.agent_tasks_this_week > 0 && (
            <div className="card" style={{ marginBottom: 12 }}>
              <p style={{ fontSize: 12, fontWeight: 700, color: '#7C3AED', marginBottom: 8 }}>
                ✦ VICI worked on {stats.agent_tasks_this_week} task{stats.agent_tasks_this_week > 1 ? 's' : ''} this week
              </p>
              {stats.agent_sessions.slice(0, 3).map((s) => (
                <div key={s.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 0', borderBottom: '1px solid rgba(0,0,0,0.04)' }}>
                  <div style={{ width: 6, height: 6, borderRadius: '50%', background: s.status === 'completed' ? '#10B981' : '#F59E0B', flexShrink: 0 }} />
                  <p style={{ fontSize: 12, color: '#374151', flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {s.title ?? 'Agent task'}
                  </p>
                  <span style={{ fontSize: 11, color: '#9CA3AF', flexShrink: 0 }}>
                    {new Date(s.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'phases' && (
        <div>
          {(goal.phases ?? []).map((phase) => (
            <PhaseAccordion key={phase.phase_number} phase={phase} goalId={goal.id} />
          ))}
          {(!goal.phases || goal.phases.length === 0) && (
            <p style={{ fontSize: 13, color: '#9CA3AF', fontStyle: 'italic' }}>No phases yet — the AI is still building your plan.</p>
          )}
        </div>
      )}

      <style>{`@keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }`}</style>
    </div>
  );
}
