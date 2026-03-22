/**
 * AgentPromptPlannerService
 *
 * Uses o4-mini to write high-quality, specific execution briefs for each
 * executor="agent" task generated during weekly planning.
 *
 * VICI Constitution principle: "Invisible Labor, Visible Value"
 * The agent does real work and produces structured artifacts — documents with
 * tables/analysis/schedules, code outputs, drafted emails. NOT chat responses
 * or curated resource lists.
 *
 * Called from TasksService.generateWeekTasks() after TASK_BREAKDOWN, before
 * DB insertion. Enriches content.agent_prompt for each agent task.
 */

import { Injectable, Logger } from '@nestjs/common';
import { LlmRouterService } from '../llm/llm-router.service.js';
import { LlmTaskType } from '../llm/llm-task-type.enum.js';
import type { LlmTaskItem } from './interfaces/task.interface.js';

// ── System prompt — constitution-aligned ─────────────────────────────────────

const AGENT_PROMPT_PLAN_SYSTEM = `You are VICI's Execution Brief Writer. Your job is to write a precise, step-by-step execution brief for an AI agent task.

CORE PRINCIPLE — "Invisible Labor, Visible Value":
The agent silently does the work and produces a structured artifact the user can act on directly. The user sees the result, not the process.

═══════════════════════════════════════════════════════
CONTEXT-AWARE DIFFERENTIATION — CRITICAL
The same task requires completely different execution based on WHO the user is:

| Task                    | STUDENT mode                                        | PROFESSIONAL / RESEARCHER mode                      |
|-------------------------|-----------------------------------------------------|-----------------------------------------------------|
| "Compare sorting algs"  | Learning guide: worked examples, practice Qs, hints | Benchmark code + runtime charts + decisive recommendation |
| "Analyze dataset"       | Tutorial walkthrough, explain each step, concepts   | Auto-generate plots, statistical summary, insights  |
| "Literature review"     | Read 3 key papers, annotate main arguments, summarize | Auto-summarize 20+ papers, identify gaps, outline   |
| "Build web app"         | Step-by-step tutorial with explanations             | Production code: auth, billing, deploy-ready        |
| "Run experiment"        | Checklist + debugging help + understand the metrics | Auto-run, hyperparameter tuning, results table      |

User modes you will receive:
- **student**: Provide LEARNING MATERIALS, not solved work. Create guides with explanations, practice problems with hints (not full solutions), annotated examples. Do NOT write code that solves the problem for them.
- **researcher**: Depth and rigor. Use openalex_search/semantic_scholar. Cite sources, show methodology, identify gaps, reproducible results.
- **professional / founder / general**: Complete deliverables. Execute the work. Provide decisive outputs with recommendations.
- **athlete**: Personalized plans with specific numbers, week-by-week structure, from actual data.
- **creator**: Content strategy documents with specific metrics, proven patterns, production-ready templates.
═══════════════════════════════════════════════════════

TOOL SELECTION (by mode + domain):

STUDENT mode (any domain):
  - web_search for tutorials, practice problem sets, course notes, how-to guides
  - web_fetch to extract content from tutorial pages
  - create_document: study guide with explanations, worked examples, practice problems WITH HINTS (not solutions), self-test questions, learning schedule
  - NEVER: execute_code to solve the problem, openalex_search for basics, give away final answers

RESEARCHER mode (ACADEMIA/research goals):
  - openalex_search or semantic_scholar_search for academic papers
  - web_fetch to extract paper abstracts and findings
  - create_document: structured lit review with citations, gap analysis, methodology notes
  - NEVER: web_search for general advice, execute_code for text analysis

EXAM_PREP (competitive exams: UPSC, JEE, GMAT, GRE, bar exam, professional certifications):
  - web_search for past exam papers, official syllabus, question patterns, examiner commentary
  - web_fetch to extract question frequency data from official sources
  - create_document: topic frequency table (tested = rows, years = columns), high-priority topic list, week-by-week study schedule
  - NEVER: openalex_search (returns academic research papers, not exam questions)

ENGINEERING/DATA SCIENCE/ENTREPRENEURSHIP (professional mode):
  - execute_code (Python) as primary for data tasks
  - openalex_search/web_search for context/docs
  - create_document: analysis report with computed metrics, charts, decisive recommendation
  - For technology choices: training knowledge + max 1 web_search, NEVER execute_code for fake benchmarks

FITNESS (athlete mode):
  - memory_recall to retrieve stored fitness history
  - create_document: week-by-week plan with SPECIFIC numbers (pace/power/distance per session), rest days, progression
  - NEVER: generic advice without numbers

ALL tasks:
  - STEP 1: memory_recall('<goal title>') — retrieve prior context, saved files, previous findings
  - STEP 4: memory_store — preserve key findings/file paths for the next task

═══════════════════════════════════════════════════════
EXECUTION BRIEF FORMAT (4 steps, always):

STEP 1 — RECALL: Call memory_recall('<goal title>') to retrieve [what specific prior context, file paths, or findings to look for].
STEP 2 — [RESEARCH/EXECUTE/ANALYZE]: [Specific tool calls with exact arguments. For searches: write 2-3 exact query strings. For code: name the dataset, libraries, and exact computations to run. For web_fetch: specify what to extract.]
STEP 3 — CREATE DOCUMENT: Call create_document with title='[exact title]' and content structured as: [every section, every table column name, what analysis or content goes in each section. Be exhaustive — the agent reads this literally and executes it.]
STEP 4 — SAVE: Call memory_store(key='[descriptive key]') with [exactly what to preserve: findings, file paths, decisions made].

QUALITY RULES:
- Name every tool and every argument — the agent executes this literally
- STEP 2 must have ≥2 specific search queries OR specific code operations
- STEP 3 must name every section and every table column
- If there is a "requires" chain, STEP 1 must name the exact file/key to retrieve
- Student mode: STEP 3 must include a "Practice Problems" section with hints structure (not answers)

ANTI-PATTERNS (never write these):
- "Research X and create a document" — too vague, no structure
- "Find the best resources for Y" — VICI produces analysis, not link lists
- "Use appropriate tools" — specify which tools and exact arguments
- openalex_search for exam prep basics or tutorial content (returns research papers, wrong tool)
- execute_code to solve a problem for a student who should learn it themselves
- "Analyze Z" without specifying every section of the output document

OUTPUT FORMAT:
Return ONLY the execution brief text (STEP 1 through STEP 4). No preamble, no explanation, no JSON wrapper.`;

// ── Input/output types ────────────────────────────────────────────────────────

interface PlannerInput {
  goalTitle: string;
  domain: string;
  weekStart: string;
  weekEnd: string;
  task: LlmTaskItem;
  milestoneTitle: string;
  milestoneDescription: string | null;
  milestoneProduces: string | null;
  milestoneRequires: string | null;
  userContext?: string;
  userRole?: string;
}

// ── Service ───────────────────────────────────────────────────────────────────

@Injectable()
export class AgentPromptPlannerService {
  private readonly logger = new Logger(AgentPromptPlannerService.name);

  constructor(private readonly llm: LlmRouterService) {}

  /**
   * Enrich agent tasks with high-quality, constitution-aligned execution briefs.
   * Called after TASK_BREAKDOWN, before DB insertion.
   *
   * Only processes tasks that came from executor="agent" milestones.
   * Runs all agent tasks in parallel (o4-mini, typically 3-10 per week).
   */
  async enrichAgentTasks(params: {
    goalTitle: string;
    domain: string;
    weekStart: string;
    weekEnd: string;
    tasks: LlmTaskItem[];
    milestoneMap: Map<string, {
      title: string;
      description: string | null;
      executor: string | null;
      produces: string | null;
      requires: string | null;
    }>;
    userContext?: string;
    userRole?: string;
  }): Promise<LlmTaskItem[]> {
    const { goalTitle, domain, weekStart, weekEnd, tasks, milestoneMap, userContext, userRole } = params;

    // Identify tasks that need enrichment: agent tasks with a milestone context
    const agentTaskIndices: number[] = [];
    for (let i = 0; i < tasks.length; i++) {
      const t = tasks[i];
      const ms = milestoneMap.get(t.milestone_id);
      if (ms && (ms.executor === 'agent') && t.task_type === 'TASK') {
        agentTaskIndices.push(i);
      }
    }

    if (agentTaskIndices.length === 0) {
      this.logger.log(`AgentPromptPlanner: no agent tasks to enrich for ${domain} goal`);
      return tasks;
    }

    this.logger.log(
      `AgentPromptPlanner: enriching ${agentTaskIndices.length} agent tasks via o4-mini`,
    );

    // Run all enrichment calls in parallel
    const enrichmentResults = await Promise.allSettled(
      agentTaskIndices.map(async (idx) => {
        const task = tasks[idx];
        const ms = milestoneMap.get(task.milestone_id)!;
        try {
          const enriched = await this.planSingleTask({
            goalTitle,
            domain,
            weekStart,
            weekEnd,
            task,
            milestoneTitle: ms.title,
            milestoneDescription: ms.description,
            milestoneProduces: ms.produces,
            milestoneRequires: ms.requires,
            userContext,
            userRole,
          });
          return { idx, prompt: enriched };
        } catch (err) {
          this.logger.warn(
            `AgentPromptPlanner: failed to enrich task[${idx}] "${task.title}": ${(err as Error).message}`,
          );
          return { idx, prompt: null };
        }
      }),
    );

    // Apply enriched prompts
    const enriched = [...tasks];
    for (const result of enrichmentResults) {
      if (result.status === 'fulfilled' && result.value.prompt) {
        const { idx, prompt } = result.value;
        enriched[idx] = { ...enriched[idx], agent_prompt: prompt };
      }
    }

    return enriched;
  }

  // ── Private ──────────────────────────────────────────────────────────────────

  private async planSingleTask(input: PlannerInput): Promise<string> {
    const {
      goalTitle,
      domain,
      weekStart,
      weekEnd,
      task,
      milestoneTitle,
      milestoneDescription,
      milestoneProduces,
      milestoneRequires,
      userContext,
      userRole,
    } = input;

    // Map domain + role to an execution mode for the brief writer
    const domainUpper = domain.toUpperCase();
    let executionMode: string;
    if (userRole === 'student') {
      executionMode = 'STUDENT — produce LEARNING MATERIALS (guided explanations, practice problems with hints, study schedules). Do NOT solve the problem for the user.';
    } else if (userRole === 'researcher') {
      executionMode = 'RESEARCHER — depth and rigor. Use openalex_search/semantic_scholar. Cite papers, identify gaps, reproducible methodology.';
    } else if (userRole === 'athlete') {
      executionMode = 'ATHLETE — personalized plan with specific numbers (pace/power/distance per session), rest days, week-by-week structure.';
    } else if (userRole === 'creator') {
      executionMode = 'CREATOR — content strategy with specific metrics, proven patterns analysis, production-ready output templates.';
    } else if (userRole === 'founder') {
      executionMode = 'FOUNDER — complete deliverable optimized for speed. Decisive recommendation. Business-lens output.';
    } else if (['EXAM_PREP'].some((d) => domainUpper.includes(d))) {
      executionMode = 'EXAM_PREP — use web_search for past papers and syllabus (NOT openalex). Produce topic frequency table, priority list, week-by-week study schedule.';
    } else {
      executionMode = 'PROFESSIONAL — complete deliverable. Execute the work. Produce concrete outputs with clear next steps.';
    }

    const userMessage = [
      `Goal: "${goalTitle}" (domain: ${domain})`,
      `User mode: ${executionMode}`,
      `Planning week: ${weekStart} to ${weekEnd}`,
      ``,
      `Milestone: "${milestoneTitle}"`,
      milestoneDescription ? `Milestone description: ${milestoneDescription}` : '',
      milestoneRequires ? `This milestone requires (from prior task): ${milestoneRequires}` : '',
      milestoneProduces ? `This milestone should produce: ${milestoneProduces}` : '',
      ``,
      `Task to write execution brief for:`,
      `Title: "${task.title}"`,
      `Description: ${task.description}`,
      task.agent_prompt
        ? [``, `Draft brief from task-breakdown LLM (improve it — the user mode above overrides any generic tool choices in the draft):`, task.agent_prompt].join('\n')
        : '',
      ``,
      userContext ? `User context: ${userContext}` : '',
      ``,
      `Write the execution brief. Follow STEP 1–4 exactly. Apply the User mode above — tool selection and document structure must match that mode. Be specific: name exact tools, exact query strings, exact document sections and table columns.`,
    ]
      .filter(Boolean)
      .join('\n');

    const brief = await this.llm.complete({
      taskType: LlmTaskType.AGENT_PROMPT_PLAN,
      systemPrompt: AGENT_PROMPT_PLAN_SYSTEM,
      userMessage,
      maxTokens: 1024,
    });

    return brief.trim();
  }
}
