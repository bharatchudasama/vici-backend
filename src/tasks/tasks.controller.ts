import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  HttpCode,
  HttpStatus,
  UseGuards,
  ParseUUIDPipe,
  Logger,
} from '@nestjs/common';
import { InjectQueue } from '@nestjs/bull';
import * as Bull from 'bull';
import { SupabaseAuthGuard } from '../auth/guards/supabase-auth.guard.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import type { AuthUser } from '../auth/interfaces/auth-user.interface.js';
import { TasksService } from './tasks.service.js';
import {
  CreateTaskDto,
  UpdateTaskDto,
  RescheduleTaskDto,
  LogHabitDto,
  GenerateWeekTasksDto,
} from './dto/create-task.dto.js';

@UseGuards(SupabaseAuthGuard)
@Controller()
export class TasksController {
  private readonly logger = new Logger(TasksController.name);

  constructor(
    private readonly tasksService: TasksService,
    @InjectQueue('proactive') private readonly proactiveQueue: Bull.Queue,
  ) {}

  /**
   * Queue a proactive agent triage job for a set of newly available tasks.
   *
   * The agent will classify each task, immediately execute what it can
   * (research, dataset sourcing, code generation, documentation), and write
   * clear step-by-step instructions for tasks that need the user's local machine.
   *
   * Fire-and-forget — never blocks the HTTP response.
   */
  /**
   * Two buckets only:
   *   'user'  — requires the user to physically do something in the real world
   *   'agent' — the agent can fully handle this itself
   *
   * Uses the milestone's explicit executor field as primary signal.
   * Falls back to keyword matching only when executor is not available.
   */
  private classifyTask(t: {
    title: string;
    description?: string | null;
    task_type: string;
    executor?: string | null;
  }): 'user' | 'agent' | 'habit' {
    // Primary signal: use the milestone's executor field set by the goal breakdown LLM
    if (t.task_type === 'HABIT') return 'habit';
    if (t.executor === 'agent') return 'agent';
    if (t.executor === 'habit') return 'habit';
    if (t.executor === 'user') return 'user';

    // Fallback: keyword matching for tasks without an explicit executor
    const text = `${t.title} ${t.description ?? ''}`.toLowerCase();

    // Only things the user must physically do — use word-boundary matching for
    // short words that would otherwise false-positive on technical terms
    // (e.g. 'class' must not match 'classification', 'run' must not match 'run pip install')
    const wordBoundaryCheck = (keyword: string): boolean =>
      new RegExp(`(?:^|\\s)${keyword.replace(/[-/\\^$*+?.()|[\]{}]/g, '\\$&')}(?:\\s|$)`).test(text);

    const multiWordPhrases = [
      'go to', 'show up', 'call someone', 'meeting with', 'interview with',
      'gym session', 'martial art', 'sport session',
    ];
    if (multiWordPhrases.some((k) => text.includes(k))) return 'user';

    // Short single words — require word boundaries to avoid substring false-positives
    const physicalActionWords = [
      'attend', 'visit', 'practice', 'practise', 'drill', 'spar', 'sparring',
      'workout', 'exercise', 'walk', 'lift', 'stretch', 'meditate', 'cook', 'eat',
      'phone', 'bjj',
    ];
    if (physicalActionWords.some((k) => wordBoundaryCheck(k))) return 'user';

    // Everything else the agent can handle
    return 'agent';
  }

  /**
   * Returns true for domains where tasks form a data/code pipeline that feeds into
   * a synthesis report. For all other domains, each task creates its own document.
   */
  private isPipelineDomain(domain: string): boolean {
    // Pipeline mode: intermediate steps save to storage/memory silently, final step creates one report.
    // LEARNING included — data science assignments are textbook pipelines (EDA → preprocess → train → evaluate).
    // ACADEMIA excluded — academic/exam tasks always produce documents per turn.
    return ['ENGINEERING', 'LEARNING'].includes(domain.toUpperCase());
  }

  /**
   * Build the final synthesis report prompt for data/code pipeline goals.
   * Only used when isPipelineDomain() returns true.
   */
  private buildSynthesisPrompt(goalTitle: string, goalId: string, taskTitles: string[], domain: string): string {
    const taskList = taskTitles.map((t, i) => `  ${i + 1}. ${t}`).join('\n');
    return [
      `FINAL STEP — Create the consolidated project report for goal: "${goalTitle}".`,
      ``,
      `The following pipeline tasks have already been executed and their outputs saved to project storage:`,
      taskList,
      ``,
      `YOUR ROLE: You are the synthesis agent. Do NOT re-run any tasks. Load prior work and compile it into ONE comprehensive document.`,
      ``,
      `STEP 1 — RECALL all prior work (do this first):`,
      `  - Call memory_recall("${goalTitle}") to retrieve all saved findings, file paths, metrics, and decisions from prior tasks.`,
      `  - Call file_list with prefix "projects/${goalId}" to discover all output files saved by prior steps.`,
      ``,
      `STEP 2 — LOAD key artifacts into code for final analysis/display:`,
      `  - Use execute_code with input_file_paths set to any CSV/data files found in Step 1.`,
      `  - Print final metrics tables, summaries, and key numbers so you have them for the report.`,
      `  - Call analyze_image on any plot file URLs returned by prior tasks.`,
      ``,
      `STEP 3 — CREATE the comprehensive report (create_document):`,
      `The report must cover all completed work, written for the user. Include:`,
      `  • OVERVIEW — what the goal was, approach taken`,
      `  • WHAT WAS DONE — for each step: what was produced, key decisions made`,
      domain.toUpperCase() === 'ENGINEERING'
        ? `  • RESULTS — all metrics and outputs in a comparison table with real numbers from code execution\n  • VISUALIZATIONS — reference/embed all plots; describe what each one shows\n  • KEY FINDINGS — what stood out, which approach performed best and why`
        : `  • KEY OUTPUTS — all documents, datasets, and deliverables created, with file paths\n  • KEY FINDINGS — important insights and patterns discovered`,
      `  • RECOMMENDATIONS — what the user should do next, caveats`,
      ``,
      `The report is the ONLY user-facing output from this entire pipeline. Make it comprehensive, well-structured, and professional.`,
      `All numbers must come from actual code output or memory — no placeholders.`,
      ``,
      `Do NOT call request_user_clarification. Make decisions and proceed.`,
      `COMPLETION RULE: Once create_document succeeds with the final report, call mark_task_complete immediately. One report = done.`,
    ].join('\n');
  }

  /**
   * True for PURE exam/study domains — not for technical learning goals.
   * LEARNING is excluded because it covers data science assignments, coding
   * bootcamps, etc. that need execute_code, not study-plan templates.
   * Only include LEARNING when the task itself is non-technical (see isTechnicalTask).
   */
  private isStudyDomain(domain: string): boolean {
    return ['EXAM_PREP', 'ACADEMIA'].includes(domain.toUpperCase());
  }

  /**
   * True for LEARNING tasks that are actually technical execution (code, data, ML).
   * These should use execute_code / engineering templates, not study templates.
   */
  private isTechnicalTask(t: { title: string; description?: string | null }): boolean {
    const text = `${t.title} ${t.description ?? ''}`.toLowerCase();
    return [
      'dataset', 'download', 'preprocess', 'preprocessing', 'clean', 'cleaning',
      'eda', 'exploratory', 'clustering', 'algorithm', 'model', 'train', 'training',
      'code', 'implement', 'execute', 'sklearn', 'pandas', 'numpy', 'python',
      'jupyter', 'notebook', 'regression', 'classification', 'neural', 'feature',
      'pipeline', 'evaluation', 'metric', 'accuracy', 'visuali', 'plot',
      'assignment', 'homework', 'project', 'lab',
    ].some((k) => text.includes(k));
  }

  /** True for physical domains where user tasks involve finding real-world locations, gear, etc. */
  private isPhysicalDomain(domain: string): boolean {
    return ['FITNESS', 'HEALTH'].includes(domain.toUpperCase());
  }

  /**
   * True when an agent task is fundamentally analytical/synthesis — not resource curation.
   * Analytical: analyze, compare, create matrix, research patterns, synthesize, evaluate options.
   * Resource curation: find best books, compile resources, build reading list.
   */
  private isAnalyticalTask(t: { title: string; description?: string | null }): boolean {
    const text = `${t.title} ${t.description ?? ''}`.toLowerCase();
    const analyticalKeywords = [
      'analyze', 'analyse', 'analysis', 'pattern', 'trend', 'frequency',
      'compare', 'comparison', 'decision matrix', 'matrix', 'evaluate',
      'synthesize', 'synthesis', 'blueprint', 'distribution', 'question paper',
      'past paper', 'previous year', 'topic-wise', 'weightage', 'rank',
      'score', 'benchmark', 'gap analysis', 'identify gaps', 'research gaps',
    ];
    return analyticalKeywords.some((k) => text.includes(k));
  }

  /** Build a task prompt that matches what the agent can actually do. */
  private buildTaskPrompt(
    t: { title: string; description?: string | null; task_type: string; executor?: string | null; content?: Record<string, unknown> | null },
    goalTitle: string,
    goalDomain: string,
    context: 'new_tasks' | 'task_completed',
    completedTaskTitle?: string,
    isFinalInChain = false,
  ): string {
    const intro =
      context === 'new_tasks'
        ? `New task available for goal: "${goalTitle}".`
        : `After completing "${completedTaskTitle ?? 'a task'}", this next task is ready for goal: "${goalTitle}".`;

    const header = [
      intro,
      ``,
      `YOUR SINGLE TASK: [${t.task_type}] ${t.title}`,
      t.description ? `Details: ${t.description}` : '',
      ``,
    ].filter(Boolean).join('\n');

    const standardFooter = [
      ``,
      `Do NOT call request_user_clarification. Make decisions and proceed.`,
      `MANDATORY COMPLETION SEQUENCE (enforced at tool level — cannot be skipped):`,
      `  → Call create_document FIRST (artifact gate blocks mark_task_complete without it)`,
      `  → Then call task_list to find your task ID`,
      `  → Then call mark_task_complete`,
      `  If research returns empty results: still call create_document with what you know from training + partial findings.`,
    ].join('\n');

    const pipelineFooter = [
      ``,
      `Do NOT call request_user_clarification. Make decisions and proceed.`,
      `PIPELINE MODE — DO NOT call create_document. This is a silent pipeline step.`,
      `COMPLETION RULE:`,
      `  1. Save all output files to /tmp/output/ (auto-uploaded to storage).`,
      `  2. Call file_write to persist any key result files (CSVs, JSON) to project storage.`,
      `  3. Call memory_store to save: file paths written, key metrics/findings, decisions made.`,
      `     Format: "Project: ${goalTitle} | [key]=[value]"`,
      `  4. Call mark_task_complete immediately after memory_store succeeds.`,
      `A consolidated report will be generated automatically once all tasks complete.`,
    ].join('\n');

    const intent = this.classifyTask(t);
    const isPipeline = this.isPipelineDomain(goalDomain);
    const isPipelineStep = intent === 'agent' && isPipeline && !isFinalInChain;
    const footer = isPipelineStep ? pipelineFooter : standardFooter;
    // LEARNING domain: use study templates only for non-technical tasks.
    // Technical LEARNING tasks (datasets, code, ML) → engineering templates.
    const isStudy = this.isStudyDomain(goalDomain) ||
      (goalDomain.toUpperCase() === 'LEARNING' && !this.isTechnicalTask(t));
    const isPhysical = this.isPhysicalDomain(goalDomain);

    // ── LLM-WRITTEN PROMPT (preferred path) ──────────────────────────────────
    // If the task-breakdown LLM wrote a custom agent_prompt, use it directly.
    // Use a non-numbered footer to avoid conflicting with the body's STEP 1/2/3/4 numbering.
    const llmPrompt = t.content?.['agent_prompt'] as string | undefined;
    if (llmPrompt && intent === 'agent') {
      const llmFooter = isPipelineStep ? pipelineFooter : [
        ``,
        `Do NOT call request_user_clarification. Make decisions and proceed.`,
        `MANDATORY: You MUST call create_document before calling mark_task_complete.`,
        `The artifact gate will BLOCK mark_task_complete if no document was produced.`,
        `If searches return poor results, still call create_document with a "Based on available information" summary.`,
      ].join('\n');
      return [header, llmPrompt, llmFooter].join('\n');
    }

    // ── HABIT — recurring tracking task ───────────────────────────────────────
    // Habits are logged by the user daily. The agent's job is to produce a
    // clear, concise tracking setup guide — nothing more.
    if (intent === 'habit') {
      return [
        header,
        `This habit is already created in VICI's habit system. The user logs it daily directly in the VICI app.`,
        `Your job: create a focused, practical setup guide so the user knows exactly what to do.`,
        ``,
        `STEP 1: Call memory_recall("${goalTitle}") to understand where the user is in their journey.`,
        ``,
        `STEP 2: Call create_document with a concise habit setup guide (max 1 page):`,
        `  - What to track: the specific metric, unit, and daily/weekly target`,
        `  - How to log it in VICI: open the VICI app → tap this habit → enter the value. No external app needed.`,
        `  - What "good" looks like: target value, minimum threshold, what to aim for`,
        `  - Quick-start: first 3 days — specific action on Day 1, Day 2, Day 3`,
        `  - Streak rule: how to handle a missed day`,
        ``,
        `RULES:`,
        `- Never recommend notebooks, spreadsheets, or external tracking apps — VICI is the tracker.`,
        `- Never recommend external study platforms (Testbook, Unacademy, Anki) as substitutes for VICI habit logging.`,
        `- Do NOT produce a generic motivational document. Focus on this specific habit only.`,
        `- Keep it short and actionable. The user needs to start today.`,
        footer,
      ].join('\n');
    }

    // ── USER must do it ───────────────────────────────────────────────────────
    if (intent === 'user') {
      // Study/exam/academia user tasks: self-assessment, reading, questionnaires, reviews
      if (isStudy) {
        return [
          header,
          `The USER must complete this task themselves. You are their expert advisor.`,
          `Your job: find SPECIFIC resources they need, not write generic advice.`,
          ``,
          `STEP 1 — RETRIEVE CONTEXT:`,
          `  Call memory_recall("${goalTitle}") and user_profile to understand where the user is,`,
          `  what they have already covered, and their background.`,
          ``,
          `STEP 2 — FIND SPECIFIC RESOURCES (MANDATORY — do NOT skip):`,
          `  Use web_search to find REAL resources for this exact task:`,
          `  - Tutorial videos: search "[topic] tutorial for beginners YouTube" → include actual URLs`,
          `  - Free materials: search "[topic] free PDF download" or "[topic] sheet music free"`,
          `  - Best tools/apps: search "best [tool] for [skill] 2024 reddit" → include real app names + links`,
          `  - Specific techniques: search "[technique] how to step by step"`,
          `  Use web_fetch on the top results to extract real names, links, and details.`,
          `  You MUST run at least 2 web_search calls before creating any document.`,
          ``,
          `STEP 3 — CREATE A RESOURCE-RICH ACTION GUIDE (create_document):`,
          `  Include ONLY content that came from your tool searches:`,
          `  - Specific resources found with real URLs (YouTube videos, PDFs, courses)`,
          `  - What the user needs to do, step by step, using those specific resources`,
          `  - What "done" looks like — the specific output or state when complete`,
          `  - Time estimate and suggested approach`,
          ``,
          `RULES:`,
          `- Do NOT produce a generic guide from training knowledge. Your value is FINDING REAL RESOURCES.`,
          `- Every recommendation must include a real URL or specific product/resource name you found.`,
          `- If you can't find good resources, say so honestly — don't fill with generic advice.`,
          `- Keep it concise and immediately actionable.`,
          footer,
        ].join('\n');
      }

      // Physical/fitness user tasks: finding gyms, gear, programs
      if (isPhysical) {
        return [
          header,
          `The USER must perform this task in the real world. You are their expert personal advisor.`,
          ``,
          `STEP 1 — UNDERSTAND THE USER (do this first):`,
          `  Call memory_recall("${goalTitle}") and user_profile to retrieve their city, budget,`,
          `  fitness level, any injuries or constraints, and past preferences.`,
          ``,
          `STEP 2 — DO TARGETED RESEARCH:`,
          `  Search for options specific to their location and level:`,
          `  - Local gyms/studios/coaches near their city with real prices`,
          `  - Equipment at their budget level`,
          `  - Best instructional content: YouTube, Reddit, official federation resources`,
          `  Use web_fetch to extract real details (prices, addresses, schedules, ratings).`,
          ``,
          `STEP 3 — CREATE A PERSONALIZED ACTION GUIDE (create_document):`,
          `  - Top 2-3 local options with real addresses, prices, and contact info`,
          `  - Top online resources with actual verified links`,
          `  - Common beginner mistakes`,
          `  - Simple tracking log template`,
          `  - Progression milestones`,
          ``,
          `RULES:`,
          `- Never fabricate prices, addresses, or links. Only include what you actually found.`,
          `- If you can't find local options, be honest and suggest the best online alternative.`,
          footer,
        ].join('\n');
      }

      // General real-world user tasks (travel, purchasing, applying, etc.)
      return [
        header,
        `The USER must perform this task in the real world. You are their expert personal advisor.`,
        ``,
        `STEP 1 — UNDERSTAND THE USER:`,
        `  Call memory_recall("${goalTitle}") and user_profile to retrieve relevant preferences,`,
        `  constraints, city, and budget.`,
        ``,
        `STEP 2 — DO TARGETED RESEARCH:`,
        `  - TRAVEL/TRIPS: search real flights + hotels for their dates/destination.`,
        `  - LEARNING A SKILL: find teachers/courses near their city or top-rated online platforms.`,
        `  - PURCHASING: find specific products at their budget on real retailers.`,
        `  - SUBMITTING/APPLYING: find the exact submission portal URL, deadline, format requirements.`,
        `  Use web_fetch to open top results and extract real prices, links, phone numbers, or schedules.`,
        ``,
        `STEP 3 — CREATE A PERSONALIZED ACTION GUIDE (create_document):`,
        `  - Specific recommendation and why`,
        `  - Top 2-3 real alternatives with actual prices/links`,
        `  - Step-by-step next actions with exact URLs`,
        `  - Warnings relevant to their profile`,
        ``,
        `RULES:`,
        `- Never fabricate prices, addresses, or links. Only include what you actually found.`,
        `- Personalization > completeness. 3 real options beats a generic 10-item list.`,
        footer,
      ].join('\n');
    }

    // ── AGENT can do it ───────────────────────────────────────────────────────

    // Pipeline step: silent execution, no user-facing document
    if (isPipelineStep) {
      return [
        header,
        `Execute this task completely. Use whatever combination of tools makes sense.`,
        ``,
        `YOUR FULL TOOLKIT:`,
        ``,
        `RESEARCH: web_search + web_fetch → find real data, articles, documentation`,
        ``,
        `CODE & DATA ANALYSIS:`,
        `  execute_code (Python) → data analysis, visualisations, automation, file processing`,
        `  Pre-installed: numpy, pandas, scikit-learn, matplotlib, seaborn, scipy, requests`,
        `  Internet access inside sandbox. MANDATORY: print() all results.`,
        `  Save output files: import os; os.makedirs('/tmp/output', exist_ok=True)`,
        `  Scale data before distance-based algorithms (KMeans, DBSCAN, PCA, etc.)`,
        `  LOADING PRIOR WORK: call memory_recall first. Use input_file_paths to load prior files.`,
        `  WARNING: memory_recall, memory_store, file_write are AGENT TOOLS — call AFTER execute_code.`,
        ``,
        `FILES: file_write → save CSVs/text to storage | file_read / file_list → access uploads`,
        `MEMORY: memory_recall → retrieve context from past sessions`,
        ``,
        `RULES:`,
        `- Use real information from web_search. Never fabricate facts or sources.`,
        `- After execute_code, call file_write + memory_store with actual printed output.`,
        footer,
      ].join('\n');
    }

    // ── Non-pipeline agent task: domain-specific execution ────────────────────

    // EXAM_PREP / LEARNING / ACADEMIA — analytical or research tasks
    // Agent must DO the analysis and produce a document with findings.
    if (isStudy) {
      const isAnalytical = this.isAnalyticalTask(t);

      if (isAnalytical) {
        // Extract a short exam/subject label from the goal title for use in search queries.
        // e.g. "Prepare for UPSC prelims and mains 2027" → "UPSC prelims 2027"
        //      "Crack JEE Advanced 2026" → "JEE Advanced"
        const examLabel = goalTitle
          .replace(/^(prepare for|preparing for|crack|pass|clear|ace|study for)\s+/i, '')
          .replace(/\s*(goal|exam|preparation|prep)\s*$/i, '')
          .trim();
        const currentYear = new Date().getFullYear();
        const yearRange = `${currentYear - 5}-${currentYear}`;

        return [
          header,
          `EXECUTION MODE: Analysis and synthesis. Your job is to DO the work and deliver findings.`,
          `Ground every claim in what you actually find via web search — no hallucinated statistics.`,
          ``,
          `STEP 1 — RECALL PRIOR CONTEXT:`,
          `  Call memory_recall("${goalTitle}") to retrieve what has been covered, saved findings, and prior decisions.`,
          ``,
          `STEP 2 — RESEARCH AND ANALYZE (MANDATORY — do not skip this):`,
          `  Use web_search for official sources, past papers, statistics, and community data.`,
          `  Do NOT use openalex_search — it returns academic research papers, not exam materials.`,
          `  Run these searches (adapt query wording as needed):`,
          `  1. "${examLabel} question paper topic frequency analysis ${yearRange}"`,
          `  2. "${examLabel} official syllabus topic weightage ${currentYear}"`,
          `  3. "${examLabel} high priority topics topper strategy"`,
          `  Use web_fetch to open the top 1-2 results and extract actual data (topic lists, frequencies, official syllabus sections).`,
          `  Max 3 searches total.`,
          ``,
          `STEP 3 — CREATE DOCUMENT WITH FINDINGS (create_document):`,
          `  Your document must contain ACTUAL ANALYSIS grounded in what you found via search:`,
          `  For paper analysis: topic-frequency table (rows = subjects, columns = years), top 10 high-frequency topics, year-over-year trends, key insights`,
          `  For syllabus analysis: topic breakdown by paper/section, weightage by subject, high-priority areas with justification`,
          `  For comparison tasks: table with rows=options, columns=criteria, scores 1-10, final ranked recommendation`,
          `  Include: what you found, what it means for the user's preparation, and what to prioritize first.`,
          `  You MAY include 2-3 specific verified official links (e.g. UPSC.gov.in, official syllabus PDF) as references — but analysis tables must come first.`,
          ``,
          `RULES:`,
          `- If search returns poor results, use your training knowledge but explicitly label it "Based on available information" and note what could not be verified online.`,
          `- Do NOT use execute_code for text-based research. Use web_search + web_fetch.`,
          `- NEVER recommend notebooks, spreadsheets, Notion, or external tracking tools — the user tracks everything in VICI.`,
          footer,
        ].join('\n');
      }

      // Study domain but not analytical: schedule, plan, or resource-finding task
      const examLabel2 = goalTitle
        .replace(/^(prepare for|preparing for|crack|pass|clear|ace|study for)\s+/i, '')
        .replace(/\s*(goal|exam|preparation|prep)\s*$/i, '')
        .trim();
      const curYear = new Date().getFullYear();

      return [
        header,
        `EXECUTION MODE: Study planning and resource curation for an exam/learning goal.`,
        ``,
        `STEP 1 — RECALL PRIOR CONTEXT:`,
        `  Call memory_recall("${goalTitle}") to retrieve what has been studied, saved resources, and progress.`,
        ``,
        `STEP 2 — RESEARCH (targeted, official sources first):`,
        `  Search for official syllabus, weightages, and authoritative guides:`,
        `  - "${examLabel2} official syllabus ${curYear} topic weightage"`,
        `  - "${examLabel2} topper recommended books strategy"`,
        `  - "${examLabel2} high priority topics ${curYear}"`,
        `  Use web_fetch to extract actual content from top 1-2 results.`,
        `  Max 3 searches total.`,
        ``,
        `STEP 3 — CREATE DOCUMENT (create_document):`,
        `  Include: official syllabus/topic list, weightages, recommended books/resources with real verified links,`,
        `  week-by-week or phase-by-phase study schedule, what to prioritize first and why.`,
        `  Reference VICI for tracking: "your VICI goal plan" and "log progress via VICI habits" — NOT notebooks or external apps.`,
        `  Every resource or link listed must be real — only include links you actually verified with web_fetch.`,
        ``,
        `RULES:`,
        `- Do NOT fabricate book titles, author names, URLs, or statistics.`,
        `- Official sources > community sources. UPSC.gov.in > Reddit.`,
        `- NEVER recommend external tracking tools (notebooks, spreadsheets, Notion, Google Calendar) — the user tracks everything in VICI.`,
        `- NEVER recommend external mock test platforms (Testbook, Unacademy, InsightsIAS) as primary study tools — reference them only as supplementary exam simulators if highly specific and verified.`,
        footer,
      ].join('\n');
    }

    // Engineering/tech non-pipeline agent task (data science, code, analysis)
    if (['ENGINEERING', 'ENTREPRENEURSHIP'].includes(goalDomain.toUpperCase())) {
      return [
        header,
        `Execute this task with code and data analysis tools.`,
        ``,
        `STEP 1 — RECALL PRIOR WORK:`,
        `  Call memory_recall("${goalTitle}") to retrieve any saved file paths, dataset names, and prior findings.`,
        `  If a file path is returned, load it via input_file_paths in execute_code — do NOT re-download.`,
        ``,
        `STEP 2 — EXECUTE:`,
        `  execute_code (Python) is your primary tool.`,
        `  Pre-installed: numpy, pandas, scikit-learn, matplotlib, seaborn, scipy, requests`,
        `  Internet access inside sandbox. MANDATORY: print() all results.`,
        `  Save outputs: import os; os.makedirs('/tmp/output', exist_ok=True)`,
        `  Scale data before distance-based algorithms (KMeans, DBSCAN, PCA, etc.)`,
        `  After execute_code: call analyze_image on any plot URLs before writing the report.`,
        `  WARNING: memory_store, file_write are AGENT TOOLS — call AFTER execute_code, not inside Python.`,
        ``,
        `STEP 3 — REPORT (create_document):`,
        `  Combine printed code output + image analyses into a proper report with real findings.`,
        `  Include: what was computed, actual numbers, what they mean, recommendations.`,
        `  No placeholder values — every number must come from actual code output.`,
        ``,
        `STEP 4 — SAVE:`,
        `  Call memory_store with file paths and key findings for the next task.`,
        footer,
      ].join('\n');
    }

    // All other agent tasks (CAREER, PRODUCTIVITY, FINANCE, CREATIVE, etc.)
    // Resource curation is appropriate here.
    return [
      header,
      `Execute this task and deliver a high-quality, actionable document.`,
      ``,
      `STEP 1 — RECALL PRIOR CONTEXT:`,
      `  Call memory_recall("${goalTitle}") to retrieve relevant findings from previous tasks.`,
      ``,
      `STEP 2 — RESEARCH:`,
      `  Use web_search + web_fetch to find real, current information.`,
      `  For resource tasks: search for community-vetted recommendations (Reddit, official docs, reviews).`,
      `  Use web_fetch to extract actual resource names, real links, and specific details.`,
      `  Max 3 searches. Do NOT search for the same thing repeatedly.`,
      ``,
      `STEP 3 — CREATE DOCUMENT (create_document):`,
      `  Deliver a focused, practical document based on what you found.`,
      `  Include only real information — no invented links, names, or statistics.`,
      `  End with: specific next steps the user can take today.`,
      ``,
      `RULES:`,
      `- Never fabricate resource names, URLs, or authors. If you can't find a real link, say so.`,
      `- One create_document call = done. Do not search further after creating the document.`,
      footer,
    ].join('\n');
  }

  /**
   * Queue tasks as a dependency chain — each task only starts after the
   * previous one's agent session completes. The processor picks up
   * chainedTasks and queues the next one on completion.
   *
   * For chains with ≥ 2 agent-executable tasks, a synthesis report task is
   * auto-appended at the end. Intermediate tasks save to storage/memory only
   * (no user-facing documents); the synthesis task creates ONE consolidated report.
   */
  private queueTaskTriage(
    userId: string,
    goalId: string,
    goalTitle: string,
    goalDomain: string,
    tasks: Array<{ title: string; description?: string | null; task_type: string; executor?: string | null; content?: Record<string, unknown> | null }>,
    context: 'new_tasks' | 'task_completed',
    completedTaskTitle?: string,
  ): void {
    if (tasks.length === 0) return;

    const isPipeline = this.isPipelineDomain(goalDomain);

    // Synthesis only makes sense for pipeline domains with multiple agent tasks
    const agentTaskCount = tasks.filter((t) => this.classifyTask(t) === 'agent').length;
    const appendSynthesis = isPipeline && agentTaskCount >= 2;


    // Filter out tasks where the agent cannot add value (physical, practice, setup, reflection).
    // These tasks are for the user to do themselves — running the agent just produces chatbot output.
    const toolActionableTasks = tasks.filter((t) => {
      const intent = this.classifyTask(t);
      if (intent === 'agent' || intent === 'habit') return true;

      // For user tasks: only queue if the agent can add value via tools (research, finding resources)
      const text = `${t.title} ${t.description ?? ''}`.toLowerCase();

      // Skip physical/manual/setup tasks
      if (/\b(?:set up|setup|arrange|organize|clean|declutter|prepare|tidy)\b.*\b(?:space|room|desk|environment|area|workspace)\b/i.test(text)) {
        this.logger.log(`Skipping non-tool-actionable task: "${t.title}" (physical setup)`);
        return false;
      }
      // Skip pure practice/drill tasks
      if (/\b(?:practice|drill|rehearse|exercise|warm.?up)\b.*\b(?:scales?|chords?|exercises?|coordination|technique|finger|hand|posture|form)\b/i.test(text)) {
        this.logger.log(`Skipping non-tool-actionable task: "${t.title}" (physical practice)`);
        return false;
      }
      // Skip self-reflection tasks
      if (/\b(?:reflect on|journal about|self.assess|evaluate your own|assess your own)\b/i.test(text)) {
        this.logger.log(`Skipping non-tool-actionable task: "${t.title}" (self-reflection)`);
        return false;
      }
      // Skip "explore and apply" / "apply X in your" style practice tasks
      if (/\b(?:explore and apply|apply.*in your|practice.*in.*pieces?)\b/i.test(text)) {
        this.logger.log(`Skipping non-tool-actionable task: "${t.title}" (practice/apply task)`);
        return false;
      }

      return true;
    });

    if (toolActionableTasks.length === 0) {
      this.logger.log(`All ${tasks.length} tasks for goal=${goalId} are user-action only — no agent runs needed`);
      return;
    }

    // Build prompts for tool-actionable tasks only
    // In pipeline mode: intermediate steps are silent; synthesis at end is user-facing.
    // In direct mode: every task creates its own document (isFinalInChain=true for all).
    const chainedTasks = toolActionableTasks.map((t) => ({
      title: t.title,
      description: t.description,
      task_type: t.task_type,
      isFinal: !isPipeline, // non-pipeline: every task is "final" (creates its own document)
      agentPrompt: this.buildTaskPrompt(t, goalTitle, goalDomain, context, completedTaskTitle, !isPipeline),
    }));

    // Auto-append synthesis task for pipeline domains only
    if (appendSynthesis) {
      const agentTaskTitles = tasks
        .filter((t) => this.classifyTask(t) === 'agent')
        .map((t) => t.title);
      chainedTasks.push({
        title: `Final Report — ${goalTitle}`,
        description: null,
        task_type: 'REPORT',
        isFinal: true,
        agentPrompt: this.buildSynthesisPrompt(goalTitle, goalId, agentTaskTitles, goalDomain),
      });
    }

    // Queue only the FIRST task now; processor will chain the rest on completion
    const [first, ...rest] = chainedTasks;

    setImmediate(() => {
      void this.proactiveQueue
        .add(
          'agent-run',
          {
            userId,
            goalId,
            goalTitle,
            task: first.agentPrompt,
            triggeredAt: new Date().toISOString(),
            chainedTasks: rest, // processor queues next when this completes
          },
          { attempts: 1, removeOnComplete: 50, removeOnFail: 100 },
        )
        .then(() => {
          this.logger.log(
            `Queued chained agent tasks: 1 active + ${rest.length} pending for goal=${goalId}`,
          );
        })
        .catch((err: unknown) => {
          this.logger.warn(`Failed to queue task triage: ${String(err)}`);
        });
    });
  }

  // ── Week task generation (from goal milestones) ──────────────────────────

  /**
   * POST /goals/:goalId/tasks/generate-week
   * Breaks this week's milestones for the goal into tasks + habits via LLM.
   * Idempotent — returns existing tasks if already generated for the week.
   * Add ?force=true to regenerate (deletes existing week tasks first).
   */
  @Post('goals/:goalId/tasks/generate-week')
  @HttpCode(HttpStatus.OK)
  async generateWeekTasks(
    @Param('goalId', ParseUUIDPipe) goalId: string,
    @Body() dto: GenerateWeekTasksDto,
    @Query('force') force: string,
    @CurrentUser() user: AuthUser,
  ) {
    const result = await this.tasksService.generateWeekTasks(
      goalId,
      user.id,
      dto.week_start,
      force === 'true',
    );

    // After tasks are generated, immediately queue agent to triage + execute them.
    // ONLY queue if tasks were freshly created — not if returned from idempotency cache.
    // This prevents double-execution when the button is clicked multiple times.
    if (result.freshly_generated && result.generated.length > 0) {
      this.queueTaskTriage(
        user.id,
        goalId,
        result.goal_title,
        result.goal_domain,
        result.generated.map((t) => {
          const milestoneId = (t as { milestone_id?: string | null }).milestone_id;
          return {
            title: (t as { title: string }).title,
            description: (t as { description?: string }).description,
            task_type: (t as { task_type: string }).task_type,
            executor: milestoneId ? (result.milestone_executor_map[milestoneId] ?? null) : null,
            content: (t as { content?: Record<string, unknown> | null }).content,
          };
        }),
        'new_tasks',
      );
    }

    return result;
  }

  // ── Recommendations ───────────────────────────────────────────────────────

  /** GET /tasks/recommendations — agent-suggested tasks/habits pending user review */
  @Get('tasks/recommendations')
  async getRecommendations(@CurrentUser() user: AuthUser) {
    return this.tasksService.getRecommendations(user.id);
  }

  /** GET /tasks/recommendations/count — badge count (polled every 60s) */
  @Get('tasks/recommendations/count')
  async getRecommendationCount(@CurrentUser() user: AuthUser) {
    const count = await this.tasksService.getRecommendationCount(user.id);
    return { count };
  }

  /** POST /tasks/:id/accept — accept a recommendation → it joins the active task list */
  @Post('tasks/:id/accept')
  @HttpCode(HttpStatus.OK)
  async acceptRecommendation(
    @Param('id', ParseUUIDPipe) taskId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.tasksService.acceptRecommendation(taskId, user.id);
  }

  /** POST /tasks/:id/reject — reject a recommendation → hard-deleted */
  @Post('tasks/:id/reject')
  @HttpCode(HttpStatus.NO_CONTENT)
  async rejectRecommendation(
    @Param('id', ParseUUIDPipe) taskId: string,
    @CurrentUser() user: AuthUser,
  ) {
    await this.tasksService.rejectRecommendation(taskId, user.id);
  }

  // ── Task CRUD ────────────────────────────────────────────────────────────

  /** GET /tasks/today — tasks due today + this week's unscheduled tasks (includes cohort tasks) */
  @Get('tasks/today')
  async getTodayTasks(@CurrentUser() user: AuthUser) {
    return this.tasksService.getTodayTasks(user.id);
  }

  /**
   * GET /tasks/focus — Focus view: groups active tasks into
   *   { deep_work: [], quick_tasks: [], waiting: [] }
   */
  @Get('tasks/focus')
  async getFocusTasks(@CurrentUser() user: AuthUser) {
    return this.tasksService.getFocusTasks(user.id);
  }

  /**
   * GET /tasks/upcoming — tasks due in the next N days (default 14)
   * Optional query: ?days=30
   */
  @Get('tasks/upcoming')
  async getUpcomingTasks(
    @Query('days') days: string | undefined,
    @CurrentUser() user: AuthUser,
  ) {
    const daysNum = days ? parseInt(days, 10) : 14;
    return this.tasksService.getUpcomingTasks(user.id, daysNum);
  }

  /**
   * GET /tasks/week — all tasks for a week
   * Optional query: ?week_start=2026-02-24 (defaults to current Monday)
   */
  @Get('tasks/week')
  async getWeekTasks(
    @Query('week_start') weekStart: string | undefined,
    @CurrentUser() user: AuthUser,
  ) {
    return this.tasksService.getWeekTasks(user.id, weekStart);
  }

  /** GET /tasks/habits — all active habits (with recurrence rules) */
  @Get('tasks/habits')
  async getHabits(@CurrentUser() user: AuthUser) {
    return this.tasksService.getHabits(user.id);
  }

  /** POST /tasks — manually create a task or habit */
  @Post('tasks')
  @HttpCode(HttpStatus.CREATED)
  async createTask(@Body() dto: CreateTaskDto, @CurrentUser() user: AuthUser) {
    return this.tasksService.createTask(user.id, dto);
  }

  /** PATCH /tasks/:id — update title, status, priority, schedule, etc. */
  @Patch('tasks/:id')
  async updateTask(
    @Param('id', ParseUUIDPipe) taskId: string,
    @Body() dto: UpdateTaskDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.tasksService.updateTask(taskId, user.id, dto);
  }

  /** PATCH /tasks/:id/complete — mark a TASK as DONE (binary) */
  @Patch('tasks/:id/complete')
  async completeTask(
    @Param('id', ParseUUIDPipe) taskId: string,
    @CurrentUser() user: AuthUser,
  ) {
    const completed = await this.tasksService.completeTask(taskId, user.id);

    // After completing, immediately queue agent to triage + execute the next pending tasks
    if (completed.goal_id) {
      setImmediate(async () => {
        try {
          const { tasks: nextTasks, goal_domain } = await this.tasksService.getNextPendingTasksForGoal(
            completed.goal_id!,
            user.id,
          );
          if (nextTasks.length > 0) {
            this.queueTaskTriage(
              user.id,
              completed.goal_id!,
              completed.goal_id!, // goal title not readily available; agent will resolve
              goal_domain,
              nextTasks.map((t) => ({
                title: t.title,
                description: t.description,
                task_type: t.task_type,
              })),
              'task_completed',
              completed.title,
            );
          }
        } catch (err) {
          this.logger.warn(`Post-complete triage failed: ${String(err)}`);
        }
      });
    }

    return completed;
  }

  /** POST /tasks/:id/reschedule — change the due_at of a task (intraweek reschedule) */
  @Post('tasks/:id/reschedule')
  @HttpCode(HttpStatus.OK)
  async rescheduleTask(
    @Param('id', ParseUUIDPipe) taskId: string,
    @Body() dto: RescheduleTaskDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.tasksService.rescheduleTask(taskId, user.id, dto);
  }

  /** DELETE /tasks/:id — delete a task */
  @Delete('tasks/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async deleteTask(
    @Param('id', ParseUUIDPipe) taskId: string,
    @CurrentUser() user: AuthUser,
  ) {
    await this.tasksService.deleteTask(taskId, user.id);
  }

  // ── Habit logging ────────────────────────────────────────────────────────

  /**
   * POST /habits/:id/log — log a habit completion
   * Body: { value?, unit?, logged_date?, notes? }
   * For binary habits (did it / didn't it): omit value.
   * For quantitative habits (ran 4.8km): provide value + unit.
   */
  @Post('habits/:id/log')
  @HttpCode(HttpStatus.CREATED)
  async logHabit(
    @Param('id', ParseUUIDPipe) taskId: string,
    @Body() dto: LogHabitDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.tasksService.logHabit(taskId, user.id, dto);
  }

  /** GET /habits/:id/logs — habit completion history (last 30 logs) */
  @Get('habits/:id/logs')
  async getHabitLogs(
    @Param('id', ParseUUIDPipe) taskId: string,
    @Query('limit') limit: string | undefined,
    @CurrentUser() user: AuthUser,
  ) {
    const limitNum = limit ? parseInt(limit, 10) : 30;
    return this.tasksService.getHabitLogs(taskId, user.id, limitNum);
  }
}
