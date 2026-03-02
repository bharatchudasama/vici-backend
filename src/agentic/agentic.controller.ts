import {
  Controller,
  Post,
  Get,
  Patch,
  Param,
  Body,
  UseGuards,
  HttpCode,
  HttpStatus,
  BadRequestException,
} from '@nestjs/common';
import { InjectQueue } from '@nestjs/bull';
import * as Bull from 'bull';
import { SupabaseAuthGuard } from '../auth/guards/supabase-auth.guard.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import type { AuthUser } from '../auth/interfaces/auth-user.interface.js';
import { AgenticService } from './agentic.service.js';
import { SkillRegistryService } from './skill-registry.service.js';
import type { DailyExecutionJobData } from './interfaces/agentic.interface.js';
import { SupabaseService } from '../supabase/supabase.service.js';

/**
 * AgenticController — HTTP endpoints for the proactive execution engine.
 *
 * POST /api/v1/agentic/briefs/generate   → enqueue daily execution (202 Accepted)
 * GET  /api/v1/agentic/briefs/today      → fetch today's cached brief
 * GET  /api/v1/agentic/tasks             → list user's agentic task history
 * PATCH /api/v1/agentic/tasks/:id/approve → approve a PARTIAL task draft
 */
@Controller('agentic')
@UseGuards(SupabaseAuthGuard)
export class AgenticController {
  constructor(
    @InjectQueue('proactive') private readonly proactiveQueue: Bull.Queue,
    private readonly agenticService: AgenticService,
    private readonly skillRegistry: SkillRegistryService,
    private readonly supabase: SupabaseService,
  ) {}

  /**
   * Enqueue daily execution for the authenticated user.
   * Returns 202 Accepted immediately; progress streamed via WebSocket /briefs namespace.
   */
  @Post('briefs/generate')
  @HttpCode(HttpStatus.ACCEPTED)
  async generateBrief(@CurrentUser() user: AuthUser) {
    const jobData: DailyExecutionJobData = {
      userId: user.id,
      triggeredAt: new Date().toISOString(),
    };

    const job = await this.proactiveQueue.add('daily-execution', jobData, {
      attempts: 3,
      backoff: { type: 'exponential', delay: 3000 },
      removeOnComplete: 50,
      removeOnFail: 200,
    });

    return {
      status: 'processing',
      job_id: String(job.id),
      message:
        'Daily execution queued. Subscribe to real-time updates via WebSocket at /briefs.',
      subscribe_hint: `emit('subscribe', { userId: '${user.id}' }) on namespace /briefs`,
    };
  }

  /**
   * Retrieve today's cached daily brief for the authenticated user.
   * Returns 200 with the brief, or { status: 'not_ready' } if not yet generated.
   */
  @Get('briefs/today')
  async getTodayBrief(@CurrentUser() user: AuthUser) {
    const today = new Date().toISOString().split('T')[0];

    const { data } = await this.supabase.admin
      .from('daily_briefs')
      .select('brief_data, created_at')
      .eq('user_id', user.id)
      .eq('brief_date', today)
      .single();

    if (!data) {
      return {
        status: 'not_ready',
        message: "Today's brief has not been generated yet.",
        hint: 'POST /api/v1/agentic/briefs/generate to start execution.',
      };
    }

    return data['brief_data'];
  }

  /**
   * List the user's recent agentic task history (last 50).
   */
  @Get('tasks')
  async listTasks(@CurrentUser() user: AuthUser) {
    return this.agenticService.listForUser(user.id);
  }

  /**
   * Approve a PARTIAL task that is awaiting_approval.
   * The draft transitions to 'approved' status.
   */
  @Patch('tasks/:id/approve')
  async approveTask(
    @Param('id') agenticTaskId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.agenticService.approve(agenticTaskId, user.id);
  }

  // ── Permissions ───────────────────────────────────────────────────────────

  /**
   * Get the authenticated user's agentic permissions.
   */
  @Get('permissions')
  async getPermissions(@CurrentUser() user: AuthUser) {
    const { data } = await this.supabase.admin
      .from('agentic_permissions')
      .select('*')
      .eq('user_id', user.id)
      .single();

    // Return defaults if no row yet
    return data ?? {
      user_id: user.id,
      email_enabled: false,
      document_enabled: false,
      research_enabled: true,
      scheduling_enabled: false,
      code_execution_enabled: false,
      auto_approve: false,
      daily_token_budget: 50000,
    };
  }

  /**
   * Upsert the authenticated user's agentic permissions.
   * Only boolean flags and token budget can be set — sender_email / sender_name
   * are intentionally excluded until email integration is wired.
   */
  @Patch('permissions')
  async updatePermissions(
    @CurrentUser() user: AuthUser,
    @Body() body: {
      email_enabled?: boolean;
      document_enabled?: boolean;
      research_enabled?: boolean;
      scheduling_enabled?: boolean;
      code_execution_enabled?: boolean;
      auto_approve?: boolean;
      daily_token_budget?: number;
    },
  ) {
    const allowed = [
      'email_enabled', 'document_enabled', 'research_enabled',
      'scheduling_enabled', 'code_execution_enabled', 'auto_approve',
      'daily_token_budget',
    ];

    const patch: Record<string, unknown> = { user_id: user.id, updated_at: new Date().toISOString() };
    for (const key of allowed) {
      if (body[key as keyof typeof body] !== undefined) {
        patch[key] = body[key as keyof typeof body];
      }
    }

    if (patch['daily_token_budget'] !== undefined) {
      const budget = patch['daily_token_budget'] as number;
      if (budget < 1000 || budget > 500000) {
        throw new BadRequestException('daily_token_budget must be between 1000 and 500000');
      }
    }

    const { data, error } = await this.supabase.admin
      .from('agentic_permissions')
      .upsert(patch, { onConflict: 'user_id' })
      .select('*')
      .single();

    if (error) throw new BadRequestException(error.message);
    return data;
  }

  // ── Admin / Dev ───────────────────────────────────────────────────────────

  /**
   * Seed built-in skills into the skill_registry.
   * Dev/staging only — no auth guard equivalent here (use in controlled env).
   * A small representative set is seeded; add more in the seed script.
   */
  @Post('skills/seed')
  @HttpCode(HttpStatus.OK)
  async seedSkills(@CurrentUser() user: AuthUser) {
    void user; // auth required but user info not needed

    const BUILT_IN_SKILLS = [
      {
        skill_name: 'research-academic-papers',
        description: 'Search and summarise academic papers from arXiv, Google Scholar, and PubMed',
        example_queries: [
          'research papers on topic', 'find academic studies', 'look up research',
          'literature review', 'search for papers', 'find studies about', 'review latest research',
          'find papers on', 'research recent papers', 'academic research on',
        ],
        content: `# Research Academic Papers\n\nFind, read, and summarise academic papers relevant to a query.\n\n## How to use\nUse web_search with site:arxiv.org or Google Scholar queries. Fetch the abstract page. Extract title, authors, key findings, and year. Return a ranked list of the top 3-5 papers with 2-sentence summaries.`,
        meta_data: { requires_network: true, estimated_execution_time_seconds: 30 },
      },
      {
        skill_name: 'create-excel-report',
        description: 'Generate formatted Excel reports with charts using openpyxl',
        example_queries: [
          'create Excel file', 'generate spreadsheet', 'make xlsx report', 'create Excel report',
          'build Excel dashboard', 'generate Excel with charts', 'create data spreadsheet',
          'produce Excel output', 'export data to Excel',
        ],
        content: `# Create Excel Report\n\nGenerate .xlsx files with formatted tables and bar/line charts.\n\n## Code template\n\`\`\`python\nimport openpyxl\nfrom openpyxl.chart import BarChart, Reference\nwb = openpyxl.Workbook()\nws = wb.active\nws.title = "Report"\n# Add data and chart here\nwb.save("report.xlsx")\nprint("Report saved")\n\`\`\``,
        meta_data: { requires_libraries: ['openpyxl'], requires_network: false, estimated_execution_time_seconds: 10 },
      },
      {
        skill_name: 'extract-pdf-text',
        description: 'Extract text and tables from PDF documents using pdfplumber',
        example_queries: [
          'read PDF document', 'extract text from PDF', 'process PDF file', 'parse PDF',
          'extract tables from PDF', 'read PDF content', 'analyse PDF', 'extract PDF data',
          'open PDF and extract', 'PDF text extraction',
        ],
        content: `# Extract PDF Text\n\nPull all text and table data from a PDF file.\n\n## Code template\n\`\`\`python\nimport pdfplumber\nwith pdfplumber.open("document.pdf") as pdf:\n    for page in pdf.pages:\n        print(page.extract_text())\n        for table in page.extract_tables():\n            print(table)\n\`\`\``,
        meta_data: { requires_libraries: ['pdfplumber'], requires_network: false, estimated_execution_time_seconds: 15 },
      },
      {
        skill_name: 'data-analysis-pandas',
        description: 'Analyse CSV or tabular data with pandas: descriptive stats, correlations, visualisations',
        example_queries: [
          'analyse CSV results', 'analyse experiment data', 'process spreadsheet data',
          'data analysis on CSV', 'compute statistics from data', 'analyse tabular data',
          'explore dataset', 'statistical analysis', 'generate data insights',
          'visualise data', 'analyse CSV file', 'process experiment results',
        ],
        content: `# Data Analysis with Pandas\n\nLoad a CSV, compute stats, and generate a summary.\n\n## Code template\n\`\`\`python\nimport pandas as pd\nimport matplotlib.pyplot as plt\ndf = pd.read_csv("data.csv")\nprint(df.describe())\ndf.hist(figsize=(10,6))\nplt.tight_layout()\nplt.savefig("analysis.png")\n\`\`\``,
        meta_data: { requires_libraries: ['pandas', 'matplotlib'], requires_network: false, estimated_execution_time_seconds: 20 },
      },
      {
        skill_name: 'draft-professional-email',
        description: 'Draft a professional email given a purpose, recipient role, and key points',
        example_queries: [
          'write email to professor', 'draft email to colleague', 'send email about',
          'email professor about collaboration', 'write professional email', 'compose email',
          'draft email requesting', 'write email for follow-up', 'send message to',
          'email about partnership', 'write outreach email',
        ],
        content: `# Draft Professional Email\n\nWrite a professional email. Structure: subject line, greeting, 2-3 body paragraphs (context → ask → next steps), sign-off.\n\n## Rules\n- Tone: professional but warm\n- Length: under 200 words unless detail is required\n- Always include a clear single ask or call-to-action\n- Do NOT fabricate names, dates, or specifics not provided`,
        meta_data: { requires_network: false, estimated_execution_time_seconds: 5 },
      },
      {
        skill_name: 'create-weekly-plan',
        description: 'Create a structured weekly plan from a list of goals or milestones',
        example_queries: [
          'plan my week', 'weekly schedule', 'organise week', 'create weekly schedule',
          'plan tasks for week', 'structure weekly work', 'week planning', 'schedule weekly goals',
          'daily plan for week', 'plan the week ahead',
        ],
        content: `# Create Weekly Plan\n\nGiven a list of goals or tasks, produce a day-by-day schedule.\n\n## Rules\n- Mon–Fri only unless user specifies weekend work\n- Group similar tasks together (deep work blocks)\n- Include buffer time (15–20% of each day)\n- Output as a markdown table: Day | Time | Task | Priority`,
        meta_data: { requires_network: false, estimated_execution_time_seconds: 8 },
      },
      {
        skill_name: 'summarise-document',
        description: 'Produce a structured summary of a long document: TL;DR, key points, action items',
        example_queries: [
          'summarise document', 'create summary', 'summarize text', 'summarise article',
          'key points from document', 'extract main points', 'document summary',
          'TLDR of document', 'brief summary of', 'condense document',
        ],
        content: `# Summarise Document\n\nRead the provided text and return:\n1. **TL;DR** (1–2 sentences)\n2. **Key Points** (bullet list, max 7)\n3. **Action Items** (if any)\n4. **Open Questions** (if any)\n\nBe concise. Do not pad with filler.`,
        meta_data: { requires_network: false, estimated_execution_time_seconds: 10 },
      },
      {
        skill_name: 'create-powerpoint',
        description: 'Generate a PowerPoint presentation from an outline using python-pptx',
        example_queries: [
          'create PowerPoint presentation', 'make slides', 'build presentation deck',
          'generate PowerPoint', 'create slide deck', 'make a presentation',
          'build PowerPoint from outline', 'create PPTX', 'generate slides for',
          'create presentation about',
        ],
        content: `# Create PowerPoint\n\nGenerate a .pptx file from a structured outline.\n\n## Code template\n\`\`\`python\nfrom pptx import Presentation\nfrom pptx.util import Pt\nprs = Presentation()\ntitle_slide = prs.slides.add_slide(prs.slide_layouts[0])\ntitle_slide.shapes.title.text = "Title Here"\nfor section in sections:\n    slide = prs.slides.add_slide(prs.slide_layouts[1])\n    slide.shapes.title.text = section["title"]\n    slide.placeholders[1].text = "\\n".join(section["bullets"])\nprs.save("presentation.pptx")\n\`\`\``,
        meta_data: { requires_libraries: ['python-pptx'], requires_network: false, estimated_execution_time_seconds: 15 },
      },
    ];

    // forceReseed=true: delete existing built-in skills and re-embed with richer text
    // so that real task titles match correctly via pgvector similarity.
    await this.skillRegistry.seedBuiltInSkills(BUILT_IN_SKILLS, true);
    return { seeded: BUILT_IN_SKILLS.length, skills: BUILT_IN_SKILLS.map(s => s.skill_name) };
  }

  /**
   * Search the skill registry — useful for testing semantic search quality.
   */
  @Get('skills/search')
  async searchSkills(@CurrentUser() user: AuthUser) {
    void user;
    // In a real endpoint we'd take a query param; for testing use a fixed query
    return { message: 'Use POST /agentic/skills/search with { query } body' };
  }

  @Post('skills/search')
  @HttpCode(HttpStatus.OK)
  async searchSkillsPost(
    @CurrentUser() user: AuthUser,
    @Body() body: { query: string; limit?: number },
  ) {
    void user;
    if (!body.query) throw new BadRequestException('query is required');
    return this.skillRegistry.findRelevantSkills(body.query, '', body.limit ?? 5);
  }
}
