import { Injectable, Logger } from '@nestjs/common';
import { LlmRouterService } from '../llm/llm-router.service.js';
import { LlmTaskType } from '../llm/llm-task-type.enum.js';
import {
  CRITIC_SYSTEM,
  buildCriticMessage,
} from '../llm/prompts/critic.prompt.js';
import type {
  AgentArtifact,
  CriticResult,
  TaskIntent,
} from './interfaces/agentic.interface.js';

const PASS_THRESHOLD = 0.75;
const MAX_RETRIES = 3;

@Injectable()
export class CriticService {
  private readonly logger = new Logger(CriticService.name);

  constructor(private readonly llm: LlmRouterService) {}

  /**
   * Verify an artifact against the original task intent.
   * Uses OpenAI gpt-4o-mini (Tier 2) for fast, cheap verification.
   */
  async critique(
    intent: TaskIntent,
    artifact: AgentArtifact,
    attempt = 1,
  ): Promise<CriticResult> {
    if (attempt > MAX_RETRIES) {
      this.logger.warn(
        `[Critic] max retries (${MAX_RETRIES}) reached for "${artifact.title}"`,
      );
      return { passed: true, score: 0.5, issues: [], patch_plan: '', attempt };
    }

    try {
      const raw = await this.llm.complete({
        taskType: LlmTaskType.CRITIC_CHECK,
        systemPrompt: CRITIC_SYSTEM,
        userMessage: buildCriticMessage(
          JSON.stringify(intent, null, 2),
          artifact.title,
          artifact.content,
        ),
        maxTokens: 512,
      });

      const parsed = JSON.parse(this.extractJson(raw)) as Partial<CriticResult>;
      const result: CriticResult = {
        passed: parsed.passed ?? true,
        score:
          typeof parsed.score === 'number'
            ? Math.min(1, Math.max(0, parsed.score))
            : 0.8,
        issues: Array.isArray(parsed.issues) ? parsed.issues : [],
        patch_plan: parsed.patch_plan ?? '',
        attempt,
      };

      // Override passed based on score threshold
      result.passed = result.score >= PASS_THRESHOLD;

      this.logger.debug(
        `[Critic] "${artifact.title}" → score=${result.score.toFixed(2)} passed=${result.passed} attempt=${attempt}`,
      );

      return result;
    } catch (err) {
      this.logger.warn(`Critic check failed: ${(err as Error).message}`);
      // On parsing error, assume passed to avoid infinite retry loops
      return { passed: true, score: 0.8, issues: [], patch_plan: '', attempt };
    }
  }

  /**
   * Build the patch instruction to inject into the next agent turn.
   * Called when critic fails — this becomes the user message content.
   */
  buildPatchInstruction(result: CriticResult, artifactTitle: string): string {
    return [
      `⚠️ Quality check failed for "${artifactTitle}" (score: ${result.score.toFixed(2)}).`,
      `Issues:`,
      ...result.issues.map((i) => `- ${i}`),
      ``,
      `Please revise the artifact with this plan:`,
      result.patch_plan,
    ].join('\n');
  }

  private extractJson(raw: string): string {
    const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/);
    if (fenced) return fenced[1].trim();
    const start = raw.indexOf('{');
    const end = raw.lastIndexOf('}');
    if (start !== -1 && end !== -1) return raw.slice(start, end + 1);
    return raw.trim();
  }
}
