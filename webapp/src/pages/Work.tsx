import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { format, startOfWeek, addWeeks, subWeeks, addDays, isToday, isTomorrow, startOfDay } from 'date-fns';
import { getGoals, deleteGoal } from '../api/goals';
import { getFocusTasks, getTodayTasks, getUpcomingTasks, getWeekTasks, createTask, completeTask, updateTaskStatus, deleteTask, getRecommendations, acceptRecommendation, rejectRecommendation } from '../api/tasks';
import type { Task, TaskStatus } from '../types/task';

// ── Shared TaskItem ──────────────────────────────────────────────────────────

function TaskItem({ task, compact = false }: { task: Task; compact?: boolean }) {
  const qc = useQueryClient();
  const { mutate, isPending } = useMutation({
    mutationFn: () => completeTask(task.task_id),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['tasks'] });
      void qc.invalidateQueries({ queryKey: ['home'] });
    },
  });
  const { mutate: del, isPending: deleting } = useMutation({
    mutationFn: () => deleteTask(task.task_id),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['tasks'] });
      void qc.invalidateQueries({ queryKey: ['home'] });
    },
  });

  const isDone = task.status === 'DONE';
  const energyClr: Record<string, string> = {
    high: '#7C3AED', medium: '#3B82F6', low: '#10B981',
  };
  const energyBg: Record<string, string> = {
    high: 'rgba(124,58,237,0.1)', medium: 'rgba(59,130,246,0.1)', low: 'rgba(16,185,129,0.1)',
  };

  if (compact) {
    return (
      <div style={{
        display: 'flex', alignItems: 'center', gap: 10,
        padding: '8px 12px',
        background: '#FFFFFF',
        border: '1px solid rgba(0,0,0,0.07)',
        borderRadius: 10,
        opacity: isDone ? 0.6 : 1,
      }}>
        <button
          onClick={() => !isDone && mutate()}
          disabled={isPending || isDone}
          className={`task-check${isDone ? ' done' : ''}`}
          style={{ width: 18, height: 18 }}
        >
          {isDone && <svg width="8" height="8" viewBox="0 0 8 8"><polyline points="1,4 3,6 7,2" stroke="white" strokeWidth="1.5" fill="none" /></svg>}
        </button>
        <span style={{ fontSize: 13, flex: 1, textDecoration: isDone ? 'line-through' : 'none', color: isDone ? '#9CA3AF' : '#374151', overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis' }}>
          {task.title}
        </span>
        <button
          onClick={() => del()}
          disabled={deleting}
          title="Delete task"
          style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#D1D5DB', padding: 2, display: 'flex', alignItems: 'center', flexShrink: 0 }}
        >
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>
        </button>
      </div>
    );
  }

  return (
    <div style={{
      background: '#FFFFFF',
      border: '1px solid rgba(0,0,0,0.07)',
      borderRadius: 14,
      padding: 14,
      boxShadow: '0 1px 3px rgba(0,0,0,0.05)',
      opacity: isDone ? 0.7 : 1,
      transition: 'opacity 0.2s',
    }}>
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
        <button
          onClick={() => !isDone && mutate()}
          disabled={isPending || isDone}
          className={`task-check${isDone ? ' done' : ''}`}
          style={{ marginTop: 1 }}
        >
          {isDone && <svg width="10" height="10" viewBox="0 0 10 10"><polyline points="1.5,5 4,7.5 8.5,2.5" stroke="white" strokeWidth="1.8" fill="none" /></svg>}
        </button>
        <div style={{ flex: 1, minWidth: 0 }}>
          <p style={{ fontSize: 14, fontWeight: 500, color: isDone ? '#9CA3AF' : '#111827', textDecoration: isDone ? 'line-through' : 'none', marginBottom: task.description ? 4 : 0 }}>
            {task.title}
          </p>
          {task.description && (
            <p style={{ fontSize: 12, color: '#9CA3AF', overflow: 'hidden', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical' }}>
              {task.description}
            </p>
          )}
        </div>
        {task.energy_level_required && !isDone && (
          <span style={{
            fontSize: 11, fontWeight: 600, padding: '2px 7px', borderRadius: 7, flexShrink: 0,
            background: energyBg[task.energy_level_required] ?? 'rgba(0,0,0,0.06)',
            color: energyClr[task.energy_level_required] ?? '#6B7280',
          }}>
            {task.energy_level_required}
          </span>
        )}
        <button
          onClick={() => del()}
          disabled={deleting}
          title="Delete task"
          style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#D1D5DB', padding: 4, display: 'flex', alignItems: 'center', flexShrink: 0 }}
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>
        </button>
      </div>
    </div>
  );
}

// ── Goal Strip ───────────────────────────────────────────────────────────────

function GoalStrip() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { data: goals, isLoading } = useQuery({ queryKey: ['goals'], queryFn: getGoals });
  const activeGoals = (goals ?? []).filter((g) => g.status === 'active' || g.status === 'draft');
  const { mutate: delGoal } = useMutation({
    mutationFn: (id: string) => deleteGoal(id),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['goals'] }),
  });

  if (isLoading) {
    return (
      <div style={{ display: 'flex', gap: 10, overflowX: 'auto', paddingBottom: 4 }}>
        {[1, 2, 3].map((i) => <div key={i} className="skeleton" style={{ width: 120, height: 64, flexShrink: 0 }} />)}
      </div>
    );
  }

  if (!activeGoals.length) {
    return (
      <div style={{ padding: '12px 0', color: '#9CA3AF', fontSize: 13, fontStyle: 'italic' }}>
        No active goals yet — create one with +
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', gap: 10, overflowX: 'auto', paddingBottom: 4, scrollbarWidth: 'none' }}>
      {activeGoals.map((goal) => {
        const pct = goal.phase_progress
          ? Math.round((goal.phase_progress.completed / Math.max(1, goal.phase_progress.total)) * 100)
          : 0;
        return (
          <div key={goal.id} style={{ position: 'relative', flexShrink: 0 }}>
            <button
              onClick={() => navigate(`/work/goals/${goal.id}`)}
              className="goal-pill"
              style={{ paddingRight: 24 }}
            >
              <p style={{ fontSize: 12, fontWeight: 700, color: '#111827', overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis', marginBottom: 6 }}>
                {goal.title}
              </p>
              <div className="progress-bar">
                <div className="progress-bar-fill" style={{ width: `${pct}%` }} />
              </div>
              <p style={{ fontSize: 10, color: '#9CA3AF', marginTop: 4, fontWeight: 500 }}>{pct}% done</p>
            </button>
            <button
              onClick={(e) => { e.stopPropagation(); delGoal(goal.id); }}
              title="Delete goal"
              style={{
                position: 'absolute', top: 6, right: 6,
                width: 16, height: 16,
                background: 'rgba(0,0,0,0.08)', border: 'none', borderRadius: 4,
                cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center',
                color: '#9CA3AF', padding: 0,
              }}
            >
              <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
            </button>
          </div>
        );
      })}
    </div>
  );
}

// ── View Tabs ────────────────────────────────────────────────────────────────

// ── Recommendations Panel ─────────────────────────────────────────────────────

function RecommendationsPanel() {
  const qc = useQueryClient();
  const { data: recs, isLoading } = useQuery({
    queryKey: ['tasks', 'recommendations'],
    queryFn: getRecommendations,
  });
  const { mutate: accept } = useMutation({
    mutationFn: (id: string) => acceptRecommendation(id),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['tasks'] });
      void qc.invalidateQueries({ queryKey: ['recommendations-count'] });
    },
  });
  const { mutate: reject } = useMutation({
    mutationFn: (id: string) => rejectRecommendation(id),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['tasks', 'recommendations'] });
      void qc.invalidateQueries({ queryKey: ['recommendations-count'] });
    },
  });

  if (isLoading) return <div className="skeleton" style={{ height: 80 }} />;
  if (!recs || recs.length === 0) return null;

  return (
    <div style={{ marginBottom: 20 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
        <p className="section-label" style={{ margin: 0 }}>VICI Recommendations</p>
        <span style={{ fontSize: 11, fontWeight: 700, background: '#7C3AED', color: '#FFF', borderRadius: 10, padding: '1px 7px' }}>
          {recs.length}
        </span>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {recs.map((task) => (
          <div key={task.task_id} style={{
            background: 'linear-gradient(135deg, rgba(124,58,237,0.04), rgba(59,130,246,0.04))',
            border: '1px solid rgba(124,58,237,0.2)',
            borderRadius: 14,
            padding: 14,
          }}>
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10, marginBottom: 10 }}>
              <span style={{ fontSize: 10, fontWeight: 700, color: '#7C3AED', background: 'rgba(124,58,237,0.1)', borderRadius: 6, padding: '2px 7px', flexShrink: 0, marginTop: 1 }}>
                {task.task_type === 'HABIT' ? 'HABIT' : 'TASK'}
              </span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <p style={{ fontSize: 13, fontWeight: 600, color: '#111827', marginBottom: task.description ? 3 : 0 }}>
                  {task.title}
                </p>
                {task.description && (
                  <p style={{ fontSize: 12, color: '#6B7280', overflow: 'hidden', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical' }}>
                    {task.description}
                  </p>
                )}
              </div>
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                onClick={() => accept(task.task_id)}
                style={{ flex: 1, padding: '7px 0', borderRadius: 9, border: 'none', background: '#7C3AED', color: '#FFF', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
              >
                Accept
              </button>
              <button
                onClick={() => reject(task.task_id)}
                style={{ flex: 1, padding: '7px 0', borderRadius: 9, border: '1px solid rgba(0,0,0,0.1)', background: '#F3F4F6', color: '#6B7280', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}
              >
                Dismiss
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

const TABS = [
  { id: 'focus', label: 'Focus' },
  { id: 'today', label: 'Today' },
  { id: 'upcoming', label: 'Upcoming' },
  { id: 'week', label: 'Week' },
  { id: 'calendar', label: 'Calendar' },
  { id: 'board', label: 'Board' },
];

// ── Focus View ───────────────────────────────────────────────────────────────

function Section({ title, tasks, empty = 'Nothing here' }: { title: string; tasks: Task[]; empty?: string }) {
  return (
    <div style={{ marginBottom: 20 }}>
      <p className="section-label">{title}</p>
      {tasks.length === 0 ? (
        <p style={{ fontSize: 13, color: '#9CA3AF', fontStyle: 'italic' }}>{empty}</p>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {tasks.map((t) => <TaskItem key={t.task_id} task={t} />)}
        </div>
      )}
    </div>
  );
}

function FocusView() {
  const { data, isLoading } = useQuery({ queryKey: ['tasks', 'focus'], queryFn: getFocusTasks });

  if (isLoading) return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      {[1, 2, 3].map((i) => <div key={i} className="skeleton" style={{ height: 64 }} />)}
    </div>
  );

  return (
    <div>
      <Section title="Deep Work" tasks={data?.deep_work ?? []} empty="No deep work tasks" />
      <Section title="Quick Tasks" tasks={data?.quick_tasks ?? []} empty="No quick tasks" />
      <Section title="Waiting on Others" tasks={data?.waiting ?? []} empty="Nothing waiting" />
    </div>
  );
}

// ── Today View ───────────────────────────────────────────────────────────────

function TodayView() {
  const qc = useQueryClient();
  const [newTitle, setNewTitle] = useState('');
  const [adding, setAdding] = useState(false);
  const { data, isLoading } = useQuery({ queryKey: ['tasks', 'today'], queryFn: getTodayTasks });

  const { mutate: addTask, isPending } = useMutation({
    mutationFn: () => createTask({ title: newTitle }),
    onSuccess: () => {
      setNewTitle('');
      setAdding(false);
      void qc.invalidateQueries({ queryKey: ['tasks'] });
    },
  });

  if (isLoading) return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      {[1, 2, 3].map((i) => <div key={i} className="skeleton" style={{ height: 64 }} />)}
    </div>
  );

  return (
    <div>
      <div style={{ marginBottom: 20 }}>
        <p className="section-label">Today's Tasks</p>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {(data?.today ?? []).map((t) => <TaskItem key={t.task_id} task={t} />)}
        </div>
        <div style={{ marginTop: 10 }}>
          {adding ? (
            <div style={{ display: 'flex', gap: 8 }}>
              <input
                autoFocus
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && newTitle.trim() && addTask()}
                placeholder="Task title..."
                className="input-base"
                style={{ flex: 1, padding: '8px 12px' }}
              />
              <button
                onClick={() => newTitle.trim() && addTask()}
                disabled={isPending || !newTitle.trim()}
                className="btn-accent"
                style={{ padding: '8px 14px' }}
              >
                Add
              </button>
              <button onClick={() => setAdding(false)} className="btn-ghost">Cancel</button>
            </div>
          ) : (
            <button
              onClick={() => setAdding(true)}
              style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 600, color: '#10B981', background: 'none', border: 'none', cursor: 'pointer', padding: 0 }}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
              Add Task
            </button>
          )}
        </div>
      </div>

      {(data?.week_unscheduled ?? []).length > 0 && (
        <div>
          <p className="section-label">Unscheduled This Week</p>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {(data?.week_unscheduled ?? []).map((t) => <TaskItem key={t.task_id} task={t} />)}
          </div>
        </div>
      )}
    </div>
  );
}

// ── Upcoming View ────────────────────────────────────────────────────────────

function groupByDate(tasks: Task[]): Map<string, Task[]> {
  const map = new Map<string, Task[]>();
  for (const t of tasks) {
    const key = t.due_at ? format(new Date(t.due_at), 'yyyy-MM-dd') : 'no-date';
    const arr = map.get(key) ?? [];
    arr.push(t);
    map.set(key, arr);
  }
  return map;
}

function dateLabel(dateStr: string): string {
  if (dateStr === 'no-date') return 'No Due Date';
  const d = new Date(dateStr);
  if (isToday(d)) return 'Today';
  if (isTomorrow(d)) return 'Tomorrow';
  return format(d, 'EEE, MMM d');
}

function UpcomingView() {
  const { data, isLoading } = useQuery({ queryKey: ['tasks', 'upcoming'], queryFn: () => getUpcomingTasks(14) });

  if (isLoading) return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      {[1, 2, 3].map((i) => <div key={i} className="skeleton" style={{ height: 64 }} />)}
    </div>
  );

  const grouped = groupByDate(data ?? []);
  const keys = Array.from(grouped.keys()).sort();

  if (!keys.length) return <p style={{ fontSize: 13, color: '#9CA3AF', fontStyle: 'italic', paddingTop: 16 }}>No upcoming tasks</p>;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      {keys.map((key) => (
        <div key={key}>
          <p className="section-label">{dateLabel(key)}</p>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {(grouped.get(key) ?? []).map((t) => <TaskItem key={t.task_id} task={t} />)}
          </div>
        </div>
      ))}
    </div>
  );
}

// ── Week View ────────────────────────────────────────────────────────────────

function WeekView() {
  const [weekStart, setWeekStart] = useState(() => startOfWeek(new Date(), { weekStartsOn: 1 }));
  const weekStartStr = format(weekStart, 'yyyy-MM-dd');
  const { data, isLoading } = useQuery({ queryKey: ['tasks', 'week', weekStartStr], queryFn: () => getWeekTasks(weekStartStr) });
  const days = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));

  const byDay = new Map<string, Task[]>();
  for (const t of data ?? []) {
    const key = t.due_at ? format(new Date(t.due_at), 'yyyy-MM-dd') : t.week_start ?? weekStartStr;
    const arr = byDay.get(key) ?? [];
    arr.push(t);
    byDay.set(key, arr);
  }

  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 }}>
        <button onClick={() => setWeekStart(subWeeks(weekStart, 1))} style={{ width: 36, height: 36, borderRadius: 10, background: 'none', border: '1px solid rgba(0,0,0,0.1)', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#6B7280' }}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="15 18 9 12 15 6" /></svg>
        </button>
        <span style={{ fontSize: 14, fontWeight: 700, color: '#374151' }}>
          {format(weekStart, 'MMM d')} – {format(addDays(weekStart, 6), 'MMM d, yyyy')}
        </span>
        <button onClick={() => setWeekStart(addWeeks(weekStart, 1))} style={{ width: 36, height: 36, borderRadius: 10, background: 'none', border: '1px solid rgba(0,0,0,0.1)', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#6B7280' }}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="9 18 15 12 9 6" /></svg>
        </button>
      </div>

      {isLoading ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {[1, 2, 3].map((i) => <div key={i} className="skeleton" style={{ height: 56 }} />)}
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {days.map((day) => {
            const key = format(day, 'yyyy-MM-dd');
            const tasks = byDay.get(key) ?? [];
            const dayIsToday = isToday(day);
            return (
              <div key={key}>
                <p className="section-label" style={{ color: dayIsToday ? '#10B981' : undefined }}>
                  {format(day, 'EEE d')}{dayIsToday ? ' — Today' : ''}
                </p>
                {tasks.length === 0 ? (
                  <p style={{ fontSize: 12, color: '#D1D5DB', fontStyle: 'italic' }}>Free</p>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {tasks.map((t) => <TaskItem key={t.task_id} task={t} compact />)}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ── Calendar View ────────────────────────────────────────────────────────────

function CalendarView() {
  const today = startOfDay(new Date());
  const { data: tasks } = useQuery({ queryKey: ['tasks', 'today'], queryFn: getTodayTasks });
  const hours = Array.from({ length: 17 }, (_, i) => i + 6); // 6am–10pm

  function getTasksForHour(hour: number): Task[] {
    return (tasks?.today ?? []).filter((t) => {
      if (!t.due_at) return false;
      return new Date(t.due_at).getHours() === hour;
    });
  }

  return (
    <div>
      <p className="section-label" style={{ marginBottom: 12 }}>{format(today, 'EEEE, MMMM d')}</p>
      <div style={{ display: 'flex', flexDirection: 'column' }}>
        {hours.map((hour) => {
          const hourTasks = getTasksForHour(hour);
          const label = format(new Date(today).setHours(hour), 'h a');
          const isCurrent = new Date().getHours() === hour;
          return (
            <div key={hour} style={{ display: 'flex', gap: 12, minHeight: 44, borderBottom: '1px solid rgba(0,0,0,0.04)' }}>
              <div style={{ width: 44, textAlign: 'right', paddingTop: 10, fontSize: 11, color: isCurrent ? '#10B981' : '#9CA3AF', fontWeight: isCurrent ? 700 : 400, flexShrink: 0 }}>
                {label}
              </div>
              {isCurrent && (
                <div style={{ width: 2, background: '#10B981', borderRadius: 1, flexShrink: 0, margin: '0 -1px' }} />
              )}
              <div style={{ flex: 1, paddingTop: 6, paddingBottom: 4, display: 'flex', flexDirection: 'column', gap: 4 }}>
                {hourTasks.map((t) => (
                  <div key={t.task_id} style={{ background: 'rgba(16,185,129,0.1)', borderLeft: '2px solid #10B981', borderRadius: '0 8px 8px 0', padding: '4px 10px', fontSize: 12, color: '#059669', fontWeight: 500 }}>
                    {t.title}
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ── Board View ───────────────────────────────────────────────────────────────

const COLS: { status: TaskStatus; label: string; accent: string; bg: string }[] = [
  { status: 'TODO', label: 'To Do', accent: '#6B7280', bg: 'rgba(0,0,0,0.04)' },
  { status: 'IN_PROGRESS', label: 'In Progress', accent: '#7C3AED', bg: 'rgba(124,58,237,0.07)' },
  { status: 'DONE', label: 'Done', accent: '#10B981', bg: 'rgba(16,185,129,0.07)' },
];

function BoardView() {
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: ['tasks', 'today'], queryFn: getTodayTasks });
  const { mutate } = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) => updateTaskStatus(id, status),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['tasks'] }),
  });

  const allTasks = [...(data?.today ?? []), ...(data?.week_unscheduled ?? [])];

  if (isLoading) return <div className="skeleton" style={{ height: 180 }} />;

  return (
    <div style={{ display: 'flex', gap: 10, overflowX: 'auto', paddingBottom: 8 }}>
      {COLS.map((col) => {
        const colTasks = allTasks.filter((t) => t.status === col.status);
        return (
          <div key={col.status} style={{ minWidth: 180, flex: 1 }}>
            <div style={{ borderRadius: 10, padding: '7px 12px', marginBottom: 8, background: col.bg, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span style={{ fontSize: 11, fontWeight: 700, color: col.accent, textTransform: 'uppercase', letterSpacing: '0.06em' }}>{col.label}</span>
              <span style={{ fontSize: 12, fontWeight: 700, color: col.accent, background: 'rgba(255,255,255,0.6)', borderRadius: 6, padding: '1px 6px' }}>{colTasks.length}</span>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {colTasks.map((t) => (
                <div key={t.task_id} style={{ background: '#FFFFFF', borderRadius: 12, border: '1px solid rgba(0,0,0,0.07)', padding: 10, boxShadow: '0 1px 3px rgba(0,0,0,0.05)' }}>
                  <p style={{ fontSize: 12, fontWeight: 500, color: '#374151', marginBottom: 8, overflow: 'hidden', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical' }}>
                    {t.title}
                  </p>
                  <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                    {COLS.filter((c) => c.status !== t.status).map((c) => (
                      <button
                        key={c.status}
                        onClick={() => mutate({ id: t.task_id, status: c.status })}
                        style={{ fontSize: 10, fontWeight: 600, padding: '2px 8px', borderRadius: 6, border: `1px solid ${c.accent}30`, background: c.bg, color: c.accent, cursor: 'pointer' }}
                      >
                        → {c.label}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
              {colTasks.length === 0 && (
                <p style={{ fontSize: 11, color: '#D1D5DB', fontStyle: 'italic', padding: '4px 2px' }}>Empty</p>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

// ── Page ─────────────────────────────────────────────────────────────────────

function renderView(tab: string) {
  switch (tab) {
    case 'focus': return <FocusView />;
    case 'today': return <TodayView />;
    case 'upcoming': return <UpcomingView />;
    case 'week': return <WeekView />;
    case 'calendar': return <CalendarView />;
    case 'board': return <BoardView />;
    default: return <FocusView />;
  }
}

export default function Work() {
  const [activeTab, setActiveTab] = useState('focus');

  return (
    <div>
      {/* Header + Goal Strip */}
      <div className="page" style={{ paddingBottom: 0 }}>
        <h1 style={{ fontSize: 26, fontWeight: 800, color: '#111827', marginBottom: 14, letterSpacing: '-0.02em' }}>Work</h1>
        <GoalStrip />
      </div>

      {/* View Tabs */}
      <div className="view-tabs">
        {TABS.map((tab) => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={`view-tab${activeTab === tab.id ? ' active' : ''}`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* View Content */}
      <div className="page" style={{ paddingTop: 20 }}>
        <RecommendationsPanel />
        {renderView(activeTab)}
      </div>
    </div>
  );
}
