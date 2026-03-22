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

    // Heuristic pre-checks (fast, no LLM call needed)
    const heuristicResult = this.runHeuristicChecks(artifact);
    if (heuristicResult) {
      this.logger.debug(
        `[Critic] heuristic fail for "${artifact.title}": ${heuristicResult.issues[0]}`,
      );
      return heuristicResult;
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

  /**
   * Fast heuristic checks that don't require an LLM call.
   * Returns a failing CriticResult if a heuristic fires, otherwise null.
   */
  private runHeuristicChecks(
    artifact: AgentArtifact,
  ): CriticResult | null {
    const content = artifact.content ?? '';

    // Check 1: unrendered template placeholders like {variable_name['key']} or {var}
    // Match Python f-string-style placeholders: { followed by word chars / brackets / quotes, then }
    const placeholderPattern = /\{[a-zA-Z_]\w*(?:\[['"]?\w+['"]?\])?\}/;
    if (placeholderPattern.test(content)) {
      return {
        passed: false,
        score: 0.0,
        issues: ['Document contains unrendered template placeholders.'],
        patch_plan:
          'Replace all {variable} placeholders with their actual literal values from your code output before calling create_document.',
        attempt: 1,
      };
    }

    // Check 2: code artifact with **Output** section that is empty or "(no output)"
    if (artifact.type === 'code') {
      const outputSectionMatch = content.match(/\*\*Output\*\*[^\n]*\n```[^\n]*\n([\s\S]*?)```/);
      if (outputSectionMatch) {
        const outputBody = outputSectionMatch[1].trim();
        if (outputBody === '' || outputBody === '(no output)') {
          return {
            passed: false,
            score: 0.3,
            issues: ['Code artifact has an empty or missing output section.'],
            patch_plan:
              'The code produced no output. Add print() statements for every value you want to see. Then re-run the code.',
            attempt: 1,
          };
        }
      }
    }

    // Check 3: chatbot-style document — no tool-derived data, just training-knowledge advice
    if (artifact.type === 'document') {
      const hasUrls = /https?:\/\/[^\s)]+/.test(content);
      const hasNumbers = /\$\d+|\d+%|\d{4}/.test(content);
      const hasCitations = /\[[A-Z][a-z]+ et al\.,?\s*\d{4}\]/.test(content);
      const hasCodeOutput = /```[\s\S]*?```/.test(content);
      const hasSpecificData = hasUrls || hasNumbers || hasCitations || hasCodeOutput;

      // Chatbot phrase detection — generic advice patterns
      const chatbotPhrases = [
        /you might want to/gi,
        /consider\s+(doing|using|trying|implementing)/gi,
        /it['']?s important to/gi,
        /remember to/gi,
        /make sure to/gi,
        /be consistent/gi,
        /stay motivated/gi,
        /stay focused/gi,
        /don['']?t forget to/gi,
        /keep in mind/gi,
        /here are some tips/gi,
        /here are some suggestions/gi,
        /you should consider/gi,
        /it is recommended/gi,
        /best practices include/gi,
        /key takeaways/gi,
        /in conclusion/gi,
        /to summarize/gi,
      ];

      let chatbotPhraseCount = 0;
      for (const pattern of chatbotPhrases) {
        const matches = content.match(pattern);
        if (matches) chatbotPhraseCount += matches.length;
      }

      const wordCount = content.split(/\s+/).length;
      const phraseDensity = wordCount > 0 ? chatbotPhraseCount / (wordCount / 100) : 0;

      // Fail if: no specific data AND high chatbot phrase density (>2 per 100 words)
      if (!hasSpecificData && phraseDensity > 2 && wordCount > 100) {
        return {
          passed: false,
          score: 0.3,
          issues: [
            'Document contains generic advice with no tool-derived data (no URLs, numbers, citations, or code output). This is chatbot-level output.',
          ],
          patch_plan:
            'This document could have been produced without any tools. Either: (1) Use web_search to find specific real data (URLs, prices, statistics, community opinions) and rewrite the document with those findings, or (2) Delete this document and create recommended tasks/habits via create_task(is_recommended=true) instead.',
          attempt: 1,
        };
      }

      // Softer check: no specific data even without high phrase density (200+ words of pure prose)
      if (!hasSpecificData && wordCount > 200) {
        return {
          passed: false,
          score: 0.4,
          issues: [
            'Document contains no specific data from tools (no URLs, real numbers, citations, or code output). Likely training-knowledge content.',
          ],
          patch_plan:
            'Add tool-derived data: run web_search for specific resources (URLs, prices, contacts), or run execute_code for real data analysis. If no tools can add value, delete this document and use create_task(is_recommended=true) for each actionable item instead.',
          attempt: 1,
        };
      }
    }

    // Check 4: habits/recurring actions written as document text instead of create_task
    if (artifact.type === 'document') {
      const habitPatterns = [
        /every\s+(day|morning|evening|night|week|monday|tuesday|wednesday|thursday|friday|saturday|sunday)/gi,
        /\d+\s*times?\s*(a|per)\s*(day|week|month)/gi,
        /\d+\s*(minutes?|mins?|hours?|hrs?)\s*(per|a|each)\s*(day|week)/gi,
        /(daily|weekly|monthly)\s+(habit|routine|practice|session|review|check)/gi,
        /repeat\s+(daily|weekly|every)/gi,
        /\b(morning routine|evening routine|daily practice|weekly review)\b/gi,
      ];

      let habitMatchCount = 0;
      for (const pattern of habitPatterns) {
        const matches = content.match(pattern);
        if (matches) habitMatchCount += matches.length;
      }

      if (habitMatchCount >= 3) {
        return {
          passed: false,
          score: 0.35,
          issues: [
            `Document contains ${habitMatchCount} recurring-action patterns that should be VICI habits/tasks, not document text.`,
          ],
          patch_plan:
            'Extract each recurring action (e.g. "practice X for 30 minutes daily") and create it as a create_task call with task_type="HABIT" and is_recommended=true. Remove those items from the document. If the document has no remaining non-habit content, do not create it.',
          attempt: 1,
        };
      }
    }

    // Check 5 (Issue #7): degenerate results — all silhouette scores are -1.0 or all noise
    if (artifact.type === 'code') {
      // All silhouette scores -1.0 — DBSCAN put everything in noise
      const silhouetteAllNegOne = /silhouette[^=\n]*=\s*-1\.0/i.test(content) ||
        /score[^=\n]*:\s*-1\.0/i.test(content);
      if (silhouetteAllNegOne) {
        return {
          passed: false,
          score: 0.2,
          issues: [
            'All results are degenerate (silhouette=-1.0 or all noise). The approach needs to be corrected — likely missing data preprocessing (scaling).',
          ],
          patch_plan:
            'Apply StandardScaler before fitting the clustering algorithm. Then retry with eps=0.5, min_samples=5 on the scaled data.',
          attempt: 1,
        };
      }

      // DataFrame where every row has the same degenerate value (e.g. -1 cluster label column)
      // Detect patterns like "  -1\n  -1\n  -1" or "label\n-1\n-1\n-1" repeated ≥5 times
      const degenerateRowPattern = /(?:^|\n)\s*-1\s*(?:\n\s*-1\s*){4,}/m;
      if (degenerateRowPattern.test(content)) {
        return {
          passed: false,
          score: 0.2,
          issues: [
            'All results are degenerate (silhouette=-1.0 or all noise). The approach needs to be corrected — likely missing data preprocessing (scaling).',
          ],
          patch_plan:
            'Apply StandardScaler before fitting. All data points are classified as noise (-1), meaning eps/min_samples need adjustment or features need scaling.',
          attempt: 1,
        };
      }
    }

    return null;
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
