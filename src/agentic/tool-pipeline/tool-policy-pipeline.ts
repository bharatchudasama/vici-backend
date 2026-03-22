import type { AgentTool } from '../tools/agent-tool.types.js';
import type { AgenticPermissions } from '../interfaces/agentic.interface.js';
import { getToolMeta } from '../tools/agent-tool.decorator.js';

/** Internal tool names that must never be exposed to the agent */
const GLOBAL_DISALLOW = new Set<string>(['admin_tool', 'internal_seed']);

/**
 * applyToolPolicyPipeline — 3-layer filter.
 * Adapted from openclaw's tool-policy-pipeline.ts.
 *
 * Layer 1: Global disallow (hardcoded internal tools never exposed)
 * Layer 2: User permission gates (filter by requiresPermission vs permissions)
 * Layer 3: Optional tools (tagged optional=true via @AgentToolProvider) — included only if permitted
 */
export function applyToolPolicyPipeline(
  tools: AgentTool[],
  permissions: AgenticPermissions,
): AgentTool[] {
  return tools.filter((tool) => {
    // Layer 1: global disallow
    if (GLOBAL_DISALLOW.has(tool.name)) return false;

    // Layer 2: explicit permission gate on the tool itself
    if (tool.requiresPermission) {
      if (!isPermissionGranted(tool.requiresPermission, permissions))
        return false;
    }

    // Layer 3: optional tools (from @AgentToolProvider metadata)
    const meta = getToolMeta(tool);
    if (meta?.optional && tool.requiresPermission) {
      return isPermissionGranted(tool.requiresPermission, permissions);
    }

    return true;
  });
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
    // spawn_subtask is power-user only — off by default to prevent spurious use
    spawn_subtask_enabled: Boolean((perms as unknown as Record<string, unknown>)['spawn_subtask_enabled']) ?? false,
  };
  return map[permission] ?? true;
}
