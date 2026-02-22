import {
  Injectable,
  Logger,
  BadRequestException,
  ForbiddenException,
  NotFoundException,
  InternalServerErrorException,
} from '@nestjs/common';
import type { MessageEvent } from '@nestjs/common';
import { SupabaseService } from '../supabase/supabase.service.js';
import { LlmRouterService } from '../llm/llm-router.service.js';
import { LlmTaskType } from '../llm/llm-task-type.enum.js';
import {
  GOAL_VALIDATION_SYSTEM,
  buildGoalValidationUserMessage,
} from '../llm/prompts/goal-validation.prompt.js';
import {
  GOAL_BREAKDOWN_SYSTEM,
  buildGoalBreakdownUserMessage,
} from '../llm/prompts/goal-breakdown.prompt.js';
import type { AuthUser } from '../auth/interfaces/auth-user.interface.js';
import type { CreateGoalDto } from './dto/create-goal.dto.js';
import type { UpdateGoalDto } from './dto/update-goal.dto.js';
import {
  GoalDomain,
  ACTIVE_GOAL_QUOTA,
  type GoalValidationResult,
  type GoalRow,
  type BreakdownPlanJson,
} from './interfaces/goal.interface.js';

@Injectable()
export class GoalsService {
  private readonly logger = new Logger(GoalsService.name);

  constructor(
    private readonly supabase: SupabaseService,
    private readonly llm: LlmRouterService,
  ) {}

  // ── Create ───────────────────────────────────────────────────────────────

  async create(user: AuthUser, dto: CreateGoalDto): Promise<GoalRow> {
    // 1. Validate goal clarity + feasibility + infer domain (single LLM call)
    const validation = await this.validateAndInferGoal(
      dto.title,
      dto.description,
      dto.target_date,
      '', // Memory context injected from Mem0 in Sprint 2
    );

    if (!validation.is_clear) {
      throw new BadRequestException({
        code: 'GOAL_TOO_VAGUE',
        message: 'Your goal needs more specificity. Pick one of these or specify your own:',
        options: [
          ...(validation.clarification_options ?? []),
          'Let me specify something else',
        ],
      });
    }

    if (!validation.is_feasible) {
      throw new BadRequestException({
        code: 'GOAL_NOT_FEASIBLE',
        message: validation.infeasibility_reason,
        suggestion: validation.infeasibility_suggestion,
      });
    }

    // 2. Enforce active goal quota
    await this.enforceQuota(user);

    // 3. Insert goal into DB
    const { data, error } = await this.supabase.admin
      .from('user_goals')
      .insert({
        user_id: user.id,
        title: dto.title.trim(),
        description: dto.description?.trim() ?? null,
        domain: validation.domain,
        subdomain: validation.subdomain ?? null,
        target_date: dto.target_date,
        status: 'active',
      })
      .select()
      .single();

    if (error || !data) {
      this.logger.error(`Goal insert failed: ${error?.message}`);
      throw new InternalServerErrorException('Failed to save goal');
    }

    return data as GoalRow;
  }

  // ── Read ─────────────────────────────────────────────────────────────────

  async findAll(userId: string): Promise<GoalRow[]> {
    const { data, error } = await this.supabase.admin
      .from('user_goals')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false });

    if (error) {
      this.logger.error(`List goals failed: ${error.message}`);
      throw new InternalServerErrorException('Failed to fetch goals');
    }

    return (data ?? []) as GoalRow[];
  }

  async findOne(userId: string, goalId: string): Promise<GoalRow> {
    const { data, error } = await this.supabase.admin
      .from('user_goals')
      .select('*')
      .eq('id', goalId)
      .eq('user_id', userId)
      .single();

    if (error || !data) {
      throw new NotFoundException(`Goal ${goalId} not found`);
    }

    return data as GoalRow;
  }

  async findOneWithPhases(userId: string, goalId: string) {
    const goal = await this.findOne(userId, goalId);

    const { data: phases, error: phaseError } = await this.supabase.admin
      .from('goal_phases')
      .select('*, milestones(*)')
      .eq('goal_id', goalId)
      .order('phase_number', { ascending: true });

    if (phaseError) {
      this.logger.error(`Fetch phases failed: ${phaseError.message}`);
      throw new InternalServerErrorException('Failed to fetch goal phases');
    }

    return { ...goal, phases: phases ?? [] };
  }

  // ── Update ───────────────────────────────────────────────────────────────

  async update(userId: string, goalId: string, dto: UpdateGoalDto): Promise<GoalRow> {
    // Verify ownership first
    await this.findOne(userId, goalId);

    const { data, error } = await this.supabase.admin
      .from('user_goals')
      .update({ ...dto })
      .eq('id', goalId)
      .eq('user_id', userId)
      .select()
      .single();

    if (error || !data) {
      this.logger.error(`Goal update failed: ${error?.message}`);
      throw new InternalServerErrorException('Failed to update goal');
    }

    return data as GoalRow;
  }

  // ── Delete (soft) ────────────────────────────────────────────────────────

  async archive(userId: string, goalId: string): Promise<{ message: string }> {
    await this.findOne(userId, goalId);

    const { error } = await this.supabase.admin
      .from('user_goals')
      .update({ status: 'abandoned' })
      .eq('id', goalId)
      .eq('user_id', userId);

    if (error) {
      throw new InternalServerErrorException('Failed to archive goal');
    }

    return { message: 'Goal archived successfully' };
  }

  // ── AI Breakdown (SSE) ────────────────────────────────────────────────────

  /**
   * AsyncGenerator that streams LLM tokens then emits a final 'done' event
   * with the persisted phases JSON.
   *
   * Wire into an @Sse() controller endpoint and wrap in Observable.
   */
  async *streamBreakdown(
    userId: string,
    goalId: string,
  ): AsyncGenerator<MessageEvent, void, unknown> {
    const goal = await this.findOne(userId, goalId);

    const today = new Date();
    const deadline = new Date(goal.target_date);
    const daysUntilDeadline = Math.max(
      1,
      Math.ceil((deadline.getTime() - today.getTime()) / 86_400_000),
    );

    const userMessage = buildGoalBreakdownUserMessage({
      title: goal.title,
      description: goal.description ?? undefined,
      domain: goal.domain,
      subdomain: goal.subdomain ?? undefined,
      targetDate: goal.target_date,
      daysUntilDeadline,
      userContext: '', // Mem0 context injected in Sprint 2
    });

    const tokens: string[] = [];

    // Stream each token to the SSE client
    for await (const token of this.llm.stream({
      taskType: LlmTaskType.GOAL_BREAKDOWN,
      systemPrompt: GOAL_BREAKDOWN_SYSTEM,
      userMessage,
    })) {
      tokens.push(token);
      yield { data: { type: 'token', text: token } } as MessageEvent;
    }

    // Parse the JSON plan from the accumulated response
    const fullText = tokens.join('');
    const plan = this.extractPlanJson(fullText);

    // Persist phases + milestones to DB
    const savedPhases = await this.savePlan(goalId, plan);

    // Emit final done event with the saved plan
    yield {
      data: { type: 'done', phases: savedPhases },
    } as MessageEvent;
  }

  // ── Private helpers ───────────────────────────────────────────────────────

  private async validateAndInferGoal(
    title: string,
    description: string | undefined,
    targetDate: string,
    userMemoryContext: string,
  ): Promise<GoalValidationResult> {
    const userMessage = buildGoalValidationUserMessage(
      title,
      description,
      targetDate,
      userMemoryContext,
    );

    let raw: string;
    try {
      raw = await this.llm.complete({
        taskType: LlmTaskType.INTENT_CLASSIFY,
        systemPrompt: GOAL_VALIDATION_SYSTEM,
        userMessage,
        maxTokens: 1024,
      });
    } catch (err) {
      this.logger.error(`LLM validation call failed: ${String(err)}`);
      throw new InternalServerErrorException('Goal validation service unavailable');
    }

    let result: GoalValidationResult;
    try {
      // Strip markdown code fences if model wraps output anyway
      const jsonStr = raw.replace(/```json?\n?/g, '').replace(/```/g, '').trim();
      result = JSON.parse(jsonStr) as GoalValidationResult;
    } catch {
      this.logger.error(`Failed to parse validation JSON: ${raw}`);
      throw new InternalServerErrorException('Goal validation returned unexpected format');
    }

    // Coerce domain to valid enum value; default to OTHER on unknown
    const validDomains = Object.values(GoalDomain) as string[];
    if (!validDomains.includes(result.domain as string)) {
      result.domain = GoalDomain.OTHER;
    }

    return result;
  }

  private async enforceQuota(user: AuthUser): Promise<void> {
    const limit = ACTIVE_GOAL_QUOTA[user.subscription_tier] ?? 1;
    if (!isFinite(limit)) return; // Pro/Team/Enterprise — no limit

    const { count, error } = await this.supabase.admin
      .from('user_goals')
      .select('*', { count: 'exact', head: true })
      .eq('user_id', user.id)
      .eq('status', 'active');

    if (error) {
      throw new InternalServerErrorException('Failed to check goal quota');
    }

    if ((count ?? 0) >= limit) {
      throw new ForbiddenException(
        `Free tier allows ${limit} active goal. Upgrade to Pro for unlimited goals.`,
      );
    }
  }

  private extractPlanJson(fullText: string): BreakdownPlanJson {
    const START = 'VICI_JSON_START';
    const END = 'VICI_JSON_END';
    const startIdx = fullText.indexOf(START);
    const endIdx = fullText.indexOf(END);

    if (startIdx === -1 || endIdx === -1 || startIdx >= endIdx) {
      this.logger.error('LLM response missing VICI_JSON sentinels');
      throw new InternalServerErrorException(
        'AI breakdown response was malformed — please try again',
      );
    }

    const jsonStr = fullText.slice(startIdx + START.length, endIdx).trim();
    try {
      return JSON.parse(jsonStr) as BreakdownPlanJson;
    } catch {
      this.logger.error(`JSON parse failed. Raw: ${jsonStr.slice(0, 200)}`);
      throw new InternalServerErrorException(
        'AI breakdown response contained invalid JSON — please try again',
      );
    }
  }

  private async savePlan(goalId: string, plan: BreakdownPlanJson) {
    const savedPhases = [];

    for (const phase of plan.phases) {
      // Cap at 52 phases
      if (phase.phase_number > 52) break;

      const { data: phaseRow, error: phaseError } = await this.supabase.admin
        .from('goal_phases')
        .insert({
          goal_id: goalId,
          phase_number: phase.phase_number,
          title: phase.title,
          description: phase.description,
          estimated_duration_days: phase.estimated_duration_days,
          status: phase.phase_number === 1 ? 'active' : 'pending',
        })
        .select()
        .single();

      if (phaseError || !phaseRow) {
        this.logger.error(`Phase insert failed: ${phaseError?.message}`);
        continue;
      }

      const milestoneInserts = phase.milestones.map((m) => ({
        phase_id: (phaseRow as { id: string }).id,
        title: m.title,
        description: m.description ?? null,
        effort_score: Math.min(5, Math.max(1, m.effort_score)),
      }));

      const { data: milestones, error: msError } = await this.supabase.admin
        .from('milestones')
        .insert(milestoneInserts)
        .select();

      if (msError) {
        this.logger.error(`Milestone insert failed: ${msError.message}`);
      }

      savedPhases.push({ ...phaseRow, milestones: milestones ?? [] });
    }

    return savedPhases;
  }

}
