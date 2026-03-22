import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { useAuthStore } from '../store/auth';
import { getHome } from '../api/home';
import { getGrowthHistory } from '../api/analytics';
import type { HomeCard, GrowthScore } from '../types/home';

function getGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

// Mini sparkline SVG
function Sparkline({ data }: { data: GrowthScore[] }) {
  if (data.length < 2) return null;
  const scores = data.map((d) => d.score);
  const min = Math.min(...scores);
  const max = Math.max(...scores);
  const range = Math.max(max - min, 1);
  const W = 80;
  const H = 28;
  const pts = scores
    .map((s, i) => {
      const x = (i / (scores.length - 1)) * W;
      const y = H - ((s - min) / range) * (H - 4) - 2;
      return `${x},${y}`;
    })
    .join(' ');
  return (
    <svg width={W} height={H} style={{ overflow: 'visible' }}>
      <polyline
        points={pts}
        fill="none"
        stroke="var(--accent)"
        strokeWidth="2"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      {/* Last point dot */}
      {(() => {
        const last = scores[scores.length - 1];
        const x = W;
        const y = H - ((last - min) / range) * (H - 4) - 2;
        return <circle cx={x} cy={y} r="3" fill="var(--accent)" />;
      })()}
    </svg>
  );
}

function GrowthCard({ score, history }: { score: number; history: GrowthScore[] }) {
  const trend = history.length >= 2
    ? score - history[history.length - 2].score
    : 0;
  const trendStr = trend > 0 ? `+${trend.toFixed(0)}` : trend.toFixed(0);
  const trendColor = trend >= 0 ? '#10B981' : '#EF4444';

  return (
    <div className="card" style={{ marginBottom: 16 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <div>
          <p style={{ fontSize: 11, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', color: '#9CA3AF', marginBottom: 4 }}>
            Growth Score
          </p>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
            <span style={{ fontSize: 38, fontWeight: 800, color: '#10B981', fontFamily: 'var(--font-mono)', lineHeight: 1 }}>
              {score}
            </span>
            <span style={{ fontSize: 13, fontWeight: 600, color: trendColor }}>
              {trendStr} today
            </span>
          </div>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 4 }}>
          <Sparkline data={history} />
          <span style={{ fontSize: 10, color: '#9CA3AF', fontWeight: 500 }}>7-day trend</span>
        </div>
      </div>
    </div>
  );
}

// ── Card renderers ───────────────────────────────────────────────────────────

function GoalProgressCard({ card }: { card: HomeCard }) {
  const navigate = useNavigate();
  const d = card.data;
  if (!d.goal_id) return null;
  const pct = Math.round(d.progress ?? 0);

  return (
    <div className="card">
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: 12 }}>
        <div style={{ flex: 1, minWidth: 0, marginRight: 10 }}>
          <p style={{ fontSize: 10, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', color: '#9CA3AF', marginBottom: 3 }}>
            Goal Progress
          </p>
          <p style={{ fontSize: 15, fontWeight: 700, color: '#111827', overflow: 'hidden', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical' }}>
            {d.title}
          </p>
        </div>
        {d.domain && (
          <span style={{ fontSize: 10, fontWeight: 700, padding: '3px 8px', borderRadius: 8, background: 'rgba(16,185,129,0.1)', color: '#059669', whiteSpace: 'nowrap', flexShrink: 0 }}>
            {d.domain}
          </span>
        )}
      </div>
      <div className="progress-bar" style={{ marginBottom: 6 }}>
        <div className="progress-bar-fill" style={{ width: `${pct}%` }} />
      </div>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <span style={{ fontSize: 12, color: '#6B7280' }}>{pct}% complete</span>
        <button
          onClick={() => navigate(`/work/goals/${d.goal_id}`)}
          style={{ fontSize: 12, fontWeight: 600, color: '#10B981', background: 'none', border: 'none', cursor: 'pointer', padding: 0 }}
        >
          View →
        </button>
      </div>
    </div>
  );
}

function FocusTaskCard({ card }: { card: HomeCard }) {
  const d = card.data;
  if (!d.task_id) return null;

  const energyBg: Record<string, string> = {
    high: 'rgba(124,58,237,0.1)', medium: 'rgba(59,130,246,0.1)', low: 'rgba(16,185,129,0.1)',
  };
  const energyColor: Record<string, string> = {
    high: '#7C3AED', medium: '#3B82F6', low: '#10B981',
  };
  const bg = d.energy_level ? (energyBg[d.energy_level] ?? 'rgba(0,0,0,0.05)') : undefined;
  const clr = d.energy_level ? (energyColor[d.energy_level] ?? '#6B7280') : undefined;

  return (
    <div className="card" style={{ borderLeft: '3px solid #F59E0B' }}>
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
        <div style={{ width: 36, height: 36, borderRadius: 10, background: 'rgba(245,158,11,0.1)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#F59E0B" strokeWidth="2.5"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <p style={{ fontSize: 10, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', color: '#9CA3AF', marginBottom: 2 }}>
            Focus Task
          </p>
          <p style={{ fontSize: 14, fontWeight: 600, color: '#111827', overflow: 'hidden', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', marginBottom: 2 }}>
            {d.title}
          </p>
          {(d.more_count ?? 0) > 0 && (
            <p style={{ fontSize: 11, color: '#9CA3AF' }}>+{d.more_count} more tasks today</p>
          )}
        </div>
      </div>
      {d.energy_level && (
        <div style={{ marginTop: 10, display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{ fontSize: 11, fontWeight: 600, padding: '3px 8px', borderRadius: 8, background: bg, color: clr }}>
            {d.energy_level} energy
          </span>
        </div>
      )}
    </div>
  );
}

function AgentCard({ card }: { card: HomeCard }) {
  const navigate = useNavigate();
  const d = card.data;
  const configs = {
    agent_approval: { label: 'Needs Approval', dot: '#F59E0B', btn: 'Review Now' },
    agent_running: { label: 'VICI is Working', dot: '#3B82F6', btn: 'View Progress' },
    agent_completed: { label: 'Task Complete', dot: '#10B981', btn: 'View Result' },
  };
  const cfg = configs[card.type as keyof typeof configs];
  if (!cfg) return null;

  return (
    <div className="card">
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
        <span style={{ width: 8, height: 8, borderRadius: '50%', background: cfg.dot, display: 'inline-block', flexShrink: 0 }} />
        <span style={{ fontSize: 11, fontWeight: 700, color: cfg.dot, textTransform: 'uppercase', letterSpacing: '0.06em' }}>
          {cfg.label}
        </span>
      </div>
      <p style={{ fontSize: 14, color: '#374151', marginBottom: 12, overflow: 'hidden', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical' }}>
        {(d.intent as string | undefined) ?? 'Agent task in progress'}
      </p>
      <button
        onClick={() => navigate('/agent')}
        className="btn-accent"
        style={{ width: '100%', textAlign: 'center' }}
      >
        {cfg.btn}
      </button>
    </div>
  );
}

function DeadlineCard({ card }: { card: HomeCard }) {
  const navigate = useNavigate();
  const d = card.data;
  if (!d.goal_id) return null;
  const days = d.days_left ?? 0;
  const urgent = days <= 3;
  const color = urgent ? '#EF4444' : '#F59E0B';
  const bg = urgent ? 'rgba(239,68,68,0.06)' : 'rgba(245,158,11,0.06)';

  return (
    <div className="card" style={{ borderLeft: `3px solid ${color}`, background: bg }}>
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
        <div style={{ width: 36, height: 36, borderRadius: 10, background: 'rgba(255,255,255,0.8)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2.5"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <p style={{ fontSize: 11, fontWeight: 700, color, marginBottom: 2 }}>
            {days <= 0 ? 'Overdue' : days === 1 ? 'Due Tomorrow' : `${days} days left`}
          </p>
          <p style={{ fontSize: 14, fontWeight: 600, color: '#111827', overflow: 'hidden', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical' }}>
            {d.title}
          </p>
          <p style={{ fontSize: 11, color: '#6B7280', marginTop: 2 }}>{d.progress ?? 0}% complete</p>
        </div>
      </div>
      <button
        onClick={() => navigate(`/work/goals/${d.goal_id}`)}
        style={{ marginTop: 12, width: '100%', padding: '8px', fontSize: 13, fontWeight: 600, color, background: 'rgba(255,255,255,0.8)', border: `1px solid rgba(${urgent ? '239,68,68' : '245,158,11'},0.2)`, borderRadius: 10, cursor: 'pointer', transition: 'background 0.15s' }}
      >
        View Goal
      </button>
    </div>
  );
}

function MilestoneCard({ card }: { card: HomeCard }) {
  return (
    <div className="card" style={{ borderLeft: '3px solid #10B981', background: 'rgba(16,185,129,0.04)' }}>
      <p style={{ fontSize: 10, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', color: '#10B981', marginBottom: 4 }}>
        Milestone Achieved
      </p>
      <p style={{ fontSize: 14, fontWeight: 600, color: '#111827' }}>
        {card.data.milestone_title as string | undefined}
      </p>
    </div>
  );
}

function MilestoneSlippingCard({ card }: { card: HomeCard }) {
  const navigate = useNavigate();
  const d = card.data;
  const days = d.days_overdue ?? 0;
  const urgent = days >= 7;
  const color = urgent ? '#EF4444' : '#F59E0B';

  return (
    <div className="card" style={{ borderLeft: `3px solid ${color}`, background: urgent ? 'rgba(239,68,68,0.04)' : 'rgba(245,158,11,0.04)' }}>
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
        <div style={{ width: 36, height: 36, borderRadius: 10, background: 'rgba(255,255,255,0.8)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2.5">
            <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>
          </svg>
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <p style={{ fontSize: 11, fontWeight: 700, color, marginBottom: 2 }}>
            Milestone Slipping — {days === 0 ? 'due today' : `${days}d overdue`}
          </p>
          <p style={{ fontSize: 14, fontWeight: 600, color: '#111827', overflow: 'hidden', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical' }}>
            {d.milestone_title ?? d.title}
          </p>
          {d.goal_title && (
            <p style={{ fontSize: 11, color: '#9CA3AF', marginTop: 2 }}>Goal: {d.goal_title}</p>
          )}
        </div>
      </div>
      {d.goal_id && (
        <button
          onClick={() => navigate(`/work/goals/${d.goal_id}`)}
          style={{ marginTop: 12, width: '100%', padding: '8px', fontSize: 13, fontWeight: 600, color, background: 'rgba(255,255,255,0.8)', border: `1px solid rgba(${urgent ? '239,68,68' : '245,158,11'},0.2)`, borderRadius: 10, cursor: 'pointer' }}
        >
          View Goal
        </button>
      )}
    </div>
  );
}

function CardRenderer({ card }: { card: HomeCard }) {
  switch (card.type) {
    case 'goal_progress': return <GoalProgressCard card={card} />;
    case 'focus_task': return <FocusTaskCard card={card} />;
    case 'agent_approval':
    case 'agent_running':
    case 'agent_completed': return <AgentCard card={card} />;
    case 'deadline_warning': return <DeadlineCard card={card} />;
    case 'milestone_completed': return <MilestoneCard card={card} />;
    case 'milestone_slipping': return <MilestoneSlippingCard card={card} />;
    default: return null;
  }
}

function SkeletonCard() {
  return <div className="skeleton" style={{ height: 88, marginBottom: 10 }} />;
}

export default function Home() {
  const user = useAuthStore((s) => s.user);
  const firstName = user?.name?.split(' ')[0] ?? 'there';

  const { data: homeData, isLoading: homeLoading } = useQuery({
    queryKey: ['home'],
    queryFn: getHome,
    staleTime: 60_000,
  });

  const { data: historyData } = useQuery({
    queryKey: ['analytics', 'history'],
    queryFn: () => getGrowthHistory(7),
    staleTime: 300_000,
  });

  const latestScore = historyData?.length ? historyData[historyData.length - 1].score : null;

  return (
    <div className="page">
      {/* Greeting */}
      <div style={{ marginBottom: 24 }}>
        <p style={{ fontSize: 11, fontWeight: 700, letterSpacing: '0.1em', textTransform: 'uppercase', color: '#9CA3AF', marginBottom: 5 }}>
          {getGreeting()}
        </p>
        <h1 style={{ fontSize: 30, fontWeight: 800, color: '#111827', lineHeight: 1.1, letterSpacing: '-0.02em' }}>
          {firstName}
        </h1>
      </div>

      {/* Growth Score Card */}
      {latestScore !== null && historyData && historyData.length > 0 && (
        <GrowthCard score={latestScore} history={historyData} />
      )}

      {/* Home Cards */}
      {homeLoading ? (
        <div>
          <SkeletonCard />
          <SkeletonCard />
          <SkeletonCard />
        </div>
      ) : homeData?.cards?.length ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {homeData.cards.map((card, i) => (
            <CardRenderer key={`${card.type}-${i}`} card={card} />
          ))}
        </div>
      ) : (
        <div className="empty-state">
          <div className="empty-icon">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#10B981" strokeWidth="2.5">
              <polyline points="20 6 9 17 4 12" />
            </svg>
          </div>
          <h3 style={{ fontSize: 16, fontWeight: 700, color: '#111827', marginBottom: 6 }}>All caught up</h3>
          <p style={{ fontSize: 13, color: '#9CA3AF', lineHeight: 1.5 }}>
            Tap the + button to capture a task, goal, or idea
          </p>
        </div>
      )}
    </div>
  );
}
