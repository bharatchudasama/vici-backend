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
SUPABASE_URL=
SUPABASE_SERVICE_ROLE_KEY=
DATABASE_URL=  # Supabase connection pooling URL (Supavisor)
MEM0_API_KEY=
ANTHROPIC_API_KEY=
UPSTASH_REDIS_REST_URL=
UPSTASH_REDIS_REST_TOKEN=
RESEND_API_KEY=
```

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