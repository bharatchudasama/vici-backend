import { Injectable } from '@nestjs/common';
import { MemoryService } from '../../../memory/memory.service.js';
import { BehavioralSignalService } from '../../../behavioral/behavioral-signal.service.js';
import { AgentToolProvider, tagTool } from '../agent-tool.decorator.js';
import { textResult, errorResult } from '../agent-tool.types.js';
import type { AgentTool } from '../agent-tool.types.js';
import type { AgentContext } from '../../interfaces/agentic.interface.js';

/** Keywords that indicate the agent is asking about scheduling/behavioral patterns */
const BEHAVIORAL_KEYWORDS = [
  'schedule', 'scheduling', 'pattern', 'patterns', 'habit', 'habits',
  'when i work', 'productive', 'productivity', 'peak hours', 'avoid',
  'best time', 'skip', 'skips', 'complete tasks', 'working hours',
  'energy level', 'behavioral',
];

function isBehavioralQuery(query: string): boolean {
  const lower = query.toLowerCase();
  return BEHAVIORAL_KEYWORDS.some((kw) => lower.includes(kw));
}

@Injectable()
@AgentToolProvider({ category: 'memory', optional: false })
export class MemoryTool {
  constructor(
    private readonly memory: MemoryService,
    private readonly behavioralSignal: BehavioralSignalService,
  ) {}

  getTools(): AgentTool[] {
    return [
      tagTool(this.memoryRecallTool(), { category: 'memory', optional: false }),
      tagTool(this.memoryStoreTool(), { category: 'memory', optional: false }),
    ];
  }

  private memoryRecallTool(): AgentTool {
    const memory = this.memory;
    const behavioralSignal = this.behavioralSignal;

    return {
      name: 'memory_recall',
      description:
        "Retrieve relevant facts from the user's long-term memory. Call before starting complex tasks.",
      inputSchema: {
        type: 'object',
        properties: {
          query: {
            type: 'string',
            description:
              'What to search for in memory (e.g., "user preferences", "goal details", "past decisions")',
          },
          limit: {
            type: 'number',
            description: 'Max facts to return (default: 10)',
          },
        },
        required: ['query'],
      },
      riskTier: 0,
      async execute(
        _toolCallId: string,
        params: Record<string, unknown>,
        context: AgentContext,
      ) {
        try {
          const query = params['query'] as string;
          const facts = await memory.retrieveForContext(context.userId, {
            query,
            limit: (params['limit'] as number | undefined) ?? 10,
          });

          // Augment with behavioral profile when query is scheduling-related
          let behavioralSection = '';
          if (isBehavioralQuery(query)) {
            try {
              const profile = await behavioralSignal.loadProfile(context.userId);
              if (profile && profile.sample_size >= 5) {
                const fmtHour = (h: number) =>
                  `${h % 12 === 0 ? 12 : h % 12}${h < 12 ? 'am' : 'pm'}`;
                const lines: string[] = [];
                if (profile.preferred_hours.length > 0)
                  lines.push(`Peak hours: ${profile.preferred_hours.map(fmtHour).join(', ')}`);
                if (profile.skip_hours.length > 0)
                  lines.push(`Skip hours: ${profile.skip_hours.map(fmtHour).join(', ')} (< 30% completion rate)`);
                if (profile.skip_days.length > 0) {
                  const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
                  lines.push(`Low-productivity days: ${profile.skip_days.map((d) => dayNames[d]).join(', ')}`);
                }
                if (profile.avg_completion_day_offset !== 0)
                  lines.push(`Schedule pace: ${profile.avg_completion_day_offset < 0 ? `${Math.abs(profile.avg_completion_day_offset).toFixed(1)} days ahead` : `${profile.avg_completion_day_offset.toFixed(1)} days behind`} on average`);
                lines.push(`High-energy tasks viable: ${profile.high_energy_viable ? 'yes' : 'no'}`);
                if (lines.length > 0) {
                  behavioralSection = `\n\nBehavioral profile (from task completion data, ${profile.sample_size} samples):\n${lines.map((l) => `- ${l}`).join('\n')}`;
                }
              }
            } catch {
              // non-fatal — behavioral profile is best-effort
            }
          }

          if (facts.length === 0 && !behavioralSection) {
            return textResult('No relevant memories found for this query.');
          }

          const memSection = facts.length > 0
            ? `Memory facts:\n${facts.map((f, i) => `${i + 1}. ${f}`).join('\n')}`
            : 'No stored memory facts found for this query.';

          return textResult(memSection + behavioralSection);
        } catch (err) {
          return errorResult(`memory_recall failed: ${(err as Error).message}`);
        }
      },
    };
  }

  private memoryStoreTool(): AgentTool {
    const memory = this.memory;
    return {
      name: 'memory_store',
      description:
        'Store a durable fact about WHO THE USER IS — their background, capabilities, preferences, or life context. ' +
        'ONLY valid examples: "runs 3x/week at 12min/mile", "studying ML at IIT Bombay", "prefers morning work blocks", "allergic to dairy", "AWS SAA exam target: June 2026". ' +
        'NEVER store: task outputs, document titles, what you just created, session results, tool names used, or anything about what the agent did. ' +
        'Ask: "Would this fact still be useful in 6 months to understand this person?" — if no, do NOT call this tool.',
      inputSchema: {
        type: 'object',
        properties: {
          fact: {
            type: 'string',
            description: 'A durable fact about the user as a person. Max 15 words. Lowercase.',
          },
        },
        required: ['fact'],
      },
      riskTier: 1,
      async execute(
        _toolCallId: string,
        params: Record<string, unknown>,
        context: AgentContext,
      ) {
        try {
          await memory.extractAndStore({
            userId: context.userId,
            goalId: context.goalId,
            sourceType: 'profile_update',
            content: params['fact'] as string,
          });
          return textResult(`Stored in memory: "${params['fact'] as string}"`);
        } catch (err) {
          return errorResult(`memory_store failed: ${(err as Error).message}`);
        }
      },
    };
  }
}
