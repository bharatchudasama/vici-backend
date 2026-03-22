import { Injectable } from '@nestjs/common';
import { AgentToolProvider, tagTool } from '../agent-tool.decorator.js';
import { textResult, errorResult } from '../agent-tool.types.js';
import type { AgentTool } from '../agent-tool.types.js';
import type { AgentContext } from '../../interfaces/agentic.interface.js';
import { IntegrationReaderService } from '../../../integrations/integration-reader.service.js';
import { OAuthService } from '../../../integrations/oauth.service.js';

@Injectable()
@AgentToolProvider({ category: 'integration', optional: true })
export class IntegrationTool {
  constructor(
    private readonly reader: IntegrationReaderService,
    private readonly oauth: OAuthService,
  ) {}

  getTools(): AgentTool[] {
    return [
      tagTool(this.integrationReadTool(), { category: 'integration', optional: true }),
    ];
  }

  private integrationReadTool(): AgentTool {
    const reader = this.reader;
    const oauth = this.oauth;

    return {
      name: 'integration_read',
      description:
        "Read data from the user's connected external integrations (GitHub, Strava, Google Calendar, Notion, Linear). " +
        'Use this to check recent activity, calendar availability, or task status from third-party tools. ' +
        'Pass provider="all" to read all connected integrations at once.',
      riskTier: 0,
      inputSchema: {
        type: 'object',
        properties: {
          provider: {
            type: 'string',
            enum: ['github', 'strava', 'google_calendar', 'notion', 'linear', 'all'],
            description: 'Which integration to read. Use "all" to fetch all connected providers.',
          },
          days: {
            type: 'number',
            description: 'Number of days of history to fetch (default: 30 for activity data, 7 for calendar)',
          },
        },
        required: ['provider'],
      },
      execute: async (_toolCallId: string, input: Record<string, unknown>, context: AgentContext) => {
        const provider = input.provider as string;
        const days = typeof input.days === 'number' ? input.days : undefined;
        const userId = context.userId;

        try {
          const connectedProviders = await oauth.getConnectedProviders(userId);

          if (connectedProviders.length === 0) {
            return textResult('No integrations connected. The user has not connected any external tools.');
          }

          const toRead = provider === 'all' ? connectedProviders : [provider as string];
          const parts: string[] = [];

          for (const p of toRead) {
            if (!connectedProviders.includes(p as never)) {
              parts.push(`${p}: not connected`);
              continue;
            }

            if (p === 'github') {
              const data = await reader.readGithubActivity(userId, days ?? 30);
              if (!data) { parts.push('github: unavailable'); continue; }
              parts.push(
                `GitHub (last ${days ?? 30} days):\n` +
                `  Commits: ${data.commits_total}\n` +
                `  PRs merged: ${data.prs_merged}\n` +
                `  Active repos: ${data.repos_active.slice(0, 5).join(', ') || 'none'}\n` +
                `  Push events: ${data.pushes.length}`,
              );
            } else if (p === 'strava') {
              const data = await reader.readStravaHistory(userId, days ?? 30);
              if (!data) { parts.push('strava: unavailable'); continue; }
              parts.push(
                `Strava (last ${days ?? 30} days):\n` +
                `  Activities: ${data.total_activities}\n` +
                `  Total distance: ${data.total_distance_km} km\n` +
                `  Types: ${[...new Set(data.activities.map((a) => a.type))].join(', ') || 'none'}`,
              );
            } else if (p === 'google_calendar') {
              const data = await reader.readGoogleCalendarEvents(userId, days ?? 7);
              if (!data) { parts.push('google_calendar: unavailable'); continue; }
              parts.push(
                `Google Calendar (next ${days ?? 7} days):\n` +
                `  Events: ${data.events_count}\n` +
                `  Focus hours available: ${data.focus_hours_available}h\n` +
                `  Busy blocks: ${data.busy_blocks.slice(0, 5).map((b) => `${b.summary} (${b.start.slice(0, 16)})`).join(', ') || 'none'}`,
              );
            } else if (p === 'notion') {
              const data = await reader.readNotionTasks(userId);
              if (!data) { parts.push('notion: unavailable'); continue; }
              const byStatus = data.tasks.reduce<Record<string, number>>((acc, t) => {
                acc[t.status] = (acc[t.status] ?? 0) + 1;
                return acc;
              }, {});
              parts.push(
                `Notion:\n` +
                `  Tasks: ${data.tasks.length}\n` +
                `  By status: ${Object.entries(byStatus).map(([s, c]) => `${s}=${c}`).join(', ') || 'none'}`,
              );
            } else if (p === 'linear') {
              const data = await reader.readLinearIssues(userId);
              if (!data) { parts.push('linear: unavailable'); continue; }
              parts.push(
                `Linear:\n` +
                `  Total assigned: ${data.issues.length}\n` +
                `  Completed this week: ${data.completed_this_week}\n` +
                `  In progress: ${data.in_progress}`,
              );
            }
          }

          return textResult(parts.join('\n\n'));
        } catch (err) {
          return errorResult(`integration_read failed: ${(err as Error).message}`);
        }
      },
    };
  }
}
