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
      tagTool(this.markTaskCompleteTool(), { category: 'task', optional: true }),
      tagTool(this.createTaskTool(), { category: 'task', optional: true }),
      tagTool(this.markMilestoneCompleteTool(), { category: 'task', optional: true }),
      tagTool(this.updateGoalProgressTool(), { category: 'task', optional: true }),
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
            .select('task_id, title, task_type, status, due_at')
            .eq('user_id', context.userId)
            .order('due_at', { ascending: true, nullsFirst: false })
            .limit(limit);

          // Map friendly status names to DB enum values
          if (status === 'pending') {
            query = query.eq('status', 'TODO');
          } else if (status === 'completed') {
            query = query.eq('status', 'DONE');
          }
          // 'all' → no filter

          const { data, error } = await query;

          if (error) return errorResult(`task_list failed: ${error.message}`);

          if (!data || data.length === 0) {
            return textResult(`No ${status} tasks found.`);
          }

          const lines = (
            data as Array<{
              task_id: string;
              title: string;
              task_type: string;
              status: string;
              due_at?: string;
            }>
          ).map(
            (t) =>
              `- [${t.task_id}] [${t.status}] ${t.title} (${t.task_type})${t.due_at ? ` — due ${t.due_at}` : ''}`,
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
          // DELIVERABLE GATE: block completion if no deliverable was produced this session.
          // Accepts: artifacts (create_document/execute_code/draft_email) OR recommended tasks (create_task with is_recommended).
          const { data: sessionRow } = await supabase.admin
            .from('agent_sessions')
            .select('artifacts, created_at')
            .eq('id', context.sessionId)
            .single();

          const sessionData = sessionRow as { artifacts?: unknown[]; created_at?: string } | null;
          const sessionArtifacts = sessionData?.artifacts ?? [];

          // Check if recommended tasks were created during this session
          let hasRecommendedTasks = false;
          if (sessionArtifacts.length === 0 && sessionData?.created_at) {
            const { data: recTasks } = await supabase.admin
              .from('tasks')
              .select('task_id')
              .eq('user_id', context.userId)
              .eq('is_recommended', true)
              .gte('created_at', sessionData.created_at)
              .limit(1);
            hasRecommendedTasks = (recTasks ?? []).length > 0;
          }

          if (sessionArtifacts.length === 0 && !hasRecommendedTasks) {
            return textResult(
              'BLOCKED: You have not produced any deliverable yet. ' +
              'Either call create_document with tool-gathered findings, or call create_task with is_recommended=true for actionable items. ' +
              'Then you can mark the task complete.',
            );
          }

          const { error } = await supabase.admin
            .from('tasks')
            .update({
              status: 'DONE',
              completed_at: new Date().toISOString(),
            })
            .eq('task_id', params['task_id'] as string)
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

  private createTaskTool(): AgentTool {
    const supabase = this.supabase;
    return {
      name: 'create_task',
      description:
        'Create a task or habit in the VICI app. ' +
        'Use is_recommended=true when creating items from a study schedule, habit guide, workout plan, or any structured plan you are generating — these appear in the user\'s Recommendations inbox for one-tap accept/keep or dismiss. ' +
        'Use is_recommended=false (default) only when the user explicitly asks to add a specific new task. ' +
        'For plans with 3-10 items, create them all with is_recommended=true. For larger plans, create the top 5 highest-priority items. ' +
        'Set task_type="HABIT" for recurring daily/weekly actions.',
      inputSchema: {
        type: 'object',
        properties: {
          goal_id: {
            type: 'string',
            description: 'Goal ID to associate this task with (optional)',
          },
          title: {
            type: 'string',
            description: 'Task title (short, action-oriented)',
          },
          description: {
            type: 'string',
            description: 'Brief description of what this task involves (optional)',
          },
          task_type: {
            type: 'string',
            enum: ['TASK', 'HABIT'],
            description: 'TASK = one-time (binary done/not done). HABIT = recurring (daily reading, daily run, etc.).',
          },
          due_at: {
            type: 'string',
            description: 'ISO datetime for when this task is due (optional)',
          },
          is_recommended: {
            type: 'boolean',
            description:
              'Set to true when this task comes from a plan, schedule, or guide you are generating (not explicitly requested by the user). ' +
              'Recommended tasks appear in the Recommendations inbox — NOT the active task list — until the user accepts them. ' +
              'Default: false.',
          },
        },
        required: ['title'],
      },
      riskTier: 1,
      requiresPermission: 'task_write_enabled',
      async execute(
        _toolCallId: string,
        params: Record<string, unknown>,
        context: AgentContext,
      ) {
        try {
          const { data, error } = await supabase.admin
            .from('tasks')
            .insert({
              user_id: context.userId,
              goal_id: params['goal_id'] ?? null,
              title: params['title'] as string,
              description: (params['description'] as string | undefined) ?? null,
              task_type: (params['task_type'] as string | undefined) ?? 'TASK',
              status: 'TODO',
              due_at: (params['due_at'] as string | undefined) ?? null,
              is_recommended: (params['is_recommended'] as boolean | undefined) ?? false,
            })
            .select('task_id, title')
            .single();

          if (error) return errorResult(`create_task failed: ${error.message}`);

          const row = data as { task_id: string; title: string };
          return textResult(`Task created: [${row.task_id}] "${row.title}"`);
        } catch (err) {
          return errorResult(`create_task failed: ${(err as Error).message}`);
        }
      },
    };
  }

  private markMilestoneCompleteTool(): AgentTool {
    const supabase = this.supabase;
    return {
      name: 'mark_milestone_complete',
      description:
        "Mark a goal milestone as completed. " +
        "STRICT RULES — only call this tool when you have CONCRETE EXTERNAL EVIDENCE that the milestone is done: " +
        "(1) A GitHub commit message explicitly matches the milestone title, " +
        "(2) A Strava/Garmin activity log confirms a fitness milestone, " +
        "(3) The user has EXPLICITLY told you 'I finished [milestone name]' in their message. " +
        "DO NOT call this after completing an agent task — task completion ≠ milestone completion. " +
        "DO NOT call this based on your own work (writing a document, doing research) — that completes the TASK, not the milestone. " +
        "Milestones are the user's real-world goals. They are only done when the human has actually done the thing.",
      inputSchema: {
        type: 'object',
        properties: {
          milestone_id: {
            type: 'string',
            description: 'Milestone ID to mark as complete',
          },
          completion_note: {
            type: 'string',
            description: 'Brief note on how completion was detected or verified (optional)',
          },
        },
        required: ['milestone_id'],
      },
      riskTier: 2, // requires user approval — agent was auto-marking milestones done after tasks
      requiresPermission: 'task_write_enabled',
      async execute(
        _toolCallId: string,
        params: Record<string, unknown>,
        context: AgentContext,
      ) {
        try {
          const { data: milestone, error: fetchErr } = await supabase.admin
            .from('milestones')
            .select('id, title, user_id')
            .eq('id', params['milestone_id'] as string)
            .single();

          if (fetchErr || !milestone) {
            return errorResult(`Milestone not found: ${params['milestone_id'] as string}`);
          }

          const m = milestone as { id: string; title: string; user_id: string };
          if (m.user_id !== context.userId) {
            return errorResult('Unauthorized: milestone belongs to a different user');
          }

          const { error } = await supabase.admin
            .from('milestones')
            .update({
              status: 'completed',
              completed: true,
              completed_at: new Date().toISOString(),
            })
            .eq('id', m.id);

          if (error) return errorResult(`mark_milestone_complete failed: ${error.message}`);

          const note = params['completion_note'] ? ` (${params['completion_note'] as string})` : '';
          return textResult(`Milestone "${m.title}" marked as completed.${note}`);
        } catch (err) {
          return errorResult(`mark_milestone_complete failed: ${(err as Error).message}`);
        }
      },
    };
  }

  private updateGoalProgressTool(): AgentTool {
    const supabase = this.supabase;
    return {
      name: 'update_goal_progress',
      description:
        "Log a progress note or status update on a goal. Use to record what was accomplished in a session, integration-detected events, or brief status summaries. Does NOT change goal status.",
      inputSchema: {
        type: 'object',
        properties: {
          goal_id: {
            type: 'string',
            description: 'Goal ID to update',
          },
          progress_note: {
            type: 'string',
            description: 'Brief progress note (1-3 sentences, outcome-focused)',
          },
          source: {
            type: 'string',
            description: 'Where this progress came from: "agent", "github", "strava", "garmin", "user_report", etc.',
          },
        },
        required: ['goal_id', 'progress_note'],
      },
      riskTier: 0,
      async execute(
        _toolCallId: string,
        params: Record<string, unknown>,
        context: AgentContext,
      ) {
        try {
          // Append to progress_notes JSONB array on user_goals
          // We use a simple approach: fetch current notes, append, update
          const { data: goal, error: fetchErr } = await supabase.admin
            .from('user_goals')
            .select('id, progress_notes')
            .eq('id', params['goal_id'] as string)
            .eq('user_id', context.userId)
            .single();

          if (fetchErr || !goal) {
            return errorResult(`Goal not found: ${params['goal_id'] as string}`);
          }

          const g = goal as { id: string; progress_notes?: unknown[] };
          const existingNotes = Array.isArray(g.progress_notes) ? g.progress_notes : [];
          const newNote = {
            note: params['progress_note'] as string,
            source: (params['source'] as string | undefined) ?? 'agent',
            timestamp: new Date().toISOString(),
          };
          const updatedNotes = [...existingNotes, newNote];

          const { error } = await supabase.admin
            .from('user_goals')
            .update({ progress_notes: updatedNotes })
            .eq('id', g.id);

          if (error) {
            // If progress_notes column doesn't exist yet, return graceful message
            return textResult(`Progress noted (storage pending migration): "${params['progress_note'] as string}"`);
          }

          return textResult(`Progress logged on goal: "${params['progress_note'] as string}"`);
        } catch (err) {
          return errorResult(`update_goal_progress failed: ${(err as Error).message}`);
        }
      },
    };
  }
}
