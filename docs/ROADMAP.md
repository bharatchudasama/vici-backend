# VICI Product Roadmap

**Last updated:** 2026-03-28
**Current focus:** 30-day production sprint (ends 2026-04-26) — see `plan.md`

---

## Phase 1 — Production Sprint (Now, Days 1-30)

Three parallel workstreams shipping to real users. Full spec in `docs/superpowers/specs/2026-03-27-production-sprint-design.md`.

| Workstream | Core deliverables |
|-----------|------------------|
| Goals/Tasks | Standalone tasks, NLP input, Kanban/calendar views, tags, filters, reminders, team collab, conflict resolution |
| Community | Blocking/reporting, media messages, read receipts, rich profiles, cohort hierarchy, push notifications |
| Agent | 32 tools (P1), Nango OAuth hub, Telegram, proactive intelligence, security hardening |

---

## Phase 2 — Depth & Expansion (Months 2-3, post-launch)

### 2.1 Tool Expansion — P2 (28 more tools)

```
Collaboration:  linear, jira, discord, microsoft_teams, zoom, trello
Content:        canva, twitter_x, linkedin, medium, spotify
Academic:       zotero, coursera, pubmed, crossref, flashcard_generate (enhanced)
Location:       google_maps (full), yelp, eventbrite
Dev tools:      vercel, aws_cli, postman, npm_registry
Finance:        stripe, quickbooks, plaid, sec_filings, pitch_deck_generate
```

### 2.2 Messaging Channels

Users reach VICI without opening the app. Same agentic pipeline, different surfaces.

| Channel | Status | Notes |
|---------|--------|-------|
| **Telegram** | Built in Phase 1 | Commands: /brief, /goals, /tasks, /run, /done |
| **WhatsApp** | Waiting for Meta Business approval | Start approval immediately — can take 1-2 weeks |
| **Slack** | Phase 2 | OAuth app + slash commands (/vici run, /vici brief) |

Architecture: inbound → `src/webhooks/` → classify intent → BullMQ agent → respond via same channel. `user_channel_connections` table maps channel identity to user_id.

### 2.3 Intelligence Upgrades

- **SimpleMem Stage 1** — semantic compression layer on top of Mem0. Filter low-entropy interactions before storing. Reduces fragmentation, lowers token costs.
- **SimpleMem Stage 2** — online synthesis: consolidate 100 facts → 20 abstractions automatically.
- **Silent learning** — observe which tasks users skip vs complete, adapt recommendations without asking.
- **Cross-goal intelligence** — "Your coding velocity dropped — your fitness streak is strong. Consider a rest day."
- **Context-aware timing** — nudges at user's behaviorally-optimal hours (learned from `behavioral_profiles`).

### 2.4 MCP Server Integrations

Drop-in tool sources. No custom code — just register the MCP server.

```
@modelcontextprotocol/server-github       → repos, issues, PRs, commits
@modelcontextprotocol/server-google-maps  → local search
Notion MCP                                → pages, databases
Linear MCP                                → issues/projects
Slack MCP                                 → send messages, read channels
```

### 2.5 Browser Automation (Last Resort Only)

For tasks with no API and no MCP. Stagehand or Claude Computer Use.
Only for truly obscure sites. Prefer `request_user_clarification` first.

---

## Phase 3 — Scale & Enterprise (Months 4-6)

### 3.1 Tool Expansion — P3 (50+ more tools)

```
Messaging:    whatsapp (write), twilio_sms, sendgrid, intercom, mailchimp
Storage:      google_drive, dropbox, onedrive, airtable, box
Dev ops:      gitlab, bitbucket, docker_hub, sentry, datadog, firebase, cloudflare
E-commerce:   shopify, google_ads, meta_ads, google_analytics, hubspot, salesforce
Design:       figma (read), unsplash, remove_bg, tts_generate
Fitness deep: garmin_connect, whoop, fitbit, myfitnesspal, trainingpeaks
Lifestyle:    flight_search, hotel_search, uber, calendly
Research:     wolfram_alpha, statista, world_bank_data, clinical_trials
Legal:        court_records, company_registry, tax_calculator, visa_requirements
```

### 3.2 Enterprise Tier

- **Team billing** — workspace-level subscriptions, seat management
- **SSO** — SAML 2.0 for enterprise sign-in
- **Admin dashboard** — usage analytics, member management, goal tracking across team
- **Audit logs** — complete record of agent actions for compliance
- **Data residency** — EU/US region selection for Supabase + Redis
- **SLA** — 99.9% uptime commitment

### 3.3 AWS ECS Migration (Zero-Downtime)

Terraform scripts are already prepared in `/terraform/`. Migration path:

1. Provision ECS Fargate cluster + ALB + VPC (Terraform apply)
2. Run backend on ECS in parallel with Railway
3. DNS cutover to ALB (< 1 minute downtime)
4. Decommission Railway

Triggers: sustained > 500 concurrent users OR Railway cost exceeds ECS cost.

### 3.4 App Store Submission

- **iOS** — full App Store review (not just TestFlight). Requires: privacy policy, support URL, age rating, screenshots.
- **Android** — Google Play production track. Requires: content rating, data safety section.
- Both require: terms of service, privacy policy, data deletion request flow.

### 3.5 Calling Capability

Voice check-ins and accountability calls via Twilio/Vapi.

- Inbound: user calls VICI number → real-time conversation → agent executes on outcome
- Outbound: VICI calls user at scheduled time for check-in
- Voice messages in Telegram/WhatsApp → Whisper transcription → agentic pipeline

---

## Phase 4 — Intelligence Platform (Month 6+)

### 4.1 SimpleMem Stage 3 — Intent-Aware Retrieval

Dynamic memory retrieval depth based on query complexity:
- Simple queries ("What's my deadline?") → 3-5 memories
- Complex queries ("How should I adapt my plan given I missed 2 weeks?") → 10-20 memories
- Multi-view retrieval: semantic (embeddings) + lexical (BM25) + symbolic (metadata filters)

### 4.2 Predictive Intelligence

- **Completion prediction** — "Given your pace, you'll finish this goal 2 weeks late. Adjust now?"
- **Burnout risk scoring** — detect overload before it happens
- **Optimal peer matching** — match users on complementary skills (you need what they have)
- **Goal success patterns** — "Users who do X in Week 1 are 3x more likely to complete"

### 4.3 VICI API (Developer Platform)

Third-party developers can build on VICI's execution infrastructure:
- `POST /api/v1/external/execute` — trigger agent execution from external apps
- Webhooks — notify external apps when goals complete, tasks are verified, milestones hit
- SDK — JavaScript/Python client for building VICI-powered workflows

### 4.4 End-to-End Encryption

Circle messages (DMs) get E2EE. Stubs already in place in the schema.

---

## Deferred Features (Explicitly Out of Scope Until Phase 4+)

| Feature | Why deferred |
|---------|-------------|
| Custom vector DB (LanceDB/Pinecone) | Mem0 is sufficient until scale demands otherwise |
| Native calling without Twilio | Too complex for initial launch |
| Offline-first local sync | Supabase realtime handles most cases |
| AI-generated UI personalization | Design system must stabilize first |
| Public API / webhooks | Needs auth, rate limiting, docs — post-enterprise |

---

## Decisions That Need Revisiting

| Decision | When to revisit | Trigger |
|----------|----------------|---------|
| Mem0 vs custom vector DB | Month 3 | Memory retrieval latency > 500ms p95 |
| Railway vs AWS ECS | When needed | > 500 concurrent users or cost inflection |
| Nango vs custom OAuth | Month 6 | Nango pricing exceeds in-house cost |
| gpt-4o-mini for agentic | Ongoing | When a better cost/quality model exists |
| Supabase vs dedicated Postgres | Phase 4 | Row count > 50M or compliance requires it |
