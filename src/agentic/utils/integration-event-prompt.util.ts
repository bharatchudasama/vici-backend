/**
 * Build a structured task prompt from an integration event.
 * The agent uses this to understand what happened and what actions to take.
 * Extracted from AgenticController so it can be reused by WebhookController.
 */
export function buildIntegrationEventPrompt(
  integration: string,
  event: string,
  data: Record<string, unknown>,
  goalId?: string,
): string {
  const goalContext = goalId ? ` for goal ${goalId}` : '';
  const dataStr = Object.entries(data)
    .slice(0, 10) // limit data fields
    .map(([k, v]) => `${k}: ${String(v).slice(0, 200)}`)
    .join(', ');

  // Integration-specific prompt templates that produce the right VICI behavior
  const templates: Record<string, Record<string, string>> = {
    github: {
      push: `GitHub push detected${goalContext}. Commit data: ${dataStr}. Check if this commit completes any pending milestones or tasks by comparing the commit message to pending tasks. If a match is found, mark the task/milestone complete and log progress. Use memory_recall first to get the user's active goals and tasks.`,
      pull_request_merged: `GitHub PR merged${goalContext}. PR data: ${dataStr}. Check if this PR title matches any pending VICI tasks. If a match, mark the task complete and log: "PR merged: [title]". Use task_list to find matching tasks.`,
      issue_opened: `GitHub issue opened${goalContext}. Issue data: ${dataStr}. Create a corresponding VICI task from this issue. Title should match the issue title. Use goal_context to find the appropriate goal to associate it with.`,
    },
    strava: {
      activity_created: `Strava activity logged${goalContext}. Activity: ${dataStr}. 1) Check if this completes a scheduled training task (use task_list). 2) If yes, mark it complete. 3) Log progress on the fitness goal with the activity details. 4) Check if this represents a milestone (e.g. first long run, race completion) and if so mark_milestone_complete.`,
      activity_updated: `Strava activity updated${goalContext}. Updated data: ${dataStr}. Update the corresponding task or progress note if applicable.`,
    },
    linear: {
      issue_status_changed: `Linear issue status changed${goalContext}. Data: ${dataStr}. Sync the status to the corresponding VICI task. If status is "Done", mark the VICI task complete.`,
      issue_created: `Linear issue created${goalContext}. Issue: ${dataStr}. Create a corresponding VICI task linked to the appropriate goal.`,
      sprint_completed: `Linear sprint completed${goalContext}. Sprint data: ${dataStr}. Review incomplete issues and reshuffle the goal plan if needed.`,
    },
    apple_health: {
      workout_completed: `Apple Health workout logged${goalContext}. Workout: ${dataStr}. Mark the corresponding training task as complete and update weekly mileage/progress on the fitness goal.`,
      sleep_recorded: `Apple Health sleep data${goalContext}. Sleep: ${dataStr}. Log this for context. If sleep < 6 hours, add a note that tomorrow's high-intensity task may need adjustment.`,
    },
    slack: {
      message_created: `Slack message received${goalContext}. Message: ${dataStr}. Check if this message contains an action item or task request. If yes, create a VICI task. If it's a question you can help with, prepare a draft response using draft_email (not send).`,
    },
    notion: {
      page_updated: `Notion page updated${goalContext}. Page: ${dataStr}. Sync any task checkboxes that changed to VICI (check for checked items → mark_task_complete).`,
    },
    todoist: {
      task_completed: `Todoist task completed${goalContext}. Task: ${dataStr}. Find and mark the corresponding VICI task as complete.`,
      task_created: `Todoist task created${goalContext}. Task: ${dataStr}. Create a corresponding VICI task under the appropriate goal.`,
    },
    stripe: {
      charge_succeeded: `Stripe payment received${goalContext}. Payment: ${dataStr}. Update MRR progress on the revenue goal. Check if this hits a milestone (e.g. first $1k, $5k MRR).`,
      customer_churned: `Stripe customer churned${goalContext}. Data: ${dataStr}. Log churn event on the revenue goal. If churn rate is high, flag for plan review.`,
    },
  };

  const integrationTemplates = templates[integration];
  if (integrationTemplates) {
    const template = integrationTemplates[event];
    if (template) return template;
  }

  // Generic fallback
  return `Integration event from ${integration}: ${event}${goalContext}. Event data: ${dataStr}. Determine what VICI action this corresponds to (mark task complete, create new task, update goal progress, or mark milestone complete). Use task_list and goal_context to find matching items. Take the appropriate action and log a progress note.`;
}
