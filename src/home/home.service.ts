import { Injectable, Logger } from '@nestjs/common';
import { SupabaseService } from '../supabase/supabase.service.js';
import { BehavioralSignalService } from '../behavioral/behavioral-signal.service.js';
import { VelocityService } from '../velocity/velocity.service.js';
import type { AuthUser } from '../auth/interfaces/auth-user.interface.js';

export type HomeCardType =
  | 'agent_approval'
  | 'agent_running'
  | 'agent_completed'
  | 'focus_task'
  | 'deadline_warning'
  | 'goal_progress'
  | 'milestone_completed'
  | 'milestone_slipping'
  | 'behavioral_insight'
  | 'velocity_ahead'
  | 'velocity_behind';

export interface HomeCard {
  type: HomeCardType;
  priority: number; // lower = shown first
  data: Record<string, unknown>;
}

@Injectable()
export class HomeService {
  private readonly logger = new Logger(HomeService.name);

  constructor(
    private readonly supabase: SupabaseService,
    private readonly behavioralSignal: BehavioralSignalService,
    private readonly velocity: VelocityService,
  ) {}

  async getHomeCards(user: AuthUser): Promise<HomeCard[]> {
    const today = new Date().toISOString().split('T')[0];
    const warnDate = new Date();
    warnDate.setDate(warnDate.getDate() + 14);
    const warnDateIso = warnDate.toISOString().split('T')[0];

    const [
      sessions,
      focusTaskResult,
      goalResult,
      slippingMilestonesResult,
      behavioralProfileResult,
      velocitySnapshotsResult,
    ] = await Promise.allSettled([
      // Agent sessions (approvals, running, recently completed)
      this.supabase.admin
        .from('agent_sessions')
        .select('id, intent, status, final_output, created_at, updated_at')
        .eq('user_id', user.id)
        .in('status', ['suspended', 'running', 'completed'])
        .order('updated_at', { ascending: false })
        .limit(20),

      // Highest priority task due today (focus task)
      this.supabase.admin
        .from('tasks')
        .select('task_id, title, status, priority, energy_level_required, goal_id, due_at')
        .eq('user_id', user.id)
        .neq('status', 'DONE')
        .neq('task_type', 'HABIT')
        .or(`due_at.lte.${today}T23:59:59Z,due_at.is.null`)
        .order('priority', { ascending: false })
        .order('due_at', { ascending: true })
        .limit(3),

      // Active goals with progress and deadline
      this.supabase.admin
        .from('user_goals')
        .select(`
          id, title, domain, target_date, status,
          goal_phases(
            id, status,
            milestones(id, completed)
          )
        `)
        .eq('user_id', user.id)
        .eq('status', 'active')
        .order('created_at', { ascending: true })
        .limit(10),

      // Overdue incomplete milestones (past week_end, not completed)
      this.supabase.admin
        .from('milestones')
        .select(`
          id, title, week_end,
          goal_phases!inner(
            goal_id,
            user_goals!inner(id, title, user_id)
          )
        `)
        .eq('completed', false)
        .lt('week_end', today)
        .eq('goal_phases.user_goals.user_id', user.id)
        .limit(5),

      // Behavioral profile for insight card
      this.behavioralSignal.loadProfile(user.id),

      // Velocity snapshots for ahead/behind cards
      this.velocity.loadAllSnapshots(user.id),
    ]);

    const cards: HomeCard[] = [];

    // ── Agent approval cards (highest priority) ──────────────────────────
    if (sessions.status === 'fulfilled' && !sessions.value.error) {
      const allSessions = (sessions.value.data ?? []) as Array<{
        id: string; intent: string; status: string;
        final_output: unknown; created_at: string;
      }>;

      for (const s of allSessions.filter((s) => s.status === 'suspended')) {
        cards.push({
          type: 'agent_approval',
          priority: 1,
          data: { session_id: s.id, intent: s.intent, output: s.final_output },
        });
      }

      for (const s of allSessions.filter((s) => s.status === 'running')) {
        cards.push({
          type: 'agent_running',
          priority: 3,
          data: { session_id: s.id, intent: s.intent },
        });
      }

      // Recently completed (last 24h)
      const cutoff = new Date(Date.now() - 86_400_000).toISOString();
      for (const s of allSessions.filter(
        (s) => s.status === 'completed' && s.created_at > cutoff,
      ).slice(0, 3)) {
        cards.push({
          type: 'agent_completed',
          priority: 5,
          data: { session_id: s.id, intent: s.intent, output: s.final_output },
        });
      }
    }

    // ── Focus task card ───────────────────────────────────────────────────
    if (focusTaskResult.status === 'fulfilled' && !focusTaskResult.value.error) {
      const tasks = (focusTaskResult.value.data ?? []) as Array<{
        task_id: string; title: string; status: string;
        priority: number; energy_level_required: string | null;
        goal_id: string | null; due_at: string | null;
      }>;
      if (tasks.length > 0) {
        const top = tasks[0];
        cards.push({
          type: 'focus_task',
          priority: 2,
          data: {
            task_id: top.task_id,
            title: top.title,
            energy_level: top.energy_level_required ?? 'medium',
            goal_id: top.goal_id,
            due_at: top.due_at,
            more_count: tasks.length - 1,
          },
        });
      }
    }

    // ── Goal progress + deadline warning cards ────────────────────────────
    if (goalResult.status === 'fulfilled' && !goalResult.value.error) {
      const goals = (goalResult.value.data ?? []) as Array<{
        id: string; title: string; domain: string;
        target_date: string | null;
        goal_phases: Array<{
          status: string;
          milestones: Array<{ completed: boolean }>;
        }>;
      }>;

      for (const goal of goals) {
        const allMilestones = goal.goal_phases.flatMap((p) => p.milestones);
        const total = allMilestones.length;
        const done = allMilestones.filter((m) => m.completed).length;
        const progress = total > 0 ? Math.round((done / total) * 100) : 0;

        // Deadline warning
        if (goal.target_date && goal.target_date <= warnDateIso && progress < 80) {
          const daysLeft = Math.ceil(
            (new Date(goal.target_date).getTime() - Date.now()) / 86_400_000,
          );
          cards.push({
            type: 'deadline_warning',
            priority: 2,
            data: {
              goal_id: goal.id,
              title: goal.title,
              days_left: daysLeft,
              progress,
            },
          });
        }

        // Goal progress card
        cards.push({
          type: 'goal_progress',
          priority: 6,
          data: {
            goal_id: goal.id,
            title: goal.title,
            domain: goal.domain,
            progress,
            target_date: goal.target_date,
          },
        });
      }
    }

    // ── Milestone slipping cards ──────────────────────────────────────────
    if (slippingMilestonesResult.status === 'fulfilled' && !slippingMilestonesResult.value.error) {
      const slipping = (slippingMilestonesResult.value.data ?? []) as unknown as Array<{
        id: string;
        title: string;
        week_end: string;
        goal_phases: {
          goal_id: string;
          user_goals: { id: string; title: string; user_id: string };
        };
      }>;

      for (const m of slipping) {
        const daysOverdue = Math.floor(
          (Date.now() - new Date(m.week_end).getTime()) / 86_400_000,
        );
        cards.push({
          type: 'milestone_slipping',
          priority: 4,
          data: {
            milestone_id: m.id,
            milestone_title: m.title,
            goal_id: m.goal_phases.goal_id,
            goal_title: m.goal_phases.user_goals.title,
            week_end: m.week_end,
            days_overdue: daysOverdue,
          },
        });
      }
    }

    // ── Behavioral insight card ───────────────────────────────────────────
    if (
      behavioralProfileResult.status === 'fulfilled' &&
      behavioralProfileResult.value
    ) {
      const bp = behavioralProfileResult.value;
      // Only show if there's meaningful signal
      if (bp.skip_hours.length > 0 || bp.preferred_hours.length > 0 || bp.avg_completion_day_offset < -2) {
        const fmtHour = (h: number) =>
          `${h % 12 === 0 ? 12 : h % 12}${h < 12 ? 'am' : 'pm'}`;

        let insightText: string;
        if (bp.preferred_hours.length >= 2 && bp.skip_hours.length >= 2) {
          const peakRange = `${fmtHour(Math.min(...bp.preferred_hours))}–${fmtHour(Math.max(...bp.preferred_hours))}`;
          insightText = `VICI noticed you work best ${peakRange}. Tasks are being scheduled in your peak window.`;
        } else if (bp.preferred_hours.length > 0) {
          insightText = `Your peak productivity window: ${bp.preferred_hours.map(fmtHour).join(', ')}. VICI is prioritising deep work there.`;
        } else if (bp.skip_hours.length > 0) {
          insightText = `VICI noticed you rarely complete tasks at ${bp.skip_hours.map(fmtHour).join(', ')}. Those slots have been cleared.`;
        } else {
          insightText = `You're ${Math.abs(bp.avg_completion_day_offset).toFixed(1)} days ahead of plan on average. Keep it up.`;
        }

        cards.push({
          type: 'behavioral_insight',
          priority: 7, // lowest priority — informational
          data: {
            text: insightText,
            preferred_hours: bp.preferred_hours,
            skip_hours: bp.skip_hours,
            sample_size: bp.sample_size,
          },
        });
      }
    }

    // ── Velocity ahead / behind cards ────────────────────────────────────
    if (velocitySnapshotsResult.status === 'fulfilled' && velocitySnapshotsResult.value.length > 0) {
      for (const v of velocitySnapshotsResult.value) {
        if (v.confidencePercent < 30) continue; // too few data points

        if (!v.isOnTrack && !v.deadlineViable) {
          const daysStr = Math.abs(v.daysAheadOrBehind).toFixed(1);
          const weeksShort = (v.weeksNeededAtCurrentPace - v.weeksRemaining).toFixed(1);
          cards.push({
            type: 'velocity_behind',
            priority: 3,
            data: {
              goal_id: v.goalId,
              goal_title: v.goalTitle,
              days_behind: parseFloat(daysStr),
              weeks_short: parseFloat(weeksShort),
              actual_per_week: v.actualMilestonesPerWeek,
              scheduled_per_week: v.scheduledMilestonesPerWeek,
              confidence_percent: v.confidencePercent,
            },
          });
        } else if (v.isOnTrack && v.daysAheadOrBehind > 3) {
          cards.push({
            type: 'velocity_ahead',
            priority: 8,
            data: {
              goal_id: v.goalId,
              goal_title: v.goalTitle,
              days_ahead: parseFloat(v.daysAheadOrBehind.toFixed(1)),
              confidence_percent: v.confidencePercent,
            },
          });
        }
      }
    }

    // Sort by priority ascending
    cards.sort((a, b) => a.priority - b.priority);
    return cards;
  }
}
