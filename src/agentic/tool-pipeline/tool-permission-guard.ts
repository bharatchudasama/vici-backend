import type { AgentTool, AgentToolResult } from '../tools/agent-tool.types.js';
import type {
  AgentContext,
  AgenticPermissions,
} from '../interfaces/agentic.interface.js';
import { errorResult } from '../tools/agent-tool.types.js';

/**
 * wrapToolWithPermissionGuard — check user permissions before executing.
 * Adapted from openclaw's owner/auth check concept.
 *
 * If tool.requiresPermission is set and the corresponding permission is false
 * in user's AgenticPermissions → return error result (does NOT throw).
 * Same pattern as openclaw: returns structured error to LLM.
 */
export function wrapToolWithPermissionGuard(
  tool: AgentTool,
  permissions: AgenticPermissions,
): AgentTool {
  return {
    ...tool,
    async execute(
      toolCallId: string,
      params: Record<string, unknown>,
      context: AgentContext,
      signal?: AbortSignal,
    ): Promise<AgentToolResult> {
      if (tool.requiresPermission) {
        const allowed = isPermissionGranted(
          tool.requiresPermission,
          permissions,
        );
        if (!allowed) {
          return errorResult(
            `Permission denied: "${tool.requiresPermission}" is not enabled. ` +
              `The user must grant this permission via PATCH /api/v1/agentic/permissions.`,
          );
        }
      }
      return tool.execute(toolCallId, params, context, signal);
    },
  };
}

function isPermissionGranted(
  permission: string,
  perms: AgenticPermissions,
): boolean {
  const map: Record<string, boolean> = {
    email_enabled: perms.email_enabled,
    document_enabled: perms.document_enabled,
    research_enabled: perms.research_enabled,
    scheduling_enabled: perms.scheduling_enabled,
    code_execution_enabled: perms.code_execution_enabled,
    web_search_enabled: perms.web_search_enabled ?? true,
    file_access_enabled: perms.file_access_enabled ?? true,
    task_write_enabled: perms.task_write_enabled ?? true,
    calendar_enabled: perms.calendar_enabled ?? false,
  };
  return map[permission] ?? false;
}
