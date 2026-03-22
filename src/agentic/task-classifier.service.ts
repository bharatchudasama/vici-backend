import { Injectable, Logger } from '@nestjs/common';
import { LlmRouterService } from '../llm/llm-router.service.js';
import { LlmTaskType } from '../llm/llm-task-type.enum.js';
import {
  TASK_CLASSIFIER_SYSTEM,
  buildTaskClassifierMessage,
} from '../llm/prompts/task-classifier.prompt.js';
import type { TaskCategory, AgenticValue } from './interfaces/agentic.interface.js';
import { INTEGRATION_CAPABILITIES } from './interfaces/agentic.interface.js';

export interface ClassifyResult {
  category: TaskCategory;
  rationale: string;
  agentic_value: AgenticValue;
}

const VALID_AGENTIC_VALUES = new Set<AgenticValue>(['high', 'medium', 'low']);

const VALID_CATEGORIES = new Set<TaskCategory>([
  'RESEARCH_SYNTHESIS',
  'DOCUMENT_CREATION',
  'EMAIL_COMMUNICATION',
  'CODE_AND_DATA',
  'GOAL_AND_TASK_MGMT',
  'MEDIA_AND_CONTENT',
  'FILE_AND_SEARCH',
  'INTEGRATION_ACTION',
  'SCHEDULING_PLANNING',
  'LEARNING_EDUCATION',
  'HEALTH_FITNESS',
  'DATA_ANALYSIS_REPORT',
  'GENERAL',
]);

// GENERAL is the fallback — it uses the first-principles planner prompt
// which handles any task well, including unknown domains
const DEFAULT_CATEGORY: TaskCategory = 'GENERAL';

@Injectable()
export class TaskClassifierService {
  private readonly logger = new Logger(TaskClassifierService.name);

  constructor(private readonly llm: LlmRouterService) {}

  /**
   * Deterministic pre-check: catch obviously low-value tasks before wasting an LLM call.
   * Returns a ClassifyResult if the task is clearly low-value, or null to proceed to LLM.
   *
   * These patterns detect tasks where the agent's tools (web_search, execute_code, etc.)
   * cannot add value beyond what any chatbot could produce from training knowledge.
   */
  private preCheckLowValue(task: string): ClassifyResult | null {
    const lower = task.toLowerCase();

    // Physical/manual tasks — agent cannot physically do anything
    const physicalPatterns = [
      /\b(?:set up|setup|arrange|organize|clean|declutter|prepare|tidy)\b.*\b(?:space|room|desk|environment|area|workspace|station|corner)\b/i,
      /\b(?:comfortable|distraction.free|ergonomic)\b.*\b(?:environment|space|setup|area)\b/i,
      /\b(?:adjust|position|arrange)\b.*\b(?:chair|seat|bench|keyboard|instrument|monitor|screen)\b/i,
    ];

    // Pure practice/exercise tasks — agent cannot practice for the user
    const practicePatterns = [
      /\b(?:practice|drill|rehearse|exercise|warm.?up)\b.*\b(?:scales?|chords?|arpeggios?|exercises?|coordination|technique|finger|hand|posture|form)\b/i,
      /\b(?:hand|finger)\b.*\b(?:coordination|independence|exercises?|positioning|movement)\b/i,
      /\b(?:practice|apply|explore)\b.*\b(?:dynamics?|articulation|tempo|rhythm|staccato|legato)\b/i,
    ];

    // Physical activity execution — agent cannot run/workout for the user
    const fitnessPhysicalPatterns = [
      /\b(?:complete|do|finish|go for|run|jog|cycle|swim|walk)\b.*\b(?:\d+\s*(?:k|km|kilometers?|miles?|m)\b|5k|10k|half.?marathon|marathon|training\s+run|long\s+run|easy\s+run|tempo\s+run|interval|workout|session)\b/i,
      /\b(?:complete|do|finish)\b.*\b(?:today[''']?s\s+)?(?:run|workout|training|session|exercise)\b/i,
    ];

    // Self-reflection tasks — requires human introspection
    const reflectionPatterns = [
      /\b(?:reflect|journal|self.assess|evaluate your|assess your|review your)\b.*\b(?:progress|performance|growth|learning|practice|journey)\b/i,
    ];

    for (const pattern of physicalPatterns) {
      if (pattern.test(task)) {
        return {
          category: 'GENERAL',
          rationale: 'Physical/manual task — agent tools cannot add value',
          agentic_value: 'low',
        };
      }
    }

    for (const pattern of practicePatterns) {
      if (pattern.test(task)) {
        // Exception: if the task mentions finding/searching for resources, it's tool-actionable
        if (/\b(?:find|search|compare|buy|purchase|review|recommend|best|top)\b/i.test(lower)) {
          return null; // let LLM classify — might be medium/high
        }
        return {
          category: 'LEARNING_EDUCATION',
          rationale: 'Practice/exercise task — requires physical human action, not tool assistance',
          agentic_value: 'low',
        };
      }
    }

    for (const pattern of fitnessPhysicalPatterns) {
      if (pattern.test(task)) {
        // Exception: if the task mentions finding/buying gear or searching for races, it's tool-actionable
        if (/\b(?:find|search|compare|buy|purchase|review|recommend|best|top|register|sign.?up|race.?event|event)\b/i.test(lower)) {
          return null; // let LLM classify — might be medium/high
        }
        return {
          category: 'HEALTH_FITNESS',
          rationale: 'Physical activity execution — agent cannot run/workout for the user',
          agentic_value: 'low',
        };
      }
    }

    for (const pattern of reflectionPatterns) {
      if (pattern.test(task)) {
        return {
          category: 'GENERAL',
          rationale: 'Self-reflection task — requires human introspection, not tool assistance',
          agentic_value: 'low',
        };
      }
    }

    return null; // proceed to LLM classification
  }

  /**
   * Stage 1: classify task into one of 13 TaskCategory values + agentic_value assessment.
   * Runs in parallel with memory fetch — never blocks the agent loop.
   * Falls back to GENERAL with 'medium' agentic value on any error.
   *
   * @param enabledIntegrations - user's active integrations, used to boost agentic_value
   *   when tools can pull real data (e.g. Strava workout data for fitness tasks)
   */
  async classify(task: string, enabledIntegrations?: string[]): Promise<ClassifyResult> {
    // Fast deterministic check first — skip LLM for obviously low-value tasks
    const preCheck = this.preCheckLowValue(task);
    if (preCheck) {
      this.logger.log(`TaskClassifier: pre-check → ${preCheck.agentic_value} (${preCheck.rationale})`);
      return preCheck;
    }
    try {
      // Build integration capability context for the classifier
      const integrationContext = this.buildIntegrationContext(enabledIntegrations);

      const raw = await this.llm.complete({
        taskType: LlmTaskType.TASK_CLASSIFY,
        systemPrompt: TASK_CLASSIFIER_SYSTEM,
        userMessage: buildTaskClassifierMessage(task, integrationContext),
        maxTokens: 192,
      });

      // Parse JSON — handle possible markdown wrappers
      const jsonStr = raw
        .replace(/^```(?:json)?\s*/i, '')
        .replace(/```\s*$/, '')
        .trim();
      const parsed = JSON.parse(jsonStr) as {
        category?: string;
        rationale?: string;
        agentic_value?: string;
      };

      const category = (parsed.category ?? '').toUpperCase() as TaskCategory;
      if (!VALID_CATEGORIES.has(category)) {
        this.logger.warn(`TaskClassifier: unknown category "${parsed.category}" — using default`);
        return { category: DEFAULT_CATEGORY, rationale: parsed.rationale ?? '', agentic_value: 'medium' };
      }

      const rawValue = (parsed.agentic_value ?? '').toLowerCase() as AgenticValue;
      const agentic_value = VALID_AGENTIC_VALUES.has(rawValue) ? rawValue : 'medium';

      return { category, rationale: parsed.rationale ?? '', agentic_value };
    } catch (err) {
      this.logger.warn(`TaskClassifier failed (non-fatal): ${(err as Error).message}`);
      return { category: DEFAULT_CATEGORY, rationale: '', agentic_value: 'medium' };
    }
  }

  /**
   * Build a compact string describing what the agent can do with the user's integrations.
   * Injected into the classifier so it can boost agentic_value when integrations unlock real data.
   */
  private buildIntegrationContext(enabledIntegrations?: string[]): string | undefined {
    if (!enabledIntegrations || enabledIntegrations.length === 0) return undefined;

    const lines: string[] = [];
    for (const key of enabledIntegrations) {
      const cap = INTEGRATION_CAPABILITIES[key];
      if (cap) {
        lines.push(`- ${cap.label}: ${cap.agentic_boost}`);
      }
    }
    return lines.length > 0 ? lines.join('\n') : undefined;
  }
}
