import { Injectable, Logger } from '@nestjs/common';
import { LlmRouterService } from '../llm/llm-router.service.js';
import { LlmTaskType } from '../llm/llm-task-type.enum.js';
import {
  DOMAIN_PLANNER_SYSTEMS,
  buildDomainPlannerMessage,
} from '../llm/prompts/domain-planner.prompt.js';
import type { TaskCategory, ExecutionBrief, TaskIntent } from './interfaces/agentic.interface.js';

export interface DomainPlannerInput {
  task: string;
  category: TaskCategory;
  intent?: TaskIntent;
  memoryFacts?: string[];
  availableTools?: string[];
  userRole?: string;
  agenticValue?: 'high' | 'medium' | 'low';
}

@Injectable()
export class DomainPlannerService {
  private readonly logger = new Logger(DomainPlannerService.name);

  constructor(private readonly llm: LlmRouterService) {}

  /**
   * Stage 2: generate a focused ExecutionBrief for the executor.
   * Uses o4-mini (AGENT_PROMPT_PLAN) with a category-specific system prompt.
   * Falls back gracefully — returns null on any error (agent uses static prompt instead).
   */
  async plan(input: DomainPlannerInput): Promise<ExecutionBrief | null> {
    try {
      const systemPrompt = DOMAIN_PLANNER_SYSTEMS[input.category];

      const memoryContext =
        input.memoryFacts && input.memoryFacts.length > 0
          ? input.memoryFacts.slice(0, 6).map((f) => `- ${f}`).join('\n')
          : undefined;

      const userMessage = buildDomainPlannerMessage({
        task: input.task,
        category: input.category,
        desiredOutcome: input.intent?.desired_outcome,
        deliverableFormat: input.intent?.deliverable_format,
        constraints: input.intent?.constraints,
        availableTools: input.availableTools ?? [],
        memoryContext,
        userRole: input.userRole,
        agenticValue: input.agenticValue,
      });

      const raw = await this.llm.complete({
        taskType: LlmTaskType.AGENT_PROMPT_PLAN,
        systemPrompt,
        userMessage,
        maxTokens: 4096, // o4-mini uses tokens for internal reasoning before output — 1024 was too tight
      });

      const brief = this.extractBrief(raw, input.category);
      this.logger.debug(
        `DomainPlanner: category=${input.category} strategy="${brief?.strategy?.slice(0, 80)}..."`,
      );
      return brief;
    } catch (err) {
      this.logger.warn(`DomainPlanner failed (non-fatal): ${(err as Error).message}`);
      return null;
    }
  }

  private extractBrief(raw: string, category: TaskCategory): ExecutionBrief | null {
    try {
      // Try code-fenced JSON first
      const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/);
      const jsonStr = fenced ? fenced[1].trim() : this.extractRawJson(raw);

      const parsed = JSON.parse(jsonStr) as Partial<ExecutionBrief>;

      // Validate required fields
      if (!parsed.strategy || !parsed.output_spec) {
        this.logger.warn('DomainPlanner: brief missing required fields');
        return null;
      }

      return {
        category: (parsed.category as TaskCategory) ?? category,
        strategy: parsed.strategy,
        primary_tools: Array.isArray(parsed.primary_tools) ? parsed.primary_tools : [],
        avoid_tools: Array.isArray(parsed.avoid_tools) ? parsed.avoid_tools : [],
        output_spec: {
          format: parsed.output_spec.format ?? 'answer',
          quality_bar: parsed.output_spec.quality_bar ?? 'task completed',
          success_criteria: parsed.output_spec.success_criteria ?? 'user satisfied',
        },
        tone: parsed.tone ?? 'thorough',
        constraints: Array.isArray(parsed.constraints) ? parsed.constraints : [],
        domain_context: parsed.domain_context ?? '',
        estimated_turns: typeof parsed.estimated_turns === 'number' ? parsed.estimated_turns : 8,
      };
    } catch (err) {
      this.logger.warn(`DomainPlanner: failed to parse brief: ${(err as Error).message}`);
      return null;
    }
  }

  private extractRawJson(raw: string): string {
    const start = raw.indexOf('{');
    const end = raw.lastIndexOf('}');
    if (start !== -1 && end !== -1 && end > start) {
      return raw.slice(start, end + 1);
    }
    throw new Error('no JSON object found in domain planner response');
  }
}
