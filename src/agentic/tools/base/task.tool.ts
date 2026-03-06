import { Injectable } from '@nestjs/common';
import { SupabaseService } from '../../../supabase/supabase.service.js';
import { AgentToolProvider, tagTool } from '../agent-tool.decorator.js';
import { textResult, errorResult } from '../agent-tool.types.js';
import type { AgentTool } from '../agent-tool.types.js';
import type { AgentContext } from '../../interfaces/agentic.interface.js';

@Injectable()
@AgentToolProvider({ category: 'task', optional: false })
export class TaskTool {
  constructor(private readonly supabase: SupabaseService) {}

  getTools(): AgentTool[] {
    return [
      tagTool(this.taskListTool(), { category: 'task', optional: false }),
      tagTool(this.goalContextTool(), { category: 'task', optional: false }),
      tagTool(this.userProfileTool(), { category: 'task', optional: false }),
      tagTool(this.markTaskCompleteTool(), {
        category: 'task',
        optional: true,
      }),
    ];
  }

  private taskListTool(): AgentTool {
    const supabase = this.supabase;
    return {
      name: 'task_list',
      description:
        "List the user's current tasks and habits for today or this week.",
      inputSchema: {
        type: 'object',
        properties: {
          status: {
            type: 'string',
            enum: ['pending', 'completed', 'all'],
            description: 'Filter by status (default: pending)',
          },
          limit: {
            type: 'number',
            description: 'Max tasks to return (default: 20)',
          },
        },
        required: [],
      },
      riskTier: 0,
      async execute(
        _toolCallId: string,
        params: Record<string, unknown>,
        context: AgentContext,
      ) {
        const status = (params['status'] as string | undefined) ?? 'pending';
        const limit = Math.min(
          50,
          (params['limit'] as number | undefined) ?? 20,
        );

        try {
          let query = supabase.admin
            .from('tasks')
            .select('id, title, task_type, status, due_at, milestone_id')
            .eq('user_id', context.userId)
            .order('due_at', { ascending: true, nullsFirst: false })
            .limit(limit);

          if (status !== 'all') {
            query = query.eq('status', status);
          }

          const { data, error } = await query;

          if (error) return errorResult(`task_list failed: ${error.message}`);

          if (!data || data.length === 0) {
            return textResult(`No ${status} tasks found.`);
          }

          const lines = (
            data as Array<{
              id: string;
              title: string;
              task_type: string;
              status: string;
              due_at?: string;
            }>
          ).map(
            (t) =>
              `- [${t.status}] ${t.title} (${t.task_type})${t.due_at ? ` — due ${t.due_at}` : ''}`,
          );

          return textResult(`Tasks (${data.length}):\n${lines.join('\n')}`);
        } catch (err) {
          return errorResult(`task_list failed: ${(err as Error).message}`);
        }
      },
    };
  }

  private goalContextTool(): AgentTool {
    const supabase = this.supabase;
    return {
      name: 'goal_context',
      description:
        "Retrieve the user's active goals with their phases and milestones.",
      inputSchema: {
        type: 'object',
        properties: {
          goal_id: {
            type: 'string',
            description:
              'Specific goal ID (optional — returns all active goals if omitted)',
          },
        },
        required: [],
      },
      riskTier: 0,
      async execute(
        _toolCallId: string,
        params: Record<string, unknown>,
        context: AgentContext,
      ) {
        try {
          let goalsQuery = supabase.admin
            .from('user_goals')
            .select('id, title, description, domain, status, target_date')
            .eq('user_id', context.userId)
            .eq('status', 'active');

          if (params['goal_id']) {
            goalsQuery = goalsQuery.eq('id', params['goal_id'] as string);
          }

          const { data: goals, error } = await goalsQuery.limit(5);

          if (error)
            return errorResult(`goal_context failed: ${error.message}`);
          if (!goals || goals.length === 0)
            return textResult('No active goals found.');

          const lines: string[] = [];
          for (const goal of goals as Array<{
            id: string;
            title: string;
            description?: string;
            domain: string;
            status: string;
            target_date?: string;
          }>) {
            lines.push(`## Goal: ${goal.title}`);
            lines.push(`ID: ${goal.id}`);
            lines.push(`Domain: ${goal.domain} | Status: ${goal.status}`);
            if (goal.target_date) lines.push(`Target: ${goal.target_date}`);
            if (goal.description)
              lines.push(`Description: ${goal.description}`);

            // Fetch phases
            const { data: phases } = await supabase.admin
              .from('goal_phases')
              .select('phase_number, title, status')
              .eq('goal_id', goal.id)
              .order('phase_number');

            if (phases && phases.length > 0) {
              lines.push('Phases:');
              for (const p of phases as Array<{
                phase_number: number;
                title: string;
                status: string;
              }>) {
                lines.push(`  ${p.phase_number}. ${p.title} [${p.status}]`);
              }
            }

            lines.push('');
          }

          return textResult(lines.join('\n'));
        } catch (err) {
          return errorResult(`goal_context failed: ${(err as Error).message}`);
        }
      },
    };
  }

  private userProfileTool(): AgentTool {
    const supabase = this.supabase;
    return {
      name: 'user_profile',
      description:
        "Get the user's profile including name, skill level, and preferences.",
      inputSchema: { type: 'object', properties: {}, required: [] },
      riskTier: 0,
      async execute(
        _toolCallId: string,
        _params: Record<string, unknown>,
        context: AgentContext,
      ) {
        try {
          const { data, error } = await supabase.admin
            .from('user_profiles')
            .select('display_name, skill_level, timezone, subscription_tier')
            .eq('user_id', context.userId)
            .single();

          if (error || !data) return textResult('User profile not found.');

          const profile = data as {
            display_name?: string;
            skill_level?: number;
            timezone?: string;
            subscription_tier?: string;
          };

          return textResult(
            `User Profile:\n` +
              `Name: ${profile.display_name ?? 'Unknown'}\n` +
              `Skill Level: ${profile.skill_level ?? 0}/100\n` +
              `Timezone: ${profile.timezone ?? 'UTC'}\n` +
              `Plan: ${profile.subscription_tier ?? 'free'}`,
          );
        } catch (err) {
          return errorResult(`user_profile failed: ${(err as Error).message}`);
        }
      },
    };
  }

  private markTaskCompleteTool(): AgentTool {
    const supabase = this.supabase;
    return {
      name: 'mark_task_complete',
      description: "Mark a task as completed in the user's task list.",
      inputSchema: {
        type: 'object',
        properties: {
          task_id: {
            type: 'string',
            description: 'Task ID to mark as complete',
          },
        },
        required: ['task_id'],
      },
      riskTier: 1,
      requiresPermission: 'task_write_enabled',
      async execute(
        _toolCallId: string,
        params: Record<string, unknown>,
        context: AgentContext,
      ) {
        try {
          const { error } = await supabase.admin
            .from('tasks')
            .update({
              status: 'completed',
              completed_at: new Date().toISOString(),
            })
            .eq('id', params['task_id'] as string)
            .eq('user_id', context.userId);

          if (error)
            return errorResult(`mark_task_complete failed: ${error.message}`);

          return textResult(
            `Task ${params['task_id'] as string} marked as completed.`,
          );
        } catch (err) {
          return errorResult(
            `mark_task_complete failed: ${(err as Error).message}`,
          );
        }
      },
    };
  }
}
