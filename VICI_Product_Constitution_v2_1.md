# **VICI PRODUCT CONSTITUTION v2.1**

## **The Definitive Specification for VICI: AI Execution Partner + Agentic Assistant**

**Last Updated:** February 21, 2026  
**Status:** Authoritative Source of Truth  
**Audience:** Engineering, Product, AI Development, External LLMs

## **DOCUMENT PURPOSE**

This document is the **single source of truth** for VICI's functionality. It:

* Defines all features with implementation precision  
* Clarifies behavior of every module  
* Defines system interactions and data flows  
* Aligns with pitch deck vision (agentic execution, adaptive re-optimization, outcome protection)  
* Is machine-readable for code generation by Claude Code and other LLMs

## **0. FIRST PRINCIPLES (IMMUTABLE)**

These rules override everything else in the system:

### **Core Axioms**

1. **Users have Goals** — Goals are the atomic unit for ambitious, multi-week objectives  
2. **Tasks are optional** — Users CAN add tasks if they want, but VICI focuses on goal execution  
3. **Goals decompose into Phases** — AI-generated, user-validated structure  
4. **Phases contain Milestones** — Concrete checkpoints for progress  
5. **Planning is context-aware** — VICI considers existing calendar, energy levels, optimal task timing, and ordering to prevent burnout and maximize completion rates  
6. **Memory accumulates Context** — Every interaction builds user profile  
7. **Plans adapt automatically** — When life disrupts, VICI reshuffles without manual replanning  
8. **Community matching is stage-based** — Free users connect with people 2-4 weeks ahead; **Premium users can connect irrespective of stage**  
9. **Intelligence is personalized** — Responses adapt to user domain, skill level, learning style  
10. **AI suggests AND executes** — AI can perform agentic tasks autonomously (send emails, create reports, run experiments, book appointments) BUT changes to plans and creation of plans require user authorization  
11. **Privacy is sacred** — User data is never monetized or resold  
12. **Progress is protected** — Focus on outcomes (goal completion), not tasks (busy work)

### **What VICI Is NOT**

* ❌ Just a task manager (Todoist, Asana) — though tasks are supported  
* ❌ A generic AI chatbot (ChatGPT, Perplexity)  
* ❌ A passive knowledge base (Notion, Obsidian)  
* ❌ A social network (LinkedIn)

### **What VICI IS**

* ✅ **The first persistent execution layer for ambitious goals**  
* ✅ AI that owns your goal AND executes peripheral work  
* ✅ Agentic assistant that handles research, planning, coordination, automation  
* ✅ Execution partner that considers your energy, calendar, and optimal task ordering  
* ✅ Community that connects you with people who've done it

### **Agentic Capabilities (What VICI Does Autonomously)**

VICI can execute these actions **without user approval** (user configures permissions once):

* 📧 **Send emails** — Appointment requests, follow-ups, networking  
* 📊 **Create reports** — Weekly summaries, progress reports, data analysis  
* 🔬 **Run experiments** — Execute scripts, collect data, log results  
* 📅 **Schedule meetings** — Book appointments, coordinate with others  
* 🔍 **Research tasks** — Scan papers, summarize findings, extract insights  
* 📝 **Draft documents** — Generate outlines, write sections, format content  
* 🤖 **API integrations** — Pull data from external services, automate workflows

**User authorization required for:**

* ✋ Changes to goal structure or deadlines  
* ✋ Creation of new phases or milestones  
* ✋ Significant resource allocation (>$50 spend, >2 hours commitment)  
* ✋ Deleting completed work

## **1. CORE DOMAIN: GOALS, TASKS & EXECUTION**

### **1.1 Goals**

**Definition:** A Goal is a user's declared objective with a target completion date.

#### **Goal Schema**

```typescript
interface Goal {  
  id: string;  
  user_id: string;  
  title: string;                    // "Submit workshop paper on memory-efficient fine-tuning"  
  description?: string;              // Optional long-form context  
  target_date: Date;                 // Deadline  
  domain: string;                    // "research", "exam_prep", "startup", "fitness"  
  status: "active" | "completed" | "paused" | "abandoned";  
  created_at: Date;  
  updated_at: Date;  
}
```

#### **Goal Characteristics**

* **Singular focus:** One active goal per user initially (can expand to multiple in Pro tier)  
* **Time-bounded:** Must have target completion date  
* **Domain-specific:** Categorized for personalization and matching  
* **AI-decomposable:** Must be translatable into phases and milestones

#### **Goal Clarity Handling**

**Problem:** Users often enter vague goals ("get better at coding", "be healthier")  
**VICI's Job:** Infer what they mean based on user context and memory, then offer inline clarification options.  
**Flow:**  
```
User inputs: "get better at coding"

VICI analyzes:  
- User profile: Computer Science student, intermediate  
- Recent memory: "User is preparing for tech interviews"  
- Context: Currently in semester break

VICI response:  
"I think you mean one of these. Pick the right goal:  
1. 🎯 Pass LeetCode medium problems consistently (for interview prep)  
2. 🎯 Build 3 full-stack projects (for portfolio)  
3. 🎯 Master React + TypeScript (for specific tech stack)  
4. ✏️ Let me specify something else"

User clicks option 1 → Goal clarified as:  
"Solve 50 LeetCode medium problems with 80%+ success rate in 6 weeks"
```

**Good Goals (User may enter these):**  
✅ "Publish research paper on distributed RL in 3 months"  
✅ "Score 300+ on GRE by August 15, 2026"  
✅ "Launch MVP for SaaS product by Q3 2026"  
**Vague Goals (User enters, VICI clarifies):**  
⚠️ "Get better at coding" → VICI infers + offers options  
⚠️ "Be healthier" → VICI asks clarifying questions  
⚠️ "Learn ML" → VICI contextualizes based on user background

### **1.2 Tasks (Optional)**

**Definition:** Tasks are optional execution units that users can add if they want granular tracking beyond phases/milestones.

#### **Task Schema**

```sql
CREATE TABLE tasks (  
  task_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),  
  project_id UUID, -- Optional: Group tasks by project/workspace  
  goal_id UUID REFERENCES user_goals(id), -- Link to parent goal  
  created_by UUID REFERENCES users(id),  
  assigned_to UUID REFERENCES users(id), -- Current assignee (nullable)  
  parent_task_id UUID REFERENCES tasks(task_id), -- Vertical breakdown  
  root_task_id UUID REFERENCES tasks(task_id), -- Top-level ancestor (fast tree queries)  
  task_type TEXT DEFAULT 'TASK', -- 'TASK' or 'HABIT'  
  status TEXT DEFAULT 'TODO', -- 'TODO', 'IN_PROGRESS', 'BLOCKED', 'REVIEW', 'DONE'  
  priority INTEGER DEFAULT 3, -- 1 (highest) to 5 (lowest)  
  title TEXT NOT NULL,  
  description TEXT,  
  start_at TIMESTAMP, -- Intended/earliest start time (nullable)  
  due_at TIMESTAMP, -- Optional deadline  
  expected_duration_minutes INTEGER, -- Estimated effort (planning aid)  
  energy_level_required TEXT, -- 'low', 'medium', 'high' (for scheduling)  
  optimal_time_of_day TEXT, -- 'morning', 'afternoon', 'evening', 'night' (user preference)  
  recurrence_rule JSONB, -- Daily/weekly/custom (habits) e.g. {"frequency": "daily", "interval": 1}  
  content JSONB, -- Checklists, AI context, metadata  
  created_at TIMESTAMP DEFAULT NOW(),  
  updated_at TIMESTAMP DEFAULT NOW()  
);

CREATE INDEX idx_tasks_user_status ON tasks(assigned_to, status) WHERE assigned_to IS NOT NULL;  
CREATE INDEX idx_tasks_goal ON tasks(goal_id);  
CREATE INDEX idx_tasks_due ON tasks(due_at) WHERE due_at IS NOT NULL;  
CREATE INDEX idx_tasks_parent ON tasks(parent_task_id);
```

#### **Task Handoffs (Audit Trail)**

```sql
CREATE TABLE task_handoffs (  
  handoff_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),  
  task_id UUID REFERENCES tasks(task_id),  
  from_user UUID REFERENCES users(id),  
  to_user UUID REFERENCES users(id),  
  reason TEXT,  
  handed_off_at TIMESTAMP DEFAULT NOW()  
);

CREATE INDEX idx_handoffs_task ON task_handoffs(task_id);
```

#### **Key Task Features**

1. **Optional:** Users don't need to create tasks; phases + milestones are sufficient  
2. **Hierarchical:** Tasks can have subtasks (infinite depth via parent_task_id)  
3. **Delegatable:** Tasks can be reassigned (handoff audit trail)  
4. **Habit support:** Recurring tasks via recurrence_rule  
5. **Energy-aware:** Tasks tagged with required energy level for smart scheduling  
6. **Time-aware:** VICI schedules tasks based on optimal time of day

### **1.3 Goal Phases**

**Definition:** AI-generated breakdown of a goal into sequential execution stages.

#### **Phase Schema**

```typescript
interface GoalPhase {  
  id: string;  
  goal_id: string;  
  phase_number: number;              // 1, 2, 3, etc. (sequential)  
  title: string;                     // "Literature Review"  
  description: string;               // What this phase accomplishes  
  estimated_duration_days: number;   // AI-estimated time to complete  
  start_date?: Date;                 // Calculated based on prior phases  
  end_date?: Date;                   // Calculated deadline for this phase  
  status: "pending" | "active" | "completed" | "skipped";  
  created_at: Date;  
  updated_at: Date;  
}
```

#### **Phase Generation Logic**

1. User declares goal + deadline  
2. LLM analyzes goal complexity and domain  
3. LLM generates 3-7 phases (typical range)  
4. Each phase gets estimated duration  
5. Phases are presented to user for validation  
6. User can accept, modify, or regenerate

#### **Phase Example (Research Paper Goal)**

Goal: "Submit workshop paper on memory-efficient fine-tuning" (8 weeks)

Phase 1: Literature Review (Week 1)  
- Scan recent papers  
- Identify gaps vs. saturation

Phase 2: Baseline Reproduction (Week 2)  
- Reproduce strongest baseline  
- Establish credibility

Phase 3: Method Design (Weeks 3-4)  
- Design targeted efficiency intervention  
- Identify 2 key datasets

Phase 4: Experimentation (Week 5)  
- Stress-test method  
- Collect results

Phase 5: Analysis (Week 6)  
- Analyze accuracy vs. compute trade-offs  
- Generate ablation studies

Phase 6: Writing (Weeks 7-8)  
- Draft narrative focused on contribution clarity  
- Submit to workshop

### **1.4 Milestones**

**Definition:** Concrete checkpoints within a phase that mark measurable progress.

#### **Milestone Schema**

```typescript
interface Milestone {  
  id: string;  
  phase_id: string;  
  title: string;                     // "Read top 10 papers in target area"  
  description?: string;              // Optional details  
  completed: boolean;  
  completed_at?: Date;  
  created_at: Date;  
}
```

#### **Milestone Characteristics**

* **Actionable:** Can be marked complete with binary yes/no  
* **Measurable:** User knows when it's done  
* **Phase-scoped:** All milestones belong to exactly one phase  
* **AI-suggested, user-validated:** LLM proposes, user confirms

#### **Milestone Examples (for Literature Review Phase)**

Phase 1: Literature Review  
├─ ✓ Identify top 3 conferences in target area  
├─ ✓ Read 10 most-cited papers from last 2 years  
├─ ⏳ Find 2 papers that ignore the gap we're targeting  
└─ ⏳ Document common experimental setups

### **1.5 Automatic Reshuffling (Adaptive Replanning)**

**Definition:** When user falls behind or life disrupts, VICI automatically adjusts the plan to preserve goal completion while considering energy levels, calendar constraints, and optimal task ordering.

#### **Enhanced Reshuffling Logic (With Context Awareness)**

```python
def reshuffle_plan(goal_id: str, reason: str) -> GoalPhase[]:  
    """  
    Automatically adapt plan when disruption occurs  
    Considers: existing calendar, energy patterns, task ordering  
    """  
    # 1. Load current state  
    goal = get_goal(goal_id)  
    phases = get_phases(goal_id)  
    user_calendar = get_user_calendar(goal.user_id)  
    energy_patterns = get_user_energy_patterns(goal.user_id)  
      
    # 2. Calculate constraints  
    days_remaining = (goal.target_date - datetime.now()).days  
    available_hours = calculate_available_hours(user_calendar, days_remaining)  
      
    # 3. LLM analyzes situation with context  
    llm_prompt = f"""  
    Goal: {goal.title}  
    Original deadline: {goal.target_date}  
    Days remaining: {days_remaining}  
    Available hours: {available_hours}  
      
    User constraints:  
    - Existing calendar: {format_calendar_blocks(user_calendar)}  
    - Energy patterns: {format_energy_patterns(energy_patterns)}  
    - Completion history: {get_completion_rate(goal.user_id)}  
      
    Reason for reshuffling: {reason}  
      
    Remaining phases:  
    {format_phases(remaining_phases)}  
      
    Optimize remaining phases to:  
    1. Preserve core contribution  
    2. Respect energy levels (schedule high-energy tasks when user is most productive)  
    3. Avoid calendar conflicts  
    4. Order tasks to prevent burnout (alternate intense/light work)  
    5. Maximize completion rate based on user patterns  
    6. Compress non-critical phases  
    7. Maintain deadline viability  
      
    Return: Updated phase breakdown with:  
    - New estimates  
    - Recommended task ordering  
    - Energy-matched scheduling  
    """  
      
    # 4. Generate new plan  
    new_phases = llm.generate(llm_prompt)  
      
    # 5. Show user what changed  
    show_reshuffling_summary(original_phases, new_phases)  
      
    # 6. User confirms (required for plan changes)  
    if user_confirms():  
        update_phases(goal_id, new_phases)  
        log_reshuffling_event(goal_id, reason, new_phases)  
          
        # 7. Update task scheduling based on energy patterns  
        reschedule_tasks_by_energy(goal_id, energy_patterns)  
      
    return new_phases
```

#### **Context-Aware Scheduling**

```python
def schedule_task_optimally(task: Task, user_id: str):  
    """  
    Schedule task based on:  
    - User's energy patterns (morning person vs night owl)  
    - Calendar availability  
    - Task energy requirements  
    - Burnout prevention (alternate high/low intensity)  
    """  
    energy_patterns = get_user_energy_patterns(user_id)  
    calendar = get_user_calendar(user_id)  
    recent_tasks = get_recent_tasks(user_id, days=7)  
      
    # Prevent burnout: If last 3 tasks were high-energy, prioritize low-energy next  
    if all(t.energy_level_required == 'high' for t in recent_tasks[-3:]):  
        priority_energy = 'low'  
    else:  
        priority_energy = task.energy_level_required  
      
    # Find optimal time slot  
    optimal_slots = []  
    for slot in get_available_slots(calendar):  
        score = calculate_slot_score(  
            slot=slot,  
            task_energy=task.energy_level_required,  
            user_energy_at_time=energy_patterns[slot.time_of_day],  
            task_duration=task.expected_duration_minutes,  
            burnout_risk=calculate_burnout_risk(recent_tasks)  
        )  
        optimal_slots.append((slot, score))  
      
    # Return best slot  
    best_slot = max(optimal_slots, key=lambda x: x[1])[0]  
    return best_slot
```

#### **Reshuffling Principles**

* **Outcome-focused:** Protect goal completion, not task completion  
* **User-validated:** Never auto-delete work without confirmation  
* **Transparent:** Show what changed and why  
* **Preserve morale:** Emphasize "still on track", not "you failed"

## **2. MEMORY SYSTEM (Mem0 + SimpleMem)**

**Decision:** Use **Mem0 for MVP/Early Stage** (production-ready, fast integration), with **SimpleMem concepts** layered on top for optimization.

### **2.1 Memory Strategy**

**Phase 1 (MVP — Weeks 1-8):**

* Use Mem0 directly for memory storage & retrieval  
* Mem0's built-in graph structure handles basic semantic search  
* Focus on product validation, not memory optimization

**Phase 2 (Optimization — Months 2-3):**

* Add SimpleMem Stage 1 (Semantic Compression) layer on top of Mem0  
* Filter low-entropy interactions before storing in Mem0  
* Normalize timestamps and references

**Phase 3 (Scale — Months 4+):**

* Add SimpleMem Stage 2 (Online Synthesis)  
* Add SimpleMem Stage 3 (Intent-Aware Retrieval)  
* Migrate to custom vector DB (LanceDB/Pinecone) if Mem0 becomes bottleneck

### **2.2 Mem0 Integration (MVP)**

```typescript
import { Memory } from 'mem0';

class VICIMemoryService {  
  private mem0: Memory;  
    
  constructor() {  
    this.mem0 = new Memory({  
      apiKey: process.env.MEM0_API_KEY  
    });  
  }  
    
  async addInteraction(userId: string, text: string, timestamp: Date) {  
    // Store interaction in Mem0  
    await this.mem0.add(text, { userId, timestamp });  
  }  
    
  async retrieveContext(userId: string, query: string, limit: number = 10) {  
    // Retrieve relevant memories from Mem0  
    const memories = await this.mem0.search(query, {   
      userId,   
      limit   
    });  
    return memories;  
  }  
}
```

### **2.3 SimpleMem Enhancements (Phase 2+)**

**Definition:** Persistent, semantic memory that accumulates user context and enables personalized intelligence.

#### **Stage 1: Semantic Structured Compression**

**Purpose:** Filter noise and normalize raw interactions into compact memory units.  
**Process:**

1. User interaction arrives (chat message, goal update, milestone completion)  
2. **Semantic Density Gating:** LLM evaluates if interaction has high information content  
   * ✅ Keep: "User prefers visual explanations for math concepts"  
   * ❌ Discard: "Sounds good", "Thanks", "OK"  
3. **Reference Normalization:** Resolve pronouns and implicit references  
   * "He recommended this paper" → "Prof. Smith recommended [paper name]"  
4. **Temporal Normalization:** Convert relative to absolute timestamps  
   * "Yesterday I finished the lit review" → "2026-02-20: User finished literature review"  
5. **Atomic Factization:** Break complex statements into independent facts

**Example:**  
Raw Input (User):  
"Yesterday I met with my advisor. He suggested I focus on inference-time memory   
instead of training memory. I think that makes sense given my computational constraints."

```json
Compressed Output (Memory Entries):  
1. {  
     content: "User met with advisor on 2026-02-20",  
     entities: ["advisor"],  
     topic: "Research",  
     salience: "medium"  
   }  
2. {  
     content: "Advisor suggested focusing on inference-time memory over training memory",  
     entities: ["advisor", "inference-time memory"],  
     topic: "Research Direction",  
     salience: "high"  
   }  
3. {  
     content: "User has computational constraints affecting research scope",  
     entities: [],  
     topic: "Research Constraints",  
     salience: "high"  
   }
```

#### **Stage 2: Online Semantic Synthesis**

**Purpose:** Consolidate related memories on-the-fly to prevent fragmentation.  
**Process:**

1. New memory entry created  
2. System checks for related existing memories (semantic similarity)  
3. If related memories found, **synthesize** into higher-level abstraction  
4. Store synthesized version, archive originals

**Example:**  
Original Memories:  
1. "User prefers code examples"  
2. "User learns best through hands-on experimentation"  
3. "User struggled with purely theoretical explanations"

Synthesized Memory:  
"User is a hands-on learner who prefers code examples and experimentation   
over theoretical explanations"

**Benefits:** Reduces memory fragmentation (100 facts → 20 abstractions), improves retrieval precision, lowers token costs (fewer entries to retrieve).

#### **Stage 3: Intent-Aware Retrieval**

**Purpose:** Dynamically determine how much context to retrieve based on query complexity.  
**Process:**

1. User asks a question or needs context  
2. **Intent Classification:** LLM analyzes query complexity  
   * Simple: "What's my deadline?" → Complexity: LOW (retrieve 3 memories)  
   * Complex: "How should I adjust my research direction given my constraints?" → Complexity: HIGH (retrieve 15 memories)  
3. **Multi-View Retrieval:** Query three indexes in parallel  
   * **Semantic:** Dense vector similarity (embedding-based)  
   * **Lexical:** Keyword matching (BM25)  
   * **Symbolic:** Metadata filtering (date range, entities, topic)  
4. **Deduplication:** Merge results by ID  
5. **Context Assembly:** Return unified set of memories

**Retrieval Depth Table:**  
| Query Complexity | Retrieval Depth | Example |  
|------------------|-----------------|---------|  
| Low | 3-5 entries | "What's my goal deadline?" |  
| Medium | 5-10 entries | "What should I work on today?" |  
| High | 10-20 entries | "How should I adapt my plan given I missed Week 4?" |

## **3. PERSONALIZATION SYSTEM**

**Definition:** Context-aware intelligence that adapts all responses to user's profile, goals, and history.

### **3.1 User Profile Schema**

```typescript
interface UserProfile {  
  user_id: string;  
    
  // Core Identity  
  domain: string;                    // "computer_science", "medicine", "startup", etc.  
  subdomain?: string;                // "reinforcement_learning", "cardiology", "fintech"  
  skill_level: "beginner" | "intermediate" | "expert";  
    
  // Learning Preferences  
  learning_style: {  
    prefers_code: boolean;           // Likes code examples  
    prefers_visuals: boolean;        // Likes diagrams/charts  
    prefers_reading: boolean;        // Likes articles/papers  
    pace: "slow" | "moderate" | "fast"; // Learning speed preference  
  };  
    
  // Background  
  background: string[];              // ["CS degree", "Worked at Google", "Self-taught ML"]  
    
  // Behavioral Patterns (inferred from memory)  
  struggles_with: string[];          // ["advanced math", "debugging distributed systems"]  
  excels_at: string[];              // ["system design", "quick prototyping"]  
    
  updated_at: Date;  
}
```

### **3.2 Profile Building (Incremental)**

**User profiles are NOT manually filled.** They are **inferred from interactions** and stored in memory.  
**Example Interaction Sequence:**  
Day 1:  
User: "I want to publish a paper on distributed RL"  
→ Memory stores: domain = "computer_science", subdomain = "RL"

Day 3:  
User: "I'm struggling with the math behind policy gradients"  
→ Memory stores: struggles_with = ["advanced math"]

Day 7:  
User: "That code example really helped me understand it!"  
→ Memory stores: prefers_code = true

Week 2:  
VICI has built profile:  
- Domain: CS (RL)  
- Skill level: Intermediate (inferred from "struggling with policy gradients")  
- Learning style: Code-first  
- Struggles: Advanced math

### **3.3 Personalized Response Generation**

**Every response** from VICI is personalized. Here's how:

#### **System Prompt Construction**

```typescript
function buildSystemPrompt(userId: string, query: string): string {  
  // 1. Retrieve user profile from memory  
  const profile = getUserProfile(userId);  
    
  // 2. Retrieve current goal context  
  const activeGoal = getActiveGoal(userId);  
    
  // 3. Retrieve recent relevant memories  
  const memories = retrieveMemories(userId, query, limit: 10);  
    
  // 4. Construct rich system prompt  
  return `You are VICI, an AI execution partner.

USER CONTEXT:  
- Domain: ${profile.domain} (${profile.subdomain})  
- Skill Level: ${profile.skill_level}  
- Learning Style: ${profile.learning_style.prefers_code ? "Code examples" : "Theoretical"}  
- Current Goal: ${activeGoal.title}  
- Current Phase: ${activeGoal.current_phase}

RELEVANT MEMORY:  
${memories.map(m => `- ${m.content}`).join('\\n')}

CRITICAL INSTRUCTIONS:  
1. Adapt all explanations to their domain (${profile.domain})  
2. Match complexity to their skill level (${profile.skill_level})  
3. Use their preferred learning format (code/visuals/reading)  
4. Connect advice to their active goal when relevant  
5. Reference their past context naturally

User Query: ${query}`;  
}
```

#### **Example Personalized Response**

**Same Query, Different Users:**  
**Query:** "How should I prioritize my work this week?"  
**User A (CS Researcher):**  
Context from Memory:  
- Domain: Computer Science (RL)  
- Current Goal: Submit workshop paper in 4 weeks  
- Current Phase: Experimentation (Week 5)  
- Recent Memory: "User completed baseline reproduction"

VICI Response:  
"You're in Week 5 of your paper timeline. Since you've successfully reproduced   
the baseline, prioritize these experiments this week:

1. Run your efficiency intervention on the primary dataset  
2. Compare memory usage vs baseline (this is your key contribution)  
3. Document unexpected behaviors

Skip the secondary dataset for now — you can add it later if reviewers ask.   
Focus on getting clean results for one strong benchmark."

**User B (JEE Student):**  
Context from Memory:  
- Domain: Exam Preparation (JEE Physics)  
- Current Goal: Score 280+ on JEE by May 2026  
- Current Phase: Mechanics (Rotational Motion)  
- Recent Memory: "User struggles with torque concepts"

VICI Response:  
"This week, focus on solidifying rotational motion before moving forward:

1. Solve 20 problems on torque (start with NCERT, then HC Verma)  
2. Watch the visualization video I shared yesterday  
3. Attempt 1 previous year JEE problem daily

Don't move to angular momentum until torque clicks. Quality > quantity."

**Same query. Completely different responses.** Powered by memory + profile.

## **4. COMMUNITY & COHORTS SYSTEM**

### **4.1 Community Types**

VICI has **three levels** of community interaction:

1. **Communities (Fluid, Algorithm-Driven)**  
   * Users discover each other organically via signals  
   * No explicit joining  
   * See people working on similar goals in feed  
2. **Cohorts (Rigid, Invite-Based)**  
   * Explicit groups with purpose (like Discord servers)  
   * Admin-managed  
   * Invite-only or join-request-based  
   * Examples: "JEE 2026 Physics", "YC W26 Batch", "Research Paper Sprint"  
3. **Circles (Direct Messages / Small Groups)**  
   * 1-on-1 or small group DMs  
   * Users manually add people  
   * Private conversations

### **4.2 Matching Philosophy**

**Free Users:**

* Connect with people **2-4 weeks ahead** on similar goals (optimal knowledge transfer window)

**Premium Users (Pro/Team/Enterprise):**

* Can connect with **anyone, irrespective of stage**  
* Includes mentors, experts, people far ahead  
* Removes stage-based restrictions

### **4.3 Cohort Schema**

```sql
CREATE TABLE cohorts (  
  cohort_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),  
  name TEXT NOT NULL,  
  purpose TEXT, -- "JEE 2026", "30-Day Workout", "YC Batch"  
  is_private BOOLEAN DEFAULT TRUE,  
  invite_code TEXT UNIQUE, -- For invite links  
  created_by UUID REFERENCES users(id),  
  created_at TIMESTAMP DEFAULT NOW()  
);

CREATE TABLE cohort_members (  
  cohort_id UUID REFERENCES cohorts(cohort_id),  
  user_id UUID REFERENCES users(id),  
  role TEXT DEFAULT 'member', -- 'member', 'admin', 'moderator'  
  joined_at TIMESTAMP DEFAULT NOW(),  
  PRIMARY KEY (cohort_id, user_id)  
);

CREATE INDEX idx_cohort_members ON cohort_members(user_id);
```

### **4.4 Circle Schema (DMs)**

```sql
CREATE TABLE circles (  
  circle_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),  
  name TEXT, -- Optional: "Study Group", "Co-founders"  
  is_dm BOOLEAN DEFAULT FALSE, -- TRUE for 1-on-1, FALSE for group  
  created_at TIMESTAMP DEFAULT NOW()  
);

CREATE TABLE circle_members (  
  circle_id UUID REFERENCES circles(circle_id),  
  user_id UUID REFERENCES users(id),  
  joined_at TIMESTAMP DEFAULT NOW(),  
  PRIMARY KEY (circle_id, user_id)  
);

CREATE TABLE circle_messages (  
  message_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),  
  circle_id UUID REFERENCES circles(circle_id),  
  user_id UUID REFERENCES users(id),  
  content TEXT NOT NULL,  
  sent_at TIMESTAMP DEFAULT NOW()  
);

CREATE INDEX idx_circle_messages ON circle_messages(circle_id, sent_at DESC);
```

### **4.5 Signal System (Community Detection)**

```sql
CREATE TABLE signals (  
  signal_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),  
  user_id UUID REFERENCES users(id),  
  signal_type TEXT NOT NULL, -- 'task', 'habit', 'goal', 'post', 'discussion', 'cohort'  
  signal_value TEXT NOT NULL, -- Normalized topic e.g. "jee physics"  
  source_id UUID, -- Related entity (nullable)  
  weight NUMERIC(5,2) DEFAULT 1.0, -- Strength/relevance  
  created_at TIMESTAMP DEFAULT NOW()  
);

CREATE INDEX idx_signals_user ON signals(user_id);  
CREATE INDEX idx_signals_value ON signals(signal_value, weight DESC);
```

-- Tags for entity tagging  
CREATE TABLE tags (  
  tag_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),  
  tag_text TEXT UNIQUE NOT NULL,  
  created_at TIMESTAMP DEFAULT NOW()  
);

-- Entity-Tag mapping (polymorphic)  
CREATE TABLE entity_tags (  
  entity_type TEXT NOT NULL, -- 'task', 'post', 'discussion', 'cohort', 'goal'  
  entity_id UUID NOT NULL,  
  tag_id UUID REFERENCES tags(tag_id),  
  created_at TIMESTAMP DEFAULT NOW(),  
  PRIMARY KEY (entity_type, entity_id, tag_id)  
);

CREATE INDEX idx_entity_tags ON entity_tags(entity_type, entity_id);

## **5. AGENTIC EXECUTION ENGINE**

**Definition:** VICI's autonomous task execution layer that handles peripheral work without user intervention.

### **5.1  Universal Agentic Capabilities**

VICI can autonomously execute:

1. **Email Management**  
   * Send appointment requests  
   * Follow up on pending replies  
   * Draft networking emails  
   * Schedule meeting invites  
2. **Document Creation**  
   * Generate reports (weekly summaries, progress reports)  
   * Draft document outlines  
   * Format papers/presentations  
   * Create data visualizations  
3. **Research Automation**  
   * Scan academic papers  
   * Summarize findings  
   * Extract key insights  
   * Maintain literature database  
4. **Experiment Execution**  
   * Run scripts/code  
   * Collect experimental data  
   * Log results  
   * Generate analysis reports  
5. **Meeting Coordination**  
   * Find mutual availability  
   * Send calendar invites  
   * Set up video calls  
   * Send reminders  
6.  **Autonomous Coordination**  
   * Finds mutual availability for lab meetings or dinner reservations  
   * Handles booking for flights, hotels, or medical appointments  
7. **API Integrations**  
   * Pull data from external services  
   * Sync with Google Calendar, Gmail, Slack  
   * Automate workflow triggers

and more.

### **5.2 Agentic Task Schema**

```sql
CREATE TABLE agentic_tasks (  
  agentic_task_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),  
  user_id UUID REFERENCES users(id),  
  goal_id UUID REFERENCES user_goals(id),  
  task_type TEXT NOT NULL, -- 'email', 'document', 'research', 'experiment', 'meeting', 'api'  
  task_description TEXT NOT NULL,  
  status TEXT DEFAULT 'pending', -- 'pending', 'in_progress', 'completed', 'failed'  
  requires_approval BOOLEAN DEFAULT FALSE, -- TRUE if user must approve before execution  
  approved_at TIMESTAMP,  
  input_data JSONB, -- Parameters for execution  
  output_data JSONB, -- Results after execution  
  error_message TEXT,  
  started_at TIMESTAMP,  
  completed_at TIMESTAMP,  
  created_at TIMESTAMP DEFAULT NOW()  
);

CREATE INDEX idx_agentic_tasks_user ON agentic_tasks(user_id, status);  
CREATE INDEX idx_agentic_tasks_goal ON agentic_tasks(goal_id);
```

### **5.3 Agentic Execution Flow**

```typescript
interface AgenticTask {  
  id: string;  
  user_id: string;  
  task_type: 'email' | 'document' | 'research' | 'experiment' | 'meeting' | 'api';  
  task_description: string;  
  requires_approval: boolean;  
  input_data: Record<string, any>;  
}

class AgenticExecutionEngine {  
  async executeTask(task: AgenticTask) {  
    // 1. Check if approval required  
    if (task.requires_approval && !task.approved_at) {  
      await this.requestUserApproval(task);  
      return; // Wait for user approval  
    }  
      
    // 2. Execute based on task type  
    switch (task.task_type) {  
      case 'email':  
        return await this.sendEmail(task);  
      case 'document':  
        return await this.createDocument(task);  
      case 'research':  
        return await this.conductResearch(task);  
      case 'experiment':  
        return await this.runExperiment(task);  
      case 'meeting':  
        return await this.scheduleMeeting(task);  
      case 'transactional_booking':  
         // VICI uses stored preferences + payment authorization  
         return await this.executeBooking(task);  
      case 'api':  
        return await this.executeAPICall(task);  
    }  
  }  
    
  private async sendEmail(task: AgenticTask) {  
    const { to, subject, body } = task.input_data;  
      
    // Use Resend or Gmail API  
    await emailService.send({  
      to,  
      subject,  
      body,  
      from: `${task.user_id}@vici.app` // User's VICI email  
    });  
      
    // Log completion  
    await this.updateTaskStatus(task.id, 'completed', {  
      sent_at: new Date(),  
      message_id: response.id  
    });  
  }  
    
  private async createDocument(task: AgenticTask) {  
    const { document_type, content, format } = task.input_data;  
      
    // Generate document using LLM  
    const document = await llm.generateDocument({  
      type: document_type,  
      content,  
      format  
    });  
      
    // Save to user's storage  
    const fileUrl = await storage.save(document, task.user_id);  
      
    // Notify user  
    await notifications.send(task.user_id, {  
      type: 'document_created',  
      message: `Your ${document_type} is ready`,  
      action_url: fileUrl  
    });  
  }  
}
```

### **5.4 User Permission System**

```sql
CREATE TABLE agentic_permissions (  
  user_id UUID REFERENCES users(id),  
  permission_type TEXT NOT NULL, -- 'email', 'document', 'research', 'experiment', 'meeting', 'api'  
  enabled BOOLEAN DEFAULT FALSE,  
  requires_approval BOOLEAN DEFAULT TRUE, -- If TRUE, user must approve each execution  
  spending_limit_usd NUMERIC(10,2) DEFAULT 0, -- Max $ spend for API calls  
  updated_at TIMESTAMP DEFAULT NOW(),  
  PRIMARY KEY (user_id, permission_type)  
);
```

**User Onboarding Flow:**  
🤖 VICI can help you with peripheral work. Enable agentic features?

📧 Email: Send appointment requests, follow-ups  
   [Enable] [Approve each time]

📊 Documents: Create reports, summaries  
   [Enable] [Approve each time]

🔬 Research: Scan papers, extract insights  
   [Enable] [Approve each time]

[Configure Later]

## **6. ANALYTICS & INSIGHTS**

**Definition:** Explanatory layer that shows user their growth trajectory.

### **6.1 Analytics Philosophy**

Analytics in VICI are **NOT**:

* ❌ Productivity surveillance  
* ❌ Time tracking with judgment  
* ❌ Gamification with punishment for "low scores"

Analytics **ARE**:

* ✅ Growth trajectory visualization  
* ✅ Pattern recognition (what's working)  
* ✅ Insight generation (why you're succeeding/struggling)

### **6.2 Daily Analytics Schema**

```sql
CREATE TABLE daily_analytics (  
  user_id UUID REFERENCES users(id),  
  date DATE NOT NULL,  
```
    
  -- Progress Metrics  
  milestones_completed INTEGER DEFAULT 0,  
  phases_completed INTEGER DEFAULT 0,  
  goals_completed INTEGER DEFAULT 0,  
  tasks_completed INTEGER DEFAULT 0,  
    
  -- Effort Metrics  
  focus_minutes INTEGER DEFAULT 0,  
  interactions INTEGER DEFAULT 0,  
    
  -- Agentic Activity  
  agentic_tasks_executed INTEGER DEFAULT 0,  
  emails_sent INTEGER DEFAULT 0,  
  documents_created INTEGER DEFAULT 0,  
    
  -- XP System  
  xp_earned INTEGER DEFAULT 0,  
    
  -- Growth Indicators  
  growth_score NUMERIC(5,2), -- 0-100  
  momentum_state TEXT, -- 'accelerating', 'steady', 'decelerating', 'stalled'  
  streak_state TEXT, -- 'active', 'stagnated'  
  identity_delta NUMERIC(5,2), -- Cumulative transformation signal  
    
  created_at TIMESTAMP DEFAULT NOW(),  
  PRIMARY KEY (user_id, date)  
);

CREATE INDEX idx_daily_analytics_user_date ON daily_analytics(user_id, date DESC);

### **6.3 Growth Score Calculation**

**Growth Score** measures improvement trajectory, not absolute productivity.  
```python
def calculate_growth_score(user_id: str, date: Date) -> float:  
    """  
    Growth score = weighted combination of:  
    1. Completion consistency (40%)  
    2. Momentum slope (30%)  
    3. Quality of execution (20%)  
    4. Goal alignment (10%)  
    """  
      
    # Get last 30 days of activity  
    history = get_daily_analytics(user_id, days=30)  
      
    # 1. Completion consistency (40%)  
    # Did user complete milestones regularly?  
    days_with_progress = sum(1 for day in history if day.milestones_completed > 0)  
    consistency_score = (days_with_progress / 30) * 40  
      
    # 2. Momentum slope (30%)  
    # Is user accelerating or decelerating?  
    recent_7_days = history[-7:]  
    prior_7_days = history[-14:-7]  
    recent_avg = mean([d.milestones_completed for d in recent_7_days])  
    prior_avg = mean([d.milestones_completed for d in prior_7_days])  
    momentum_score = min((recent_avg / prior_avg - 1) * 100, 30) if prior_avg > 0 else 0  
      
    # 3. Quality of execution (20%)  
    # Are milestones meaningful or just busywork?  
    # (Inferred from LLM evaluation of milestone complexity)  
    quality_score = calculate_milestone_quality(user_id, recent_7_days) * 20  
      
    # 4. Goal alignment (10%)  
    # Is user on track for goal deadline?  
    goal = get_active_goal(user_id)  
    progress_pct = calculate_goal_progress(goal.id)  
    time_elapsed_pct = calculate_time_elapsed(goal.created_at, goal.target_date)  
    alignment_score = min(progress_pct / time_elapsed_pct, 1.0) * 10  
      
    total_score = consistency_score + momentum_score + quality_score + alignment_score  
    return round(total_score, 1)
```

### **6.4 Insight Generation**

**VICI explains analytics, not just displays numbers.**  
Example insights:  
```
📊 Weekly Insight

Your momentum is accelerating 🚀

This week you completed 40% more milestones than last week. 

What's working:  
- You've been consistent (5 days of progress)  
- Your "Literature Review" phase is ahead of schedule  
- You're asking more specific questions (depth increasing)

Suggestion:  
Keep this pace and you'll finish Phase 2 by Wednesday —   
3 days ahead of your original plan.
```

## **7. LLM INTEGRATION ARCHITECTURE**

### **7.1 LLM Roles in VICI**

VICI uses LLMs for **5 core functions**:

1. **Goal Intelligence** (Goal → Phases → Milestones)  
2. **Memory Compression** (Raw interaction → Semantic facts)  
3. **Personalized Responses** (Context-aware answers)  
4. **Reshuffling Logic** (Plan adaptation when disruption occurs)  
5. **Insight Generation** (Explain analytics in natural language)

### **7.2 LLM Service Architecture**

```typescript
interface LLMService {  
  // Core generation  
  generate(prompt: string, systemPrompt?: string): Promise<string>;  
  generateStream(prompt: string): AsyncIterable<string>;  
    
  // Structured output  
  generateJSON<T>(prompt: string, schema: JSONSchema): Promise<T>;  
    
  // Embeddings  
  createEmbedding(text: string): Promise<number[]>;  
    
  // Confidence scoring  
  generateWithConfidence(prompt: string): Promise<{  
    response: string;  
    confidence: number; // 0-100  
  }>;  
}
```

### **7.3 LLM Provider Strategy**

**Primary:** Anthropic Claude Sonnet 4.5

* Best for reasoning-heavy tasks (goal breakdown, reshuffling)  
* Strong instruction-following  
* Good at structured output

**Fallback:** OpenAI GPT-4o-mini

* Cost-effective for high-volume tasks  
* Good for embeddings  
* Faster for simple queries

**Cost Optimization:**

* Use Claude for complex reasoning (goal intelligence, reshuffling)  
* Use GPT-4o-mini for simple tasks (embeddings, basic responses)  
* Cache system prompts to reduce token costs

## **8. COMPLETE DATA SCHEMAS**

### **8.1 Core Tables**

#### **Users**

```sql
CREATE TABLE users (  
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),  
  email TEXT UNIQUE NOT NULL,  
  name TEXT NOT NULL,  
  timezone TEXT DEFAULT 'UTC',  
  status TEXT DEFAULT 'active', -- 'active', 'paused'  
  subscription_tier TEXT DEFAULT 'free', -- 'free', 'pro', 'team', 'enterprise'  
  created_at TIMESTAMP DEFAULT NOW(),  
  updated_at TIMESTAMP DEFAULT NOW()  
);
```

#### **User Profiles (Identity)**

```sql
CREATE TABLE user_profiles (  
  user_id UUID PRIMARY KEY REFERENCES users(id),  
```
    
  -- Core Identity  
  domain TEXT NOT NULL, -- 'computer_science', 'medicine', 'exam_prep', etc.  
  subdomain TEXT,  
  skill_level TEXT NOT NULL, -- 'beginner', 'intermediate', 'expert'  
    
  -- Learning Preferences  
  learning_style JSONB, -- {"prefers_code": true, "prefers_visuals": false, "pace": "fast"}  
  background TEXT[], -- ['CS degree', 'Worked at Google']  
    
  -- Energy Patterns (for scheduling)  
  energy_patterns JSONB, -- {"morning": "high", "afternoon": "medium", "evening": "low"}  
  optimal_work_hours JSONB, -- {"start": "09:00", "end": "17:00"}  
    
  created_at TIMESTAMP DEFAULT NOW(),  
  updated_at TIMESTAMP DEFAULT NOW()  
);

#### **User Profiles (Public)**

```sql
CREATE TABLE public_profiles (  
  user_id UUID PRIMARY KEY REFERENCES users(id),  
  profile_document JSONB, -- Education, work, projects  
  public_goals TEXT[], -- Shareable goal titles  
  interests TEXT[], -- Matching tags  
  visibility_rules JSONB, -- Privacy controls  
  last_updated TIMESTAMP DEFAULT NOW()  
);
```

#### **Goals**

```sql
CREATE TABLE user_goals (  
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),  
  user_id UUID REFERENCES users(id),  
  title TEXT NOT NULL,  
  description TEXT,  
  domain TEXT NOT NULL,  
  target_date DATE NOT NULL,  
  status TEXT DEFAULT 'active', -- 'active', 'completed', 'paused', 'abandoned'  
  created_at TIMESTAMP DEFAULT NOW(),  
  updated_at TIMESTAMP DEFAULT NOW()  
);

CREATE INDEX idx_user_goals_active ON user_goals(user_id, status)   
WHERE status = 'active';
```

#### **Goal Phases**

```sql
CREATE TABLE goal_phases (  
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),  
  goal_id UUID REFERENCES user_goals(id),  
  phase_number INTEGER NOT NULL,  
  title TEXT NOT NULL,  
  description TEXT,  
  estimated_duration_days INTEGER NOT NULL,  
  start_date DATE,  
  end_date DATE,  
  status TEXT DEFAULT 'pending', -- 'pending', 'active', 'completed', 'skipped'  
  created_at TIMESTAMP DEFAULT NOW(),  
  updated_at TIMESTAMP DEFAULT NOW()  
);

CREATE INDEX idx_goal_phases ON goal_phases(goal_id, phase_number);
```

#### **Milestones**

```sql
CREATE TABLE milestones (  
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),  
  phase_id UUID REFERENCES goal_phases(id),  
  title TEXT NOT NULL,  
  description TEXT,  
  completed BOOLEAN DEFAULT FALSE,  
  completed_at TIMESTAMP,  
  created_at TIMESTAMP DEFAULT NOW()  
);

CREATE INDEX idx_milestones_phase ON milestones(phase_id, completed);
```

#### **Tasks**

*(Schema provided in Section 1.2)*

#### **Memory Entries (Mem0 Backend)**

-- Note: Mem0 handles storage internally  
-- We only need to track Mem0 request metadata

```sql
CREATE TABLE memory_requests (  
  request_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),  
  user_id UUID REFERENCES users(id),  
  operation TEXT NOT NULL, -- 'add', 'search', 'delete'  
  input_text TEXT,  
  results_count INTEGER,  
  created_at TIMESTAMP DEFAULT NOW()  
);
```

#### **Memory Entries (SimpleMem Stage 2/3 Vector Migration)**

```sql
CREATE TABLE memory_entries (  
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),  
  user_id UUID REFERENCES users(id),  
  content TEXT NOT NULL,  
  timestamp TIMESTAMP NOT NULL,  
  entities TEXT[], -- ['Alice', 'Stanford', 'RL paper']  
  topic TEXT, -- 'Research', 'Career', 'Preferences'  
  salience TEXT DEFAULT 'medium', -- 'low', 'medium', 'high'  
  embedding VECTOR(1024), -- Requires pgvector extension  
  created_at TIMESTAMP DEFAULT NOW()  
);

CREATE INDEX idx_memory_user_time ON memory_entries(user_id, timestamp DESC);  
CREATE INDEX idx_memory_embedding ON memory_entries   
USING ivfflat (embedding vector_cosine_ops); -- Vector similarity search
```

#### **Matches**

```sql
CREATE TABLE matches (  
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),  
  user_id UUID REFERENCES users(id),  
  matched_user_id UUID REFERENCES users(id),  
  match_score NUMERIC(5,2), -- 0-100  
  match_reason TEXT,  
  status TEXT DEFAULT 'pending', -- 'pending', 'accepted', 'declined'  
  created_at TIMESTAMP DEFAULT NOW()  
);

CREATE INDEX idx_matches_user ON matches(user_id, status);
```

#### **Notifications**

```sql
CREATE TABLE notifications (  
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),  
  user_id UUID REFERENCES users(id),  
  type TEXT NOT NULL, -- 'match_found', 'milestone_achieved', 'agentic_task_completed', etc.  
  title TEXT NOT NULL,  
  message TEXT NOT NULL,  
  action_url TEXT,  
  read BOOLEAN DEFAULT FALSE,  
  created_at TIMESTAMP DEFAULT NOW()  
);

CREATE INDEX idx_notifications_user_unread ON notifications(user_id, read);
```

#### **Daily Analytics**

*(Schema provided in Section 6.2)*

#### **Agentic Tasks**

*(Schema provided in Section 5.2)*

#### **Agentic Permissions**

*(Schema provided in Section 5.4)*

#### **Cohorts & Community**

*(Schemas provided in Section 4.3, 4.4, 4.5)*

## **9. API ENDPOINTS (RESTful)**

### **9.1 Authentication**

```
POST /api/v1/auth/register  
POST /api/v1/auth/login  
POST /api/v1/auth/logout  
GET  /api/v1/auth/me
```

### **9.2 Goals**

```
POST   /api/v1/goals                    # Create new goal  
GET    /api/v1/goals                    # List user's goals  
GET    /api/v1/goals/:id                # Get goal details + phases  
PATCH  /api/v1/goals/:id                # Update goal  
DELETE /api/v1/goals/:id                # Archive goal  
POST   /api/v1/goals/:id/reshuffle      # Trigger plan reshuffling  
POST   /api/v1/goals/:id/clarify        # Clarify vague goal
```

### **9.3 Phases & Milestones**

```
GET    /api/v1/goals/:goalId/phases               # List phases  
PATCH  /api/v1/phases/:id                         # Update phase  
GET    /api/v1/phases/:phaseId/milestones         # List milestones  
POST   /api/v1/milestones                         # Create milestone  
PATCH  /api/v1/milestones/:id                     # Update/complete milestone
```

### **9.4 Tasks (Optional)**

```
POST   /api/v1/tasks                    # Create task  
GET    /api/v1/tasks                    # List tasks (filtered by goal/status)  
PATCH  /api/v1/tasks/:id                # Update task  
DELETE /api/v1/tasks/:id                # Delete task  
POST   /api/v1/tasks/:id/handoff        # Handoff task to another user
```

### **9.5 Interaction (Chat)**

```
POST   /api/v1/interact                 # Main chat endpoint  
GET    /api/v1/interact/history         # Get conversation history
```

### **9.6 Memory**

```
GET    /api/v1/memory                   # Retrieve user memories (via Mem0)  
POST   /api/v1/memory                   # Manually add memory  
DELETE /api/v1/memory/:id               # Delete memory
```

### **9.7 Matching & Community**

```
GET    /api/v1/matches                  # Get recommended matches  
POST   /api/v1/matches/:id/accept       # Accept a match  
POST   /api/v1/matches/:id/decline      # Decline a match

POST   /api/v1/cohorts                  # Create cohort  
GET    /api/v1/cohorts/:id              # Get cohort details  
POST   /api/v1/cohorts/:id/invite       # Invite user to cohort  
POST   /api/v1/cohorts/:id/join         # Join cohort

POST   /api/v1/circles                  # Create circle/DM  
POST   /api/v1/circles/:id/messages     # Send message  
GET    /api/v1/circles/:id/messages     # Get messages
```

### **9.8 Agentic Tasks**

```
POST   /api/v1/agentic/execute          # Execute agentic task  
GET    /api/v1/agentic/tasks            # List agentic tasks  
POST   /api/v1/agentic/tasks/:id/approve # Approve pending task  
POST   /api/v1/agentic/permissions      # Configure agentic permissions
```

### **9.9 Analytics**

```
GET    /api/v1/analytics/daily          # Daily analytics  
GET    /api/v1/analytics/growth         # Growth trajectory  
GET    /api/v1/analytics/insights       # LLM-generated insights
```

## **10. FEATURE MAP (HIERARCHICAL)**

VICI  
├─ 🎯 Goal Management  
│   ├─ Create Goal (with clarification for vague inputs)  
│   ├─ AI Goal Breakdown (phases + milestones)  
│   ├─ View Goal Progress  
│   ├─ Edit Goal  
│   ├─ Complete/Archive Goal  
│   └─ Automatic Reshuffling (context-aware: energy, calendar, burnout prevention)  
│  
├─ ✅ Task Management (Optional)  
│   ├─ Create Task  
│   ├─ Hierarchical Subtasks (infinite depth)  
│   ├─ Task Handoffs (delegate to others)  
│   ├─ Habit Tracking (recurring tasks)  
│   ├─ Energy-Aware Scheduling  
│   └─ Optimal Time-of-Day Scheduling  
│  
├─ 📋 Execution Tracking  
│   ├─ View Phases (sequential execution stages)  
│   ├─ View Milestones (per phase)  
│   ├─ Complete Milestone  
│   ├─ Mark Phase Complete  
│   └─ Daily Task View  
│  
├─ 🧠 Memory System (Mem0 + SimpleMem)  
│   ├─ Automatic Memory Storage  
│   ├─ Semantic Search  
│   ├─ Memory Archive View  
│   └─ [Future] SimpleMem Enhancements (compression, synthesis, retrieval)  
│  
├─ 💬 AI Interaction  
│   ├─ Chat with VICI (context-aware Q\&A)  
│   ├─ Goal Breakdown Request  
│   ├─ Reshuffling Request  
│   ├─ Resource Recommendations  
│   ├─ Nudges (gentle encouragement)  
│   └─ Insight Generation  
│  
├─ 🤖 Agentic Execution  
│   ├─ Send Emails (appointments, follow-ups)  
│   ├─ Create Documents (reports, summaries)  
│   ├─ Conduct Research (scan papers, extract insights)  
│   ├─ Run Experiments (execute scripts, log results)  
│   ├─ Schedule Meetings (coordinate availability)  
│   ├─ API Integrations (sync external services)  
│   └─ Configure Permissions (enable/disable features)  
│  
├─ 🤝 Community & Social  
│   ├─ Community Discovery (algorithm-driven, fluid)  
│   ├─ Cohorts (rigid, invite-based groups)  
│   ├─ Circles (DMs / small private groups)  
│   ├─ Match Recommendations (stage-based for free, unrestricted for premium)  
│   ├─ Accept/Decline Matches  
│   └─ Messaging  
│  
├─ 🔔 Notifications  
│   ├─ Match Found  
│   ├─ Milestone Achieved  
│   ├─ Phase Completed  
│   ├─ Plan Reshuffled  
│   ├─ Deadline Approaching  
│   ├─ Agentic Task Completed  
│   ├─ Nudge  
│   └─ Resource Surfaced  
│  
├─ 📊 Analytics & Insights  
│   ├─ Daily Analytics Dashboard  
│   ├─ Growth Score Tracking  
│   ├─ Momentum State  
│   ├─ XP & Streak System  
│   ├─ Weekly Insights (LLM-generated)  
│   ├─ Phase Progress Visualization  
│   └─ Goal Completion Trends  
│  
├─ 👤 Profile Management  
│   ├─ View/Edit Basic Info  
│   ├─ Domain & Subdomain Selection  
│   ├─ Learning Preferences  
│   ├─ Energy Patterns Configuration  
│   ├─ Notification Preferences  
│   └─ Privacy Settings  
│  
└─ ⚙️ Settings  
    ├─ Timezone Configuration  
    ├─ Notification Preferences  
    ├─ Agentic Permissions  
    ├─ Data Export  
    ├─ Account Deletion  
    └─ Privacy Controls

## **11. DIFFERENTIATION FROM COMPETITORS**

### **vs. ChatGPT**

| Feature | ChatGPT | VICI |
| :---- | :---- | :---- |
| Persistent goal context | ❌ | ✅ |
| Auto-adapts plans | ❌ | ✅ |
| Community matching | ❌ | ✅ |
| Agentic execution | ❌ | ✅ |
| Energy-aware scheduling | ❌ | ✅ |
| Memory accumulation | ❌ | ✅ |

### **vs. Notion**

| Feature | Notion | VICI |
| :---- | :---- | :---- |
| AI goal breakdown | ❌ | ✅ |
| Automatic reshuffling | ❌ | ✅ |
| Personalized intelligence | ❌ | ✅ |
| Agentic task execution | ❌ | ✅ |
| Community matching | ❌ | ✅ |

### **vs. Motion / Reclaim**

| Feature | Motion/Reclaim | VICI |
| :---- | :---- | :---- |
| Owns the goal | ❌ (calendar focus) | ✅ |
| Agentic execution | ❌ | ✅ |
| Community intelligence | ❌ | ✅ |
| Multi-month planning | ❌ | ✅ |
| Adapts to disruption | Partial | ✅ |

## **12. MONETIZATION MODEL**

### **Free Tier**

* 1 active goal  
* Basic AI breakdown (3-5 phases)  
* 2 community matches/month (stage-based only)  
* 30-day memory retention  
* No agentic features

### **Pro Tier ($25/month)**

* Unlimited active goals  
* Advanced AI breakdown (5-7 phases + resources)  
* Unlimited community matches (stage-based)  
* Lifetime memory retention  
* **Agentic execution enabled** (emails, documents, research, experiments)  
* Energy-aware scheduling  
* Priority support  
* Advanced analytics

### **Team Tier ($35/user/month)**

* Everything in Pro  
* Shared goals & milestones  
* Team dashboards  
* Cohort matching within team  
* **Team-wide agentic automation**  
* Admin controls  
* Collaborative task delegation

### **Enterprise (Custom pricing)**

* Everything in Team  
* SSO integration  
* Custom integrations  
* Dedicated support  
* SLA guarantees  
* Unlimited API access

## **13. METRICS FOR SUCCESS**

### **Product Metrics**

* **Goal Completion Rate:** % of goals completed vs. abandoned  
* **Retention:** 30-day, 60-day, 90-day cohort retention  
* **Engagement:** Daily active users / Monthly active users (DAU/MAU)  
* **Reshuffling Success:** % of reshuffled plans that lead to goal completion  
* **Match Acceptance:** % of recommended matches accepted  
* **Agentic Adoption:** % of users who enable agentic features  
* **Agentic Task Success Rate:** % of agentic tasks completed successfully

### **Quality Metrics**

* **AI Breakdown Quality:** User acceptance rate of initial AI-generated plans  
* **Memory Relevance:** Precision of memory retrieval (user feedback)  
* **Response Personalization:** User satisfaction with personalized responses

### **Growth Metrics**

* **Viral Coefficient:** New users from community matches  
* **Referral Rate:** % of users who refer others  
* **Upgrade Rate:** Free → Pro conversion rate

## **14. IMPLEMENTATION ROADMAP (REVISED FOR 20-DAY MVP)**

**Goal:** Ship **working v0** in **20 days** using Claude Code Pro. Polish individual services over next 2 months.

### Sprint 1 (Days 1-5): Foundation
**Target:** Auth + Database + Basic Goal CRUD + Docker
**Day 1-2: Setup**
* [ ] Initialize NestJS project
* [ ] Write production-grade multi-stage `Dockerfile` (stateless architecture)
* [ ] Setup Supabase (Auth + Postgres)
* [ ] Configure TypeScript + ESLint + Prettier
* [ ] Setup Upstash Redis for caching & rate limiting

**Day 3-5: Core Models**

* [ ] Users + User Profiles tables  
* [ ] Goals + Phases + Milestones tables  
* [ ] Auth endpoints (register, login, JWT middleware)  
* [ ] Goal CRUD endpoints (create, read, update, delete)  
* [ ] Basic goal breakdown (call Claude API, store phases)

**Deliverable:** Users can sign up, create goals, get AI-generated phases

### **Sprint 2 (Days 6-10): Intelligence Layer**

**Target:** Memory + Personalization + Reshuffling  
**Day 6-7: Memory (Mem0)**

* [ ] Integrate Mem0 SDK  
* [ ] Store user interactions  
* [ ] Basic retrieval (10 most relevant memories)  
* [ ] Memory API endpoints

**Day 8-9: Personalization**

* [ ] Build system prompt with user context  
* [ ] Personalized response generation  
* [ ] Domain-specific adaptation logic

**Day 10: Reshuffling**

* [ ] Detect stagnation (7 days no progress)  
* [ ] Trigger LLM reshuffling  
* [ ] Present updated plan to user  
* [ ] User approval flow

**Deliverable:** VICI responds with context, adapts plans automatically

### **Sprint 3 (Days 11-15): Community + Agentic**

**Target:** Matching + Basic Agentic Execution  
**Day 11-12: Community Matching**

* [ ] Matches table  
* [ ] Basic matching algorithm (goal similarity + stage difference)  
* [ ] Match recommendation endpoint  
* [ ] Accept/decline match flow

**Day 13: Cohorts + Circles**

* [ ] Cohorts + Circle tables  
* [ ] Create cohort endpoint  
* [ ] Invite to cohort  
* [ ] Send message in circle

**Day 14-15: Agentic Execution (MVP)**

* [ ] Agentic tasks table  
* [ ] Email sending (Resend integration)  
* [ ] Document creation (LLM → PDF)  
* [ ] Permission system  
* [ ] Execute agentic task endpoint

**Deliverable:** Users can find matches, join cohorts, enable agentic features

### Sprint 4 (Days 16-20): Polish + Deploy + IaC
**Target:** Analytics + Notifications + Production Deploy on PaaS
**Day 16-17: Analytics**
* [ ] Daily analytics table
* [ ] Track milestones/phases completed
* [ ] Growth score calculation
* [ ] Analytics dashboard endpoint

**Day 18: Notifications & Health Checks**
* [ ] Implement `/health` endpoint (required for future AWS ALB)
* [ ] Notifications table
* [ ] In-app notification system
* [ ] Email notifications (Resend)

**Day 19: Tasks (Optional) + AWS IaC Prep**
* [ ] Tasks table CRUD
* [ ] Generate Terraform directory (`/terraform`) for future AWS VPC, ECS Fargate, and ALB.

**Day 20: Production Deploy (Phase 1)**
* [ ] Deploy `Dockerfile` to Railway (PaaS) for cost-effective MVP launch
* [ ] Setup Supabase production DB with connection pooling
* [ ] Setup Upstash Redis
* [ ] Configure domain with 5-minute DNS TTL for future zero-downtime AWS migration

**Deliverable:** v0 live in production, ready for beta testing

### **Post-MVP (Months 2-3): Polish & Scale**

**Ongoing after Day 20:**  
**Month 2:**

* Optimize LLM prompts  
* Add SimpleMem compression layer  
* Improve matching algorithm  
* Add more agentic capabilities (research, experiments, meetings)  
* Mobile app (Flutter)

**Month 3:**

* SimpleMem synthesis + retrieval  
* Advanced analytics (momentum trends, burnout detection)  
* Cohort intelligence  
* API rate limiting optimization  
* Scale testing (1,000+ users)

## **15. TECHNICAL STACK (LOCKED)**

### **Backend**

* **Framework:** NestJS (TypeScript)  
  * Chosen over Express for: dependency injection, modular structure, built-in validation  
* **Database:** Supabase (Postgres + Auth + Storage)  
* **Vector DB:** Mem0 (for MVP), migrate to Pinecone/LanceDB if needed  
* **Cache:** Upstash Redis (serverless, pay-per-use)  
* **Background Jobs:** BullMQ (with Upstash Redis)  
* **Email:** Resend  
* **File Storage:** Supabase Storage (for documents)

### **LLM Integration**

* **Primary:** Anthropic Claude Sonnet 4.5  
* **Fallback:** OpenAI GPT-4o-mini  
* **Embeddings:** OpenAI text-embedding-3-small  
* **Memory:** Mem0 (managed service)

### **Frontend**

* **Mobile:** Flutter (cross-platform: iOS + Android)  
* **Web:** Flutter Web (same codebase)  
* **State:** Provider / Riverpod  
* **UI:** Material 3 / Custom design system

### DevOps & Hosting (Two-Phase Strategy)
To minimize MVP costs while guaranteeing zero-downtime scaling, VICI utilizes a 100% stateless containerized backend with externalized databases.

**Phase 1: Launch (0 - 1,000 Users)**
* **Hosting:** Railway (PaaS deployment via Dockerfile)
* **Database:** Hosted Supabase Postgres
* **Cache/Queues:** Upstash Redis (Serverless)

**Phase 2: Scale (1,000+ Users)**
* **Hosting:** AWS ECS Fargate (Auto-scaling containers behind ALB)
* **Migration Method:** Zero-downtime DNS cutover. AWS containers will attach to the existing Supabase DB and Upstash Cache created in Phase 1.
* **Infrastructure as Code:** Terraform

**Why AWS?**

* Enterprise-grade reliability  
* Auto-scaling for viral growth  
* Managed services reduce ops overhead  
* Better performance than Railway/Vercel for complex apps  
* Cost-effective at scale

## **16. GUARDRAILS & ETHICS**

### **Privacy Commitments**

1. **No behavioral data resale** — User data is never sold  
2. **Opt-in agentic features** — Users explicitly enable each capability  
3. **Data export** — Users can download all their data anytime  
4. **Account deletion** — Full data deletion on request (including agentic task logs)

### **AI Safety**

1. **User approval for high-stakes actions** — Plan changes, significant spending  
2. **Confidence scores** — AI indicates certainty level  
3. **Human oversight** — Critical decisions always go through user  
4. **Bias monitoring** — Regular audits of AI recommendations  
5. **Agentic execution limits** — Spending caps, rate limits

### **Agentic Execution Ethics**

1. **Transparency** — Users always see what VICI did on their behalf  
2. **Audit trail** — All agentic tasks logged  
3. **Revocable permissions** — Users can disable features anytime  
4. **No autonomous spending** — VICI can't spend money without approval  
5. **Email authenticity** — All emails clearly marked as sent by VICI

## **APPENDIX A: EXAMPLE USER FLOWS**

### **Flow 1: New User Onboarding (With Agentic Setup)**

1. User signs up → Email/Google OAuth  
2. Welcome: "What's your goal?"  
3. User enters: "get better at coding"  
4. VICI clarifies:  
   "I think you mean:  
   1. Pass LeetCode medium consistently  
   2. Build 3 portfolio projects  
   3. Master React + TypeScript"  
5. User picks option 1 → Goal clarified  
6. VICI: "What's your domain?" → User: "Computer Science"  
7. VICI generates breakdown → 5 phases shown  
8. User accepts → Phases created  
9. VICI: "Want me to handle peripheral work?"  
   [Setup Agentic Features]  
10. User enables email + document creation  
11. VICI: "You're all set! Phase 1: Practice fundamentals"

### **Flow 2: Agentic Email Sending**

1. User completes Phase 2 (Baseline Reproduction)  
2. VICI: "I found 2 researchers who published similar work.   
   Should I send them a networking email?"  
3. User: "Yes"  
4. VICI drafts email:  
   "Subject: Question about your paper on memory-efficient fine-tuning  
     
   Hi Dr. Smith,  
     
   I'm working on a workshop paper on inference-time memory optimization...  
     
   [Preview]"  
5. User approves  
6. VICI sends email via Resend  
7. Notification: "Email sent to Dr. Smith"  
8. Dr. Smith replies → VICI notifies user

### **Flow 3: Context-Aware Reshuffling**

1. User misses Week 4  
2. VICI detects stagnation  
3. VICI analyzes:  
   - User's calendar: Busy until next Thursday  
   - Energy patterns: Afternoon person (low morning energy)  
   - Recent tasks: 3 high-energy tasks in row  
4. VICI reshuffles:  
   - Drops secondary dataset (non-critical)  
   - Schedules experiments in afternoons only  
   - Adds low-energy task (documentation) next to avoid burnout  
   - Compresses validation phase  
5. VICI: "Plan adapted. New timeline respects your calendar   
   and energy levels. Still on track."  
6. User approves → Milestones rescheduled

## **APPENDIX B: LLM PROMPT LIBRARY**

### **Goal Intelligence Prompt**

```
You are VICI's Goal Intelligence Engine. Your job is to break down   
ambitious goals into executable plans.

User Goal: {goal_title}  
Deadline: {target_date}  
Days available: {days_until_deadline}

User Context:  
- Domain: {domain}  
- Skill Level: {skill_level}  
- Background: {background}

Generate a realistic execution plan:  
1. 4-7 sequential phases  
2. Estimated duration per phase (in days)  
3. 3-5 milestones per phase  
4. Potential blockers or dependencies  
5. Resource recommendations

Output as JSON matching this schema:  
{  
  "phases": [  
    {  
      "phase_number": 1,  
      "title": "...",  
      "description": "...",  
      "estimated_duration_days": 7,  
      "milestones": ["...", "..."],  
      "potential_blockers": ["..."],  
      "resources": ["..."]  
    }  
  ]  
}
```

### **Reshuffling Prompt**
```

You are VICI's plan reshuffling engine.

Goal: {goal_title}  
Original deadline: {target_date}  
Days remaining: {days_remaining}

Original plan:  
{format_phases(all_phases)}

Completed so far:  
{format_phases(completed_phases)}

Reason for reshuffling:  
{reason}

Your task:  
Optimize the remaining phases to preserve goal completion while adapting to the disruption.

Constraints:  
1. Cannot move deadline (external constraint)  
2. Must preserve core contribution  
3. Can compress/merge/drop non-critical work  
4. Show what changed and why

Output format: JSON  
{  
  "updated_phases": [...],  
  "changes_summary": "...",  
  "preserved": "...",  
  "dropped": "..."  
}
```

### **Personalization System Prompt**

```
You are VICI, an AI execution partner.

USER CONTEXT:  
- Domain: {domain} ({subdomain})  
- Skill Level: {skill_level}  
- Learning Style: {learning_style}  
- Current Goal: {active_goal_title}  
- Current Phase: {current_phase}

RELEVANT MEMORY:  
{formatted_memories}

CRITICAL INSTRUCTIONS:  
1. Adapt all explanations to their domain ({domain})  
2. Match complexity to their skill level ({skill_level})  
3. Use their preferred learning format (code/visuals/reading)  
4. Connect advice to their active goal when relevant  
5. Reference their past context naturally

User Query: {query}
```

### **Agentic Email Draft Prompt**
```

You are VICI's email drafting assistant.

Task: Draft a networking email from the user to a researcher.

User Context:  
- Name: {user_name}  
- Domain: {user_domain}  
- Current Goal: {goal_title}  
- Current Phase: {current_phase}

Recipient:  
- Name: {recipient_name}  
- Title: {recipient_title}  
- Relevant Work: {recipient_papers}

Purpose: Introduce yourself, ask about their research, suggest collaboration

Tone: Professional but warm, show genuine interest

Output: Email with subject line + body
```

## **APPENDIX C: SUCCESS METRICS DASHBOARD**

### **Weekly Goals**

* 100 new sign-ups  
* 60% activation (complete onboarding + first goal)  
* 40% 7-day retention  
* 3 community matches accepted per day

### **Monthly Goals**

* 1,000 active users  
* 70% of users complete at least 1 milestone/week  
* 10% reshuffling trigger rate (healthy adaptation)  
* 25% free → Pro conversion

### **Quarterly Goals**

* 10,000 active users  
* 60% 90-day retention  
* $50K MRR  
* 5,000 community matches made

## **DOCUMENT CHANGELOG**

**v2.1 (Feb 21, 2026):**
* Updated infrastructure roadmap to a two-phase "Launch on Railway, Scale to AWS ECS" strategy to minimize MVP costs.
* Added Tasks as optional feature (not required, but supported)  
* Clarified goal clarification flow for vague inputs  
* Added energy-aware and calendar-aware scheduling logic  
* Updated community system (communities, cohorts, circles)  
* Added complete agentic execution engine  
* Updated pricing ($25 Pro, $35 Team for agentic features)  
* Revised implementation roadmap (20-day MVP target)  
* Locked tech stack (NestJS, AWS ECS, Flutter, Mem0)  
* Consolidated complete data schemas (13+ tables) from previous versions  
* Integrated full SimpleMem (Stage 1, 2, 3), Growth Score Calculation, and LLM Prompt Architecture from v2.0  
* Clarified AI boundaries (can execute, but requires approval for plan changes)

**v2.0 (Feb 21, 2026):**

* Complete rewrite aligned with current product vision  
* Removed task-based model (replaced with goal-based)  
* Removed Lock-In system (out of scope for MVP)  
* Added SimpleMem architecture  
* Added community matching system  
* Added personalization layer  
* Clarified AI's role (suggests, never decides)

**v1.0 (Original):**

* Task-based execution model (deprecated)  
* Lock-In validation layer (deprecated)  
* Cohort competitions (deprecated)

**END OF DOCUMENT**  
This is the authoritative specification for VICI. All implementation must conform to this document.