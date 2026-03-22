import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  ParseUUIDPipe,
  UseGuards,
  HttpCode,
  HttpStatus,
  Res,
  Logger,
} from '@nestjs/common';
import { InjectQueue } from '@nestjs/bull';
import * as Bull from 'bull';
import type { Response } from 'express';
import { GoalsService } from './goals.service.js';
import { CreateGoalDto } from './dto/create-goal.dto.js';
import { UpdateGoalDto } from './dto/update-goal.dto.js';
import { SkillTrackerService } from '../personalization/skill-tracker.service.js';
import { MatchProfileBuilderService } from '../community/match-profile-builder.service.js';
import { FeedService } from '../community/feed.service.js';
import { CohortService } from '../community/cohort.service.js';
import { SupabaseAuthGuard } from '../auth/guards/supabase-auth.guard.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import type { AuthUser } from '../auth/interfaces/auth-user.interface.js';
import { SupabaseService } from '../supabase/supabase.service.js';

@Controller('goals')
@UseGuards(SupabaseAuthGuard)
export class GoalsController {
  private readonly logger = new Logger(GoalsController.name);

  constructor(
    private readonly goalsService: GoalsService,
    private readonly skillTracker: SkillTrackerService,
    private readonly matchProfileBuilder: MatchProfileBuilderService,
    private readonly feedService: FeedService,
    private readonly cohortService: CohortService,
    private readonly supabase: SupabaseService,
    @InjectQueue('proactive') private readonly proactiveQueue: Bull.Queue,
  ) {}

  /**
   * POST /api/v1/goals  (Server-Sent Events)
   *
   * Unified create + breakdown in one SSE connection.
   * The client sends the goal payload; the server:
   *   1. Validates + infers domain (Tier 1, fast)
   *   2a. Emits {type:'validation_error', code, ...} and closes on failure
   *   2b. On success: saves goal, emits {type:'goal_created', goal:{...}},
   *       then immediately streams the AI breakdown tokens,
   *       finally emits {type:'done', goalId, phases:[...]}
   *
   * Client must read this as an SSE stream (via fetch + ReadableStream reader),
   * NOT as a plain JSON response.
   */
  @Post()
  async create(
    @CurrentUser() user: AuthUser,
    @Body() dto: CreateGoalDto,
    @Res() res: Response,
  ): Promise<void> {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache,no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders();

    const send = (payload: Record<string, unknown>): void => {
      res.write(`data: ${JSON.stringify(payload)}\n\n`);
    };

    let createdGoal: { id: string; title: string; domain: string } | null =
      null;
    let breakdown_done = false;

    try {
      for await (const event of this.goalsService.createAndStream(user, dto)) {
        send(event);
        if (event['type'] === 'goal_created' && event['goal']) {
          createdGoal = event['goal'] as {
            id: string;
            title: string;
            domain: string;
          };
        }
        if (event['type'] === 'done') breakdown_done = true;
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      send({ type: 'error', message });
    }

    // After breakdown: suggest cohorts matching the goal's domain (pure SQL, fast)
    if (createdGoal?.domain) {
      try {
        const suggestedCohorts = await this.cohortService.suggestForGoal(
          createdGoal.domain,
        );
        if (suggestedCohorts.length > 0) {
          send({ type: 'cohort_suggestions', cohorts: suggestedCohorts });
        }
      } catch (err) {
        this.logger.warn(`cohort suggestions failed: ${String(err)}`);
      }
    }

    res.end();

    // Fire-and-forget after stream closes: rebuild match profile + auto-post + agent research
    if (createdGoal && breakdown_done) {
      const goal = createdGoal;
      setImmediate(() => {
        void this.matchProfileBuilder
          .rebuildProfile(user.id)
          .catch((err: unknown) => {
            this.logger.error(
              `rebuildProfile after goal create failed: ${String(err)}`,
            );
          });
      });

      // Trigger proactive agent research for the new goal.
      // The agent will look up the goal's setup milestones (buy equipment, find courses, etc.)
      // and provide specific, personalised recommendations immediately — not wait for morning brief.
      setImmediate(() => {
        void (async () => {
          try {
            // Fetch the goal's Phase 1 milestones to give the agent concrete tasks to research
            const { data: phase1 } = await this.supabase.admin
              .from('goal_phases')
              .select('milestones(title)')
              .eq('goal_id', goal.id)
              .eq('phase_number', 1)
              .maybeSingle();

            const milestoneTitles: string[] = (
              (phase1 as { milestones?: Array<{ title: string }> } | null)
                ?.milestones ?? []
            ).map((m) => m.title);

            const milestoneList = milestoneTitles.length
              ? milestoneTitles.map((t, i) => `${i + 1}. ${t}`).join('\n')
              : '(no milestones yet)';

            // Give the LLM planner the goal context and week-1 milestones — let it
            // decide what kind of research or action is most useful. No hardcoded
            // conditions: the planner knows the difference between "buy a piano",
            // "study chapter 3", "set up a GitHub repo", and "schedule a meeting".
            const researchTask = [
              `I just set a new goal: "${goal.title}".`,
              `Here are my Week 1 milestones:\n${milestoneList}`,
              `Be my proactive execution partner. Look at each milestone and figure out`,
              `what concrete help I need to actually get started. Decide for yourself what`,
              `kind of research or action each milestone needs — don't ask me, just do it.`,
              `Give me specific, actionable output I can act on immediately.`,
            ].join(' ');

            await this.proactiveQueue.add(
              'agent-run',
              {
                userId: user.id,
                task: researchTask,
                goalId: goal.id,
                triggeredAt: new Date().toISOString(),
                // sessionId will be created by the queue processor
              },
              {
                attempts: 2,
                backoff: { type: 'fixed', delay: 3000 },
                removeOnComplete: 50,
                removeOnFail: 100,
              },
            );
            this.logger.log(
              `Queued proactive research agent for goal ${goal.id}`,
            );
          } catch (err) {
            this.logger.warn(
              `Failed to queue agent research for goal ${goal.id}: ${String(err)}`,
            );
          }
        })();
      });

      // Auto-post if share_activity is true (check flag)
      setImmediate(() => {
        void (async () => {
          try {
            const { data: goalRow } = await this.supabase.admin
              .from('user_goals')
              .select('share_activity')
              .eq('id', goal.id)
              .maybeSingle();
            if (
              (goalRow as { share_activity?: boolean } | null)
                ?.share_activity !== false
            ) {
              const { data: profile } = await this.supabase.admin
                .from('public_profiles')
                .select('profile_document')
                .eq('user_id', user.id)
                .maybeSingle();
              const doc =
                (
                  profile as {
                    profile_document?: Record<string, unknown>;
                  } | null
                )?.profile_document ?? {};
              const displayName =
                (doc['display_name'] as string) ?? user.name ?? 'Someone';
              await this.feedService.autoPost(
                user.id,
                displayName,
                'goal_announcement',
                `🎯 ${displayName} started working on "${goal.title}"`,
                goal.domain,
                goal.id,
              );
            }
          } catch (err) {
            this.logger.error(
              `Auto-post after goal create failed: ${String(err)}`,
            );
          }
        })();
      });
    }
  }

  /** GET /api/v1/goals */
  @Get()
  findAll(@CurrentUser() user: AuthUser) {
    return this.goalsService.findAll(user.id);
  }

  /**
   * GET /api/v1/goals/dashboard
   *
   * Returns all active goals with current-week and next-week milestones
   * plus phase progress — used by the multi-goal weekly dashboard.
   *
   * IMPORTANT: Declared before `:id` routes to avoid routing collision.
   */
  @Get('dashboard')
  getDashboard(@CurrentUser() user: AuthUser) {
    return this.goalsService.getDashboard(user.id);
  }

  /**
   * GET /api/v1/goals/:id/breakdown  (Server-Sent Events)
   *
   * Retry endpoint — re-streams breakdown for an already-created goal.
   * Declared BEFORE :id route so "breakdown" is not treated as a UUID.
   */
  @Get(':id/breakdown')
  async breakdown(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Res() res: Response,
  ): Promise<void> {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache,no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders();

    const send = (payload: Record<string, unknown>): void => {
      res.write(`data: ${JSON.stringify(payload)}\n\n`);
    };

    try {
      for await (const payload of this.goalsService.streamBreakdown(
        user.id,
        id,
      )) {
        send(payload);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      send({ type: 'error', message });
    }

    res.end();
  }

  /** GET /api/v1/goals/:id */
  @Get(':id')
  findOne(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.goalsService.findOneWithPhases(user.id, id);
  }

  /** GET /api/v1/goals/:id/stats — rich tracking stats for the goal dashboard */
  @Get(':id/stats')
  goalStats(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.goalsService.getGoalStats(user.id, id);
  }

  /**
   * POST /api/v1/goals/:id/confirm
   * Activates a draft goal once the user approves the generated plan.
   * Changes status from 'draft' → 'active'.
   */
  @Post(':id/confirm')
  @HttpCode(HttpStatus.OK)
  confirmGoal(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.goalsService.confirmGoal(user.id, id);
  }

  /** PATCH /api/v1/goals/:id */
  @Patch(':id')
  update(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateGoalDto,
  ) {
    return this.goalsService.update(user.id, id, dto);
  }

  /** DELETE /api/v1/goals/:id — soft-delete (sets status = 'abandoned'). */
  @Delete(':id')
  @HttpCode(HttpStatus.OK)
  archive(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.goalsService.archive(user.id, id);
  }

  /**
   * PATCH /api/v1/goals/:goalId/milestones/:milestoneId/complete
   *
   * Marks a milestone as completed. Side effects (fire-and-forget):
   *   - SkillTrackerService updates user skill_level (via activity_level_cache + LLM)
   *   - MemoryService extracts and stores the completion as a memory fact
   */
  @Patch(':goalId/milestones/:milestoneId/complete')
  @HttpCode(HttpStatus.OK)
  async completeMilestone(
    @CurrentUser() user: AuthUser,
    @Param('goalId', ParseUUIDPipe) goalId: string,
    @Param('milestoneId', ParseUUIDPipe) milestoneId: string,
  ) {
    const { milestone, domain, subdomain } =
      await this.goalsService.completeMilestone(user.id, goalId, milestoneId);

    // Fire-and-forget: update domain/subdomain skill level (cache-first, LLM fallback)
    void this.skillTracker
      .onMilestoneCompleted(user.id, milestone.title, domain, subdomain)
      .catch((err: unknown) => {
        this.logger.error(
          `Skill tracking failed for milestone "${milestone.title}": ${String(err)}`,
        );
      });

    // Fire-and-forget: rebuild match profile (expertise_embedding updated)
    setImmediate(() => {
      void this.matchProfileBuilder
        .rebuildProfile(user.id)
        .catch((err: unknown) => {
          this.logger.error(
            `rebuildProfile after milestone complete failed: ${String(err)}`,
          );
        });
    });

    // Fire-and-forget: auto-post milestone completion if share_activity
    setImmediate(() => {
      void (async () => {
        try {
          const { data: goalRow } = await this.supabase.admin
            .from('user_goals')
            .select('share_activity, title, domain')
            .eq('id', goalId)
            .maybeSingle();
          const gr = goalRow as {
            share_activity?: boolean;
            title?: string;
            domain?: string;
          } | null;
          if (gr?.share_activity !== false) {
            const { data: profile } = await this.supabase.admin
              .from('public_profiles')
              .select('profile_document')
              .eq('user_id', user.id)
              .maybeSingle();
            const doc =
              (profile as { profile_document?: Record<string, unknown> } | null)
                ?.profile_document ?? {};
            const displayName =
              (doc['display_name'] as string) ?? user.name ?? 'Someone';
            await this.feedService.autoPost(
              user.id,
              displayName,
              'milestone_share',
              `✅ ${displayName} completed "${milestone.title}" on their goal "${gr?.title ?? ''}"`,
              gr?.domain ?? domain,
              goalId,
            );
          }
        } catch (err) {
          this.logger.error(
            `Auto-post after milestone complete failed: ${String(err)}`,
          );
        }
      })();
    });

    return milestone;
  }
}
