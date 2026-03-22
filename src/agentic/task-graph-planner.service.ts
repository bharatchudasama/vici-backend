import { Injectable, Logger } from '@nestjs/common';
import { LlmRouterService } from '../llm/llm-router.service.js';
import { LlmTaskType } from '../llm/llm-task-type.enum.js';
import {
  GRAPH_PLANNER_SYSTEM,
  buildGraphPlannerMessage,
} from '../llm/prompts/task-graph-planner.prompt.js';
import type {
  TaskIntent,
  TaskGraph,
  TaskGraphNode,
  Playbook,
} from './interfaces/agentic.interface.js';

@Injectable()
export class TaskGraphPlannerService {
  private readonly logger = new Logger(TaskGraphPlannerService.name);

  constructor(private readonly llm: LlmRouterService) {}

  /**
   * Convert a TaskIntent into a DAG (TaskGraph).
   * Uses claude-sonnet-4-5 (GRAPH_PLAN) for planning quality.
   * Falls back to a single-node graph if parsing fails.
   */
  async plan(
    intent: TaskIntent,
    availableTools: string[],
    playbooks?: Playbook[],
    memoryContext?: string,
  ): Promise<TaskGraph> {
    try {
      const playbookSummary =
        playbooks && playbooks.length > 0
          ? playbooks
              .map(
                (p) =>
                  `- Pattern: "${p.task_pattern}" → tools: ${p.tool_sequence.join(' → ')} (success: ${(p.success_rate * 100).toFixed(0)}%)`,
              )
              .join('\n')
          : undefined;

      const raw = await this.llm.complete({
        taskType: LlmTaskType.GRAPH_PLAN,
        systemPrompt: GRAPH_PLANNER_SYSTEM,
        userMessage: buildGraphPlannerMessage(
          JSON.stringify(intent, null, 2),
          availableTools,
          playbookSummary,
          memoryContext,
        ),
        maxTokens: 4096,
      });

      const parsed = JSON.parse(this.extractJson(raw)) as Partial<TaskGraph>;
      const graph = this.validate(parsed, intent);

      this.logger.debug(
        `[TaskGraphPlanner] ${graph.nodes.length} nodes planned for "${intent.desired_outcome.slice(0, 60)}"`,
      );

      return graph;
    } catch (err) {
      this.logger.warn(
        `[TaskGraphPlanner] planning failed, using default: ${(err as Error).message}`,
      );
      return this.buildDefault(intent);
    }
  }

  /**
   * Topological sort — returns nodes in valid execution order.
   * Nodes with no remaining dependencies come first.
   */
  topoSort(graph: TaskGraph): TaskGraphNode[][] {
    const nodes = new Map<string, TaskGraphNode>(
      graph.nodes.map((n) => [n.node_id, n]),
    );
    const inDegree = new Map<string, number>(
      graph.nodes.map((n) => [n.node_id, n.depends_on.length]),
    );
    const dependents = new Map<string, string[]>(
      graph.nodes.map((n) => [n.node_id, []]),
    );

    for (const node of graph.nodes) {
      for (const dep of node.depends_on) {
        const arr = dependents.get(dep);
        if (arr) arr.push(node.node_id);
      }
    }

    const layers: TaskGraphNode[][] = [];
    const remaining = new Set(graph.nodes.map((n) => n.node_id));

    while (remaining.size > 0) {
      const layer: TaskGraphNode[] = [];
      for (const nodeId of remaining) {
        if ((inDegree.get(nodeId) ?? 0) === 0) {
          layer.push(nodes.get(nodeId)!);
        }
      }

      if (layer.length === 0) {
        // Cycle detected — add all remaining as a single layer
        this.logger.warn(
          '[TaskGraphPlanner] cycle detected in DAG, flattening',
        );
        for (const nodeId of remaining) {
          layer.push(nodes.get(nodeId)!);
        }
        layers.push(layer);
        break;
      }

      for (const node of layer) {
        remaining.delete(node.node_id);
        for (const depId of dependents.get(node.node_id) ?? []) {
          inDegree.set(depId, (inDegree.get(depId) ?? 1) - 1);
        }
      }

      layers.push(layer);
    }

    return layers;
  }

  private validate(parsed: Partial<TaskGraph>, intent: TaskIntent): TaskGraph {
    if (
      !parsed.nodes ||
      !Array.isArray(parsed.nodes) ||
      parsed.nodes.length === 0
    ) {
      return this.buildDefault(intent);
    }

    const validNodes: TaskGraphNode[] = [];
    const nodeIds = new Set<string>();

    for (const raw of parsed.nodes) {
      const node = raw as Partial<TaskGraphNode>;
      if (!node.node_id || !node.capability) continue;

      nodeIds.add(node.node_id);
      validNodes.push({
        node_id: node.node_id,
        label: node.label ?? node.capability,
        depends_on: Array.isArray(node.depends_on) ? node.depends_on : [],
        capability: node.capability,
        tool_hint: node.tool_hint,
        risk_tier: ([0, 1, 2, 3] as const).includes(
          node.risk_tier as 0 | 1 | 2 | 3,
        )
          ? (node.risk_tier as 0 | 1 | 2 | 3)
          : 0,
        is_deliverable: node.is_deliverable ?? false,
        estimated_tokens: node.estimated_tokens,
      });
    }

    // Remove dangling depends_on references
    for (const node of validNodes) {
      node.depends_on = node.depends_on.filter((id) => nodeIds.has(id));
    }

    return {
      goal: parsed.goal ?? intent.desired_outcome,
      nodes: validNodes,
      parallel_groups: Array.isArray(parsed.parallel_groups)
        ? parsed.parallel_groups
        : undefined,
    };
  }

  private buildDefault(intent: TaskIntent): TaskGraph {
    return {
      goal: intent.desired_outcome,
      nodes: [
        {
          node_id: 'node_1',
          label: intent.desired_outcome,
          depends_on: [],
          capability: intent.required_capabilities[0] ?? 'general_task',
          tool_hint:
            intent.deliverable_format === 'document'
              ? 'create_document'
              : undefined,
          risk_tier:
            intent.risk_level === 'critical'
              ? 3
              : intent.risk_level === 'high'
                ? 2
                : 1,
          is_deliverable: true,
          estimated_tokens: 2000,
        },
      ],
    };
  }

  /**
   * Serialize a TaskGraph into a numbered execution checklist for the LLM.
   * Injected into the first user message so the executor follows the planned DAG.
   *
   * Format:
   *   Step 1 — [tool] description
   *   Step 2 — call BOTH in the same turn: [tool_a] ..., [tool_b] ...
   *   Step 3 — DELIVERABLE: [tool] description → include all prior findings inline
   */
  buildGraphChecklist(graph: TaskGraph): string {
    const layers = this.topoSort(graph);
    if (layers.length <= 1) return ''; // single-node graph — not worth showing

    const lines: string[] = [
      '---',
      '## Execution Plan',
      `**Goal:** ${graph.goal}`,
      'Work through each step in order. Steps within a layer **must be called in the same turn** to run in parallel.',
      '',
    ];

    layers.forEach((layer, i) => {
      const stepNum = i + 1;
      const hasDeliverable = layer.some((n) => n.is_deliverable);
      const isParallel = layer.length > 1;

      const depNote =
        i === 0 ? '' : ` (after Step ${stepNum - 1} completes)`;

      if (hasDeliverable) {
        lines.push(`**Step ${stepNum} — DELIVERABLE${depNote}:**`);
      } else if (isParallel) {
        lines.push(
          `**Step ${stepNum} — call all ${layer.length} in the same turn${depNote}:**`,
        );
      } else {
        lines.push(`**Step ${stepNum}${depNote}:**`);
      }

      for (const node of layer) {
        const hint = node.tool_hint ?? node.capability;
        lines.push(`- \`${hint}\` — ${node.label}`);
      }

      // Deliverable nodes: remind executor to pass prior context inline
      if (hasDeliverable && i > 0) {
        lines.push(
          `  ↳ Pass all findings from Steps 1–${stepNum - 1} inline in the content. Do not write "see above" or reference earlier results abstractly.`,
        );
      }

      lines.push('');
    });

    lines.push(
      '> **Important:** If a step returns no results, adapt (try a different tool or query) — do not skip the layer.',
      '---',
    );

    return lines.join('\n');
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
