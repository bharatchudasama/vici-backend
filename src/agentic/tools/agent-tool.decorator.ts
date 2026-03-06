import type { AgentTool } from './agent-tool.types.js';

export const AGENT_TOOL_PROVIDER_KEY = 'AGENT_TOOL_PROVIDER';

/**
 * Metadata attached to tool provider classes (and individual tool instances).
 * Mirrors openclaw's pluginToolMeta pattern using a WeakMap.
 */
export interface AgentToolMetadata {
  /** Logical grouping: 'file', 'web', 'code', 'communication', 'memory', 'task', 'meta', 'registry' */
  category: string;
  /**
   * true = optional tool: only included when corresponding permission is enabled.
   * false = always-available tool (read-only or harmless).
   */
  optional: boolean;
}

/**
 * WeakMap stores category + optional metadata for each tool instance.
 * Same pattern as openclaw's pluginToolMeta WeakMap.
 */
const agentToolMeta = new WeakMap<object, AgentToolMetadata>();

/**
 * Class decorator — marks a NestJS provider as a tool provider.
 * ToolRegistryService uses NestJS DiscoveryService to find all classes
 * decorated with @AgentToolProvider() and calls their getTools() method.
 */
export function AgentToolProvider(meta: AgentToolMetadata): ClassDecorator {
  // eslint-disable-next-line @typescript-eslint/ban-types
  return (target: Function) => {
    Reflect.defineMetadata(AGENT_TOOL_PROVIDER_KEY, meta, target);
  };
}

/**
 * Attach metadata to an individual tool instance (called inside getTools()).
 * Returns the same tool for chaining.
 */
export function tagTool(tool: AgentTool, meta: AgentToolMetadata): AgentTool {
  agentToolMeta.set(tool, meta);
  return tool;
}

/**
 * Retrieve the metadata attached to a tool instance.
 */
export function getToolMeta(tool: AgentTool): AgentToolMetadata | undefined {
  return agentToolMeta.get(tool);
}

/**
 * Interface that all tool provider classes must implement.
 * ToolRegistryService calls getTools() on each discovered provider.
 */
export interface IAgentToolProvider {
  getTools(): AgentTool[];
}
