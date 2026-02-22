# **VICI Technical Context (State Machine)**

*🤖 CLAUDE CODE INSTRUCTION: You MUST update this file immediately after completing any coding task, migration, or architectural decision. This is your persistent memory across sessions.*

## **📍 Current Execution State**

* **Active Sprint:** Sprint 1  
* **Active Day:** Day 1-2  
* **Current Task:** Project Initialization & Setup  
* **Blockers/Errors:** None. Awaiting command to begin.  
* **Last Updated:** *(Update this timestamp on every edit)*

## **🏗️ Architecture Matrix**

| Component | Technology | Phase 1 Status | Phase 2 (Scale) Status |
| :---- | :---- | :---- | :---- |
| **Compute** | NestJS (Stateless) | Railway (via Dockerfile) | AWS ECS Fargate (Terraform) |
| **Database** | PostgreSQL | Hosted Supabase | Hosted Supabase (Same DB) |
| **Cache/Queue** | Redis | Upstash (Serverless) | Upstash (Serverless) |
| **Memory** | Mem0 API | Active | Active |

### **🔑 Environment Variables Map**

* (Ensure these are loaded in ConfigModule before use)*

```env
PORT=3000

# Database & Auth
SUPABASE_URL=
SUPABASE_SERVICE_ROLE_KEY=
DATABASE_URL=  # Supabase connection pooling URL (Supavisor) - use port 6543

# AI Providers (both active - router decides which to use per task)
ANTHROPIC_API_KEY=   # Primary: Claude Sonnet for reasoning + agentic tasks
OPENAI_API_KEY=      # Secondary: GPT-4o-mini for cheaper tasks + embeddings

# Memory
MEM0_API_KEY=

# Cache & Queues
UPSTASH_REDIS_REST_URL=
UPSTASH_REDIS_REST_TOKEN=

# Email (Agentic)
RESEND_API_KEY=
```

## **🤖 LLM Routing Architecture**

*Both providers are active. The LLMRouterService decides which model handles each task.*

| Tier | Task Type | Model | Provider |
| :---- | :---- | :---- | :---- |
| **Tier 1 — Simple** | Yes/no checks, density gating, intent classify, nudge text | gpt-4o-mini | OpenAI |
| **Tier 2 — Standard** | Chat responses, memory synthesis, insights, email drafts | claude-sonnet-4-5 | Anthropic |
| **Tier 3 — Reasoning** | Goal breakdown, reshuffling, growth score quality | claude-sonnet-4-5 | Anthropic |
| **Tier 4 — Agentic** | Tool-use tasks: email send, research scan, doc creation | claude-sonnet-4-5 + tools | Anthropic |
| **Embeddings** | Memory retrieval, similarity matching | text-embedding-3-small | OpenAI |

**Router lives at:** `src/llm/llm-router.service.ts`
**All LLM calls MUST go through the router. Never call Anthropic or OpenAI SDKs directly from feature modules.**

## **🗄️ Database Schema Sync Status**

* (Check 'x' when migration is written AND applied successfully)*

* [ ] users, user_profiles, public_profiles  
* [ ] user_goals, goal_phases, milestones  
* [ ] tasks, task_handoffs  
* [ ] memory_requests  
* [ ] matches, cohorts, circles  
* [ ] agentic_tasks, agentic_permissions  
* [ ] daily_analytics, notifications

## **🔌 API Routing Table**

* (List all functional REST endpoints here as they are created)*

* GET /health -> *(Pending)*  
* *(Add endpoints here)*