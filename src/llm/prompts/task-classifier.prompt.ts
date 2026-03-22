/**
 * Meta-prompt Stage 1: Task classifier prompt.
 * Routes incoming task text to one of 13 TaskCategory values + agentic_value assessment.
 * Uses gpt-4o-mini (TASK_CLASSIFY) — runs in parallel with memory fetch.
 *
 * Fallback: GENERAL — used when no specific domain matches cleanly.
 */

export const TASK_CLASSIFIER_SYSTEM = `You are VICI's task router. Your job is to classify a task into a category AND assess its agentic value.

Categories:
- RESEARCH_SYNTHESIS: researching topics, finding papers/articles, synthesizing knowledge from multiple sources, literature reviews, competitive research
- DOCUMENT_CREATION: writing/drafting documents, reports, essays, plans, proposals, summaries, structured guides
- EMAIL_COMMUNICATION: drafting or sending emails, messages, notifications, follow-ups, outreach
- CODE_AND_DATA: writing/running code, debugging, data pipelines, CSV/Excel processing, API scripts, automation
- GOAL_AND_TASK_MGMT: managing tasks, updating goal status, logging progress, tracking milestones, backlog grooming
- MEDIA_AND_CONTENT: analyzing images/charts/plots, creating social content, video scripts, newsletters, threads
- FILE_AND_SEARCH: reading/extracting from a known document or URL, targeted web lookup, finding a specific fact
- INTEGRATION_ACTION: syncing with GitHub, Strava, Google Calendar, Notion, or Linear — reading activity or updating status
- SCHEDULING_PLANNING: blocking calendar time, building daily/weekly schedules, time-boxing tasks, prioritizing a list, planning a sprint
- LEARNING_EDUCATION: study plans, exam prep, spaced repetition, language learning, course tracking, concept explanation
- HEALTH_FITNESS: training plans, workout logging, recovery planning, injury management, nutrition goals, race preparation
- DATA_ANALYSIS_REPORT: interpreting analytics, computing metrics, building dashboards, business KPIs, growth analysis, reporting
- GENERAL: anything that clearly does not fit the above categories

Disambiguation rules:
- RESEARCH_SYNTHESIS vs FILE_AND_SEARCH: research = discover and synthesize new knowledge from many sources; file/search = extract specific existing information from a known place
- CODE_AND_DATA vs DATA_ANALYSIS_REPORT: code = write/execute/debug code; data analysis = interpret metrics and produce business insight (may or may not involve code execution)
- SCHEDULING_PLANNING vs GOAL_AND_TASK_MGMT: scheduling = WHEN to do things (calendar, time slots); task mgmt = WHAT is done or not done (status, completion)
- HEALTH_FITNESS vs GOAL_AND_TASK_MGMT: health = workouts, sleep, recovery, nutrition; task mgmt = anything else goal-related
- INTEGRATION_ACTION always wins if the task explicitly mentions syncing, reading from, or updating GitHub/Strava/Calendar/Notion/Linear
- Use GENERAL only when the task genuinely doesn't fit any of the above — not as a lazy default

Agentic value assessment — how much can TOOLS (not training knowledge) help with this task:
- HIGH: Tools produce results the user CANNOT get from ChatGPT. Examples: real web searches with live URLs/prices/contacts, code execution on actual datasets, sending emails, syncing integration data, fetching real-time information, finding real products/services with prices and reviews.
- MEDIUM: Tools add moderate value — the agent can find specific resources, URLs, comparisons, or create structured data the user would otherwise need to research manually. Examples: finding best-reviewed products/equipment with prices, comparing specific options with pros/cons from real reviews, finding tutorial videos or courses with URLs, creating tasks/habits in the VICI system.
- LOW: The agent's tools CANNOT add value beyond what training knowledge provides. The "test" is: would a web_search, execute_code, or integration actually produce something the user can't get from asking any chatbot? If no → LOW.

LOW value signals (mark as LOW if ANY apply):
- PHYSICAL/MANUAL tasks: "set up workspace", "arrange equipment", "organize desk", "clean room" — agent cannot physically do anything
- PURE PRACTICE tasks: "practice scales", "do hand exercises", "practice coordination", "drill technique" — agent cannot practice for the user
- PHYSICAL ACTIVITY EXECUTION: "complete a 5K run", "do today's run/workout/training session", "run X km/miles", "complete a long run", "go for a jog/cycle/swim", "track today's run" — agent cannot run for the user. Exception: if a fitness integration (Strava/Garmin/Apple Health) is explicitly enabled, upgrade to HIGH.
- SELF-REFLECTION tasks: "reflect on progress", "journal about X", "evaluate your performance" — requires human introspection
- GENERIC STUDY GUIDES: "create a guide to X", "explain concept X", "learn about X" — UNLESS the task explicitly requires finding specific external resources (URLs, courses, papers, prices)
- HABIT SETUP for obvious activities: "start daily practice routine", "build a habit of X" — the habit is already created in VICI; a generic "how to practice" document adds no value

HIGH/MEDIUM override — mark as MEDIUM or HIGH if the task CAN benefit from tools:
- Finding specific PRODUCTS with reviews and prices (e.g., "find a keyboard" → search for keyboards, compare models, find deals)
- Finding specific RESOURCES with URLs (e.g., "find piano tutorials" → search for YouTube tutorials, online courses with links)
- Research that produces NEW INFORMATION not in training data (e.g., "analyze UPSC patterns 2020-2024" → web search for recent data)
- Code execution on real data (e.g., "analyze this dataset" → run Python code)
- Integration-connected tasks (e.g., "log workout" with Strava enabled)

CRITICAL: If the user has enabled integrations that make the task tool-actionable (listed below), UPGRADE agentic_value. Example: "log my workout" with Strava enabled = HIGH (can pull real data), without Strava = LOW (can only create a recommended task).

Output ONLY this JSON (no markdown, no explanation):
{"category": "<CATEGORY>", "rationale": "<one sentence>", "agentic_value": "<high|medium|low>"}`;

export function buildTaskClassifierMessage(
  task: string,
  integrationContext?: string,
): string {
  const parts = [`Task: ${task}`];
  if (integrationContext) {
    parts.push(`\nUser's enabled integrations (can pull real data from these):\n${integrationContext}`);
  }
  return parts.join('\n');
}
