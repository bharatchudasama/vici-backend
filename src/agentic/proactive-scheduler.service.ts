import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bull';
import * as Bull from 'bull';
import { SupabaseService } from '../supabase/supabase.service.js';
import { AgentStateService } from './agent-state.service.js';
import { AgenticService } from './agentic.service.js';
import { BehavioralSignalService } from '../behavioral/behavioral-signal.service.js';
import { BehavioralMemoryService } from '../behavioral/behavioral-memory.service.js';
import { VelocityService } from '../velocity/velocity.service.js';
import { OAuthService } from '../integrations/oauth.service.js';
import type { AgentRunJobData } from './interfaces/agentic.interface.js';

/**
 * ProactiveSchedulerService — BullMQ repeating jobs for background VICI tasks.
 *
 * Jobs registered on startup (idempotent — Bull deduplicates by jobId):
 *   - 'proactive-daily-brief'  : fires every day at 07:00 UTC
 *   - 'proactive-milestone-scan': fires every Monday at 08:00 UTC
 *
 * Job payloads are handled by AgenticQueueProcessor:
 *   - 'proactive-daily-brief'   → fetches all active users → queues daily-execution per user
 *   - 'proactive-milestone-scan'→ fetches overdue milestones → queues agent nudge per user
 */
@Injectable()
export class ProactiveSchedulerService implements OnModuleInit {
  private readonly logger = new Logger(ProactiveSchedulerService.name);

  constructor(
    private readonly supabase: SupabaseService,
    private readonly agentState: AgentStateService,
    private readonly agenticService: AgenticService,
    private readonly behavioralSignal: BehavioralSignalService,
    private readonly behavioralMemory: BehavioralMemoryService,
    private readonly velocityService: VelocityService,
    private readonly oauth: OAuthService,
    @InjectQueue('proactive') private readonly proactiveQueue: Bull.Queue,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.registerRepeatingJobs();
  }

  private async registerRepeatingJobs(): Promise<void> {
    try {
      // Daily brief: every day at 07:00 UTC
      await this.proactiveQueue.add(
        'proactive-daily-brief',
        { triggeredAt: 'cron' },
        {
          repeat: { cron: '0 7 * * *', tz: 'UTC' },
          jobId: 'proactive-daily-brief-cron',
          removeOnComplete: 5,
          removeOnFail: 10,
        },
      );

      // Milestone slip scan: every Monday at 08:00 UTC
      await this.proactiveQueue.add(
        'proactive-milestone-scan',
        { triggeredAt: 'cron' },
        {
          repeat: { cron: '0 8 * * 1', tz: 'UTC' },
          jobId: 'proactive-milestone-scan-cron',
          removeOnComplete: 5,
          removeOnFail: 10,
        },
      );

      // Velocity snapshot refresh: every day at 06:30 UTC (before daily brief at 07:00)
      await this.proactiveQueue.add(
        'velocity-refresh',
        { triggeredAt: 'cron' },
        {
          repeat: { cron: '30 6 * * *', tz: 'UTC' },
          jobId: 'velocity-refresh-cron',
          removeOnComplete: 5,
          removeOnFail: 10,
        },
      );

      // Behavioral profile update: every Sunday at 06:00 UTC
      await this.proactiveQueue.add(
        'behavioral-profile-update',
        { triggeredAt: 'cron' },
        {
          repeat: { cron: '0 6 * * 0', tz: 'UTC' },
          jobId: 'behavioral-profile-update-cron',
          removeOnComplete: 5,
          removeOnFail: 10,
        },
      );

      // Integration sync: every 6 hours
      await this.proactiveQueue.add(
        'integration-sync',
        { triggeredAt: 'cron' },
        {
          repeat: { cron: '0 */6 * * *', tz: 'UTC' },
          jobId: 'integration-sync-cron',
          removeOnComplete: 5,
          removeOnFail: 10,
        },
      );

      this.logger.log('[ProactiveScheduler] Repeating jobs registered');
    } catch (err) {
      // Non-fatal — repeating jobs are best-effort
      this.logger.warn(`[ProactiveScheduler] Failed to register repeating jobs: ${(err as Error).message}`);
    }
  }

  /**
   * Trigger daily briefs for all users with active goals.
   * Called by AgenticQueueProcessor when it handles 'proactive-daily-brief' jobs.
   */
  async runDailyBriefForAllUsers(): Promise<void> {
    const { data: users } = await this.supabase.admin
      .from('user_goals')
      .select('user_id')
      .eq('status', 'active')
      .limit(500);

    const uniqueUserIds = [...new Set((users ?? []).map((r: { user_id: string }) => r.user_id))];
    this.logger.log(`[ProactiveScheduler] Queuing daily briefs for ${uniqueUserIds.length} users`);

    for (const userId of uniqueUserIds) {
      await this.proactiveQueue.add(
        'daily-execution',
        { userId, triggeredAt: new Date().toISOString() },
        {
          attempts: 2,
          backoff: { type: 'fixed', delay: 10_000 },
          removeOnComplete: 10,
          removeOnFail: 50,
        },
      );
    }
  }

  /**
   * Scan for overdue incomplete milestones and nudge the owner.
   * A milestone is "slipping" if: week_end < today AND completed = false.
   * Deduplicates via proactive_nudges table (avoids spam).
   */
  async runMilestoneSlipScan(): Promise<void> {
    const today = new Date().toISOString().split('T')[0];

    const { data: slipping } = await this.supabase.admin
      .from('milestones')
      .select(`
        id, title, week_end,
        goal_phases!inner(
          goal_id,
          user_goals!inner(user_id, title, status)
        )
      `)
      .eq('completed', false)
      .lt('week_end', today)
      .eq('goal_phases.user_goals.status', 'active')
      .limit(100);

    if (!slipping || slipping.length === 0) return;

    this.logger.log(`[ProactiveScheduler] Found ${slipping.length} slipping milestones`);

    // Group by user
    const byUser = new Map<string, Array<{ milestoneId: string; title: string; goalTitle: string }>>();
    for (const m of slipping as unknown as Array<{
      id: string; title: string; week_end: string;
      goal_phases: { goal_id: string; user_goals: { user_id: string; title: string; status: string } };
    }>) {
      const userId = m.goal_phases.user_goals.user_id;
      if (!byUser.has(userId)) byUser.set(userId, []);
      byUser.get(userId)!.push({
        milestoneId: m.id,
        title: m.title,
        goalTitle: m.goal_phases.user_goals.title,
      });
    }

    for (const [userId, milestones] of byUser) {
      // Dedup check: skip if we already nudged this user today about the same milestones
      const milestoneIds = milestones.map((m) => m.milestoneId);
      const { data: existing } = await this.supabase.admin
        .from('proactive_nudges')
        .select('reference_id')
        .eq('user_id', userId)
        .eq('nudge_type', 'milestone_slipping')
        .in('reference_id', milestoneIds);

      const alreadyNudged = new Set((existing ?? []).map((r: { reference_id: string }) => r.reference_id));
      const newMilestones = milestones.filter((m) => !alreadyNudged.has(m.milestoneId));
      if (newMilestones.length === 0) continue;

      const taskPrompt = `PROACTIVE MILESTONE REVIEW: The following milestones are past their target dates:\n${
        newMilestones.map((m) => `- "${m.title}" (goal: "${m.goalTitle}")`).join('\n')
      }\n\nFor each milestone: 1) Check current task completion rate, 2) Assess if milestone is achievable this week, 3) If not, create a revised plan document with adjusted timeline. Do NOT auto-reshuffle — present options.`;

      const agenticTask = await this.agenticService.create({
        user_id: userId,
        task_type: 'generic',
        classification: 'FULL_EXECUTE',
        status: 'pending',
        input_data: { task: taskPrompt, source: 'proactive_scan', milestone_ids: milestoneIds },
      });

      const session = await this.agentState.createSession({
        userId,
        triggerType: 'scheduled',
        triggerData: { source: 'milestone_slip_scan', triggeredAt: new Date().toISOString() },
        agenticTaskId: agenticTask.agentic_task_id,
      });

      await this.agenticService.update(agenticTask.agentic_task_id, { status: 'executing' });

      const jobData: AgentRunJobData = {
        sessionId: session.id,
        userId,
        task: taskPrompt,
        triggeredAt: new Date().toISOString(),
      };

      await this.proactiveQueue.add('agent-run', jobData, {
        attempts: 1,
        removeOnComplete: 20,
        removeOnFail: 50,
      });

      // Record nudges to prevent re-nudging
      await this.supabase.admin
        .from('proactive_nudges')
        .upsert(
          newMilestones.map((m) => ({
            user_id: userId,
            nudge_type: 'milestone_slipping',
            reference_id: m.milestoneId,
            sent_at: new Date().toISOString(),
          })),
          { onConflict: 'user_id,nudge_type,reference_id' },
        );

      this.logger.log(`[ProactiveScheduler] Queued milestone-slip nudge for user=${userId}, ${newMilestones.length} milestones`);
    }
  }

  /**
   * Refresh velocity snapshots for all active goals.
   * If a goal newly goes off-track, queues a velocity alert agent-run.
   */
  async runVelocityRefresh(): Promise<void> {
    // Fetch all active goals
    const { data: goals } = await this.supabase.admin
      .from('user_goals')
      .select('id, user_id, title')
      .eq('status', 'active')
      .limit(1000);

    if (!goals || goals.length === 0) return;

    this.logger.log(
      `[ProactiveScheduler] Refreshing velocity for ${goals.length} active goals`,
    );

    let alerts = 0;
    for (const goal of goals as Array<{ id: string; user_id: string; title: string }>) {
      try {
        // Fetch yesterday's snapshot to detect new off-track transitions
        const { data: prev } = await this.supabase.admin
          .from('goal_velocity_snapshots')
          .select('is_on_track, deadline_viable')
          .eq('goal_id', goal.id)
          .order('computed_at', { ascending: false })
          .limit(1)
          .maybeSingle();

        const wasOnTrack = (prev as { is_on_track: boolean } | null)?.is_on_track ?? true;
        const wasViable = (prev as { deadline_viable: boolean } | null)?.deadline_viable ?? true;

        const velocity = await this.velocityService.computeAndPersist(goal.user_id, goal.id);
        if (!velocity) continue;

        // Alert only when: now off-track + not viable + was on-track yesterday
        if (!velocity.isOnTrack && !velocity.deadlineViable && wasOnTrack && wasViable) {
          const daysStr = velocity.daysAheadOrBehind < 0
            ? `${Math.abs(velocity.daysAheadOrBehind).toFixed(1)} days behind`
            : 'off pace';

          const alertTask = `VELOCITY ALERT: You are ${daysStr} on "${goal.title}". Present recovery options: (1) descope milestones, (2) extend deadline by ${(velocity.weeksNeededAtCurrentPace - velocity.weeksRemaining).toFixed(1)} weeks, (3) reduce quality targets. Call reshuffle_plan with a concrete proposal. Do NOT auto-confirm — show the user the tradeoffs.`;

          const session = await this.agentState.createSession({
            userId: goal.user_id,
            triggerType: 'scheduled',
            triggerData: { source: 'velocity_alert', goalId: goal.id, triggeredAt: new Date().toISOString() },
          });

          await this.proactiveQueue.add(
            'agent-run',
            {
              sessionId: session.id,
              userId: goal.user_id,
              task: alertTask,
              triggeredAt: new Date().toISOString(),
            },
            { attempts: 1, removeOnComplete: 20, removeOnFail: 50 },
          );
          alerts++;
        }
      } catch (err) {
        this.logger.warn(
          `[ProactiveScheduler] Velocity refresh failed for goal=${goal.id}: ${(err as Error).message}`,
        );
      }
    }

    this.logger.log(
      `[ProactiveScheduler] Velocity refresh complete — ${alerts} alert(s) queued`,
    );
  }

  /**
   * Recompute behavioral profiles for all users with >= 10 completed tasks.
   * Called by AgenticQueueProcessor when it handles 'behavioral-profile-update' jobs.
   */
  async runBehavioralProfileUpdate(): Promise<void> {
    const { data: users } = await this.supabase.admin
      .from('user_goals')
      .select('user_id')
      .eq('status', 'active')
      .limit(500);

    const uniqueUserIds = [
      ...new Set((users ?? []).map((r: { user_id: string }) => r.user_id)),
    ];

    this.logger.log(
      `[ProactiveScheduler] Updating behavioral profiles for up to ${uniqueUserIds.length} users`,
    );

    let updated = 0;
    for (const userId of uniqueUserIds) {
      try {
        const persisted = await this.behavioralSignal.computeAndPersist(userId);
        if (persisted) {
          updated++;
          // Synthesize updated profile into Mem0 facts (fire-and-forget)
          this.behavioralMemory.synthesizeAndStore(userId).catch((err: Error) => {
            this.logger.warn(
              `[ProactiveScheduler] Behavioral memory synthesis failed for user=${userId}: ${err.message}`,
            );
          });
        }
      } catch (err) {
        this.logger.warn(
          `[ProactiveScheduler] Behavioral profile failed for user=${userId}: ${(err as Error).message}`,
        );
      }
    }

    this.logger.log(
      `[ProactiveScheduler] Behavioral profile update complete — updated ${updated}/${uniqueUserIds.length} users`,
    );
  }

  /**
   * Queue integration sync agent-runs for all users with ≥1 connected provider.
   * The agent reads from all connected providers and matches findings to tasks/milestones.
   */
  async runIntegrationSync(): Promise<void> {
    const { data: users } = await this.supabase.admin
      .from('user_goals')
      .select('user_id')
      .eq('status', 'active')
      .limit(500);

    const uniqueUserIds = [
      ...new Set((users ?? []).map((r: { user_id: string }) => r.user_id)),
    ];

    let synced = 0;
    for (const userId of uniqueUserIds) {
      try {
        const connected = await this.oauth.getConnectedProviders(userId);
        if (connected.length === 0) continue;

        const providerList = connected.join(', ');
        const task = `INTEGRATION SYNC: Read data from connected integrations [${providerList}] using integration_read. Match any recent activity (commits, workouts, calendar events, tasks) to open milestones or tasks. Log progress for matching items using mark_task_complete or update_goal_progress. Do NOT reshuffle the plan or change deadlines.`;

        const session = await this.agentState.createSession({
          userId,
          triggerType: 'scheduled',
          triggerData: { source: 'integration_sync', providers: connected, triggeredAt: new Date().toISOString() },
        });

        const jobData: AgentRunJobData = {
          sessionId: session.id,
          userId,
          task,
          triggeredAt: new Date().toISOString(),
        };

        await this.proactiveQueue.add('agent-run', jobData, {
          attempts: 1,
          removeOnComplete: 10,
          removeOnFail: 20,
        });

        synced++;
      } catch (err) {
        this.logger.warn(
          `[ProactiveScheduler] Integration sync failed for user=${userId}: ${(err as Error).message}`,
        );
      }
    }

    this.logger.log(
      `[ProactiveScheduler] Integration sync queued for ${synced} users`,
    );
  }
}
