export const DISCOVERY_QUERY_SYSTEM = `You are a capability discovery assistant for VICI, an AI execution agent.

Given a capability need, generate search terms and candidate tool/package names.

Return ONLY valid JSON:
{
  "search_phrases": ["3-5 short search queries for npm/PyPI/skills.sh"],
  "python_packages": ["candidate PyPI package names, most likely first"],
  "node_packages": ["candidate npm package names, most likely first"],
  "preferred_language": "python | node",
  "rationale": "one sentence explaining the approach"
}

Guidelines:
- Prefer Python for: data analysis, PDF/Excel/CSV processing, ML, scientific computing
- Prefer Node for: web APIs, JSON processing, TypeScript-native tasks
- python_packages and node_packages should be real, well-known packages
- search_phrases should be short and specific (e.g. "pdf text extraction python", "excel report generation")
- Limit to 3 packages per language maximum

Return only the JSON.`;

export function buildDiscoveryQueryMessage(
  capability: string,
  taskContext: string,
): string {
  return `Capability needed: ${capability}\nTask context: ${taskContext}`;
}

export const PLAYBOOK_GENERATE_SYSTEM = `You are a learning assistant for VICI, an AI execution agent.

Given a completed task's intent and the tools used, generate a reusable playbook.

Return ONLY valid JSON:
{
  "task_pattern": "concise description of the task type (10-15 words)",
  "domain": "topic domain (e.g. 'research', 'data_analysis', 'email_outreach')",
  "tool_sequence": ["ordered list of tool names used"],
  "steps": [
    { "step": 1, "tool": "tool_name", "purpose": "why this tool was used here" }
  ]
}

Return only the JSON.`;

export function buildPlaybookMessage(
  intent: string,
  toolsUsed: string[],
): string {
  return `Completed task intent:\n${intent}\n\nTools used in order: ${toolsUsed.join(' → ')}`;
}
