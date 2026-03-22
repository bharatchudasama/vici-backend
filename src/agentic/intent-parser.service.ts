import { Injectable, Logger } from '@nestjs/common';
import { LlmRouterService } from '../llm/llm-router.service.js';
import { LlmTaskType } from '../llm/llm-task-type.enum.js';
import {
  INTENT_PARSER_SYSTEM,
  buildIntentParserMessage,
} from '../llm/prompts/intent-parser.prompt.js';
import type { TaskIntent } from './interfaces/agentic.interface.js';

@Injectable()
export class IntentParserService {
  private readonly logger = new Logger(IntentParserService.name);

  constructor(private readonly llm: LlmRouterService) {}

  /**
   * Parse a raw task string into a structured TaskIntent.
   * Uses OpenAI gpt-4o-mini (Tier 2) for fast, cheap structured output.
   * Falls back to a sensible default if parsing fails.
   */
  async parse(task: string): Promise<TaskIntent> {
    try {
      const raw = await this.llm.complete({
        taskType: LlmTaskType.INTENT_PARSE,
        systemPrompt: INTENT_PARSER_SYSTEM,
        userMessage: buildIntentParserMessage(task),
        maxTokens: 512,
      });

      const parsed = JSON.parse(this.extractJson(raw)) as Partial<TaskIntent>;
      const intent = this.validate(parsed, task);
      this.logger.debug(
        `[IntentParser] outcome="${intent.desired_outcome}" complexity=${intent.estimated_complexity} format=${intent.deliverable_format}`,
      );
      return intent;
    } catch (err) {
      this.logger.warn(
        `Intent parsing failed, using defaults: ${(err as Error).message}`,
      );
      return this.buildDefault(task);
    }
  }

  private validate(
    parsed: Partial<TaskIntent>,
    originalTask: string,
  ): TaskIntent {
    const validFormats = [
      'document',
      'email',
      'code',
      'data',
      'action',
      'answer',
    ];
    const validRisks = ['low', 'medium', 'high', 'critical'];

    return {
      desired_outcome: parsed.desired_outcome ?? originalTask,
      constraints: Array.isArray(parsed.constraints) ? parsed.constraints : [],
      deadline: parsed.deadline ?? undefined,
      risk_level: validRisks.includes(parsed.risk_level ?? '')
        ? (parsed.risk_level as TaskIntent['risk_level'])
        : 'low',
      deliverable_format: validFormats.includes(parsed.deliverable_format ?? '')
        ? (parsed.deliverable_format as TaskIntent['deliverable_format'])
        : 'document',
      required_capabilities: Array.isArray(parsed.required_capabilities)
        ? parsed.required_capabilities
        : [],
      estimated_complexity: ([1, 2, 3] as const).includes(
        parsed.estimated_complexity as 1 | 2 | 3,
      )
        ? (parsed.estimated_complexity as 1 | 2 | 3)
        : 2,
      domain: parsed.domain ?? 'general',
      user_role: (['student', 'professional', 'researcher', 'founder', 'athlete', 'creator', 'general'] as const).includes(
        parsed.user_role as 'student' | 'professional' | 'researcher' | 'founder' | 'athlete' | 'creator' | 'general',
      )
        ? (parsed.user_role as TaskIntent['user_role'])
        : 'general',
    };
  }

  private buildDefault(task: string): TaskIntent {
    return {
      desired_outcome: task,
      constraints: [],
      risk_level: 'low',
      deliverable_format: 'document',
      required_capabilities: [],
      estimated_complexity: 2,
      domain: 'general',
      user_role: 'general' as const,
    };
  }

  private extractJson(raw: string): string {
    // Strip markdown fences if present
    const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/);
    if (fenced) return fenced[1].trim();
    // Find first { ... } block
    const start = raw.indexOf('{');
    const end = raw.lastIndexOf('}');
    if (start !== -1 && end !== -1) return raw.slice(start, end + 1);
    return raw.trim();
  }
}
