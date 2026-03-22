# Questions To Be Answered — VICI v0.0 Sprint (Flutter + Integrations)

Decisions needed during Days 21-30 to ship v0.0 on TestFlight by April 1.
Status: [ ] Open | [x] Decided | [~] Needs Discussion

---

## Flutter Architecture Decisions

### 1. [ ] State Management: Riverpod vs Bloc
**Context:** Both are production-grade. Need to decide before Day 21.
- **Riverpod 2:** Less boilerplate, code-generation friendly, gaining adoption fast. Good for solo dev speed.
- **Bloc:** More structured, strict separation, better for large teams. More verbose.

**Recommendation:** Riverpod 2 — faster to ship for a solo dev sprint. Less ceremony, works well with Dio + GoRouter.

---

### 2. [ ] Flutter Project Location: Monorepo or Separate Repo?
**Context:** Backend is at `/Users/rudrabhardwaj/vici-backend`.
- **Same repo** (`vici-backend/mobile/`): easier to keep in sync, one git history. But Flutter CI is different from NestJS CI.
- **Separate repo** (`vici-app/`): cleaner separation, independent CI/CD. But two repos to manage.

**Recommendation:** Separate directory at sibling level (`/Users/rudrabhardwaj/vici-app/`). One dev, no CI complexity yet. Can move to separate repo later if needed.

---

### 3. [ ] API Base URL Strategy
**Context:** The Flutter app needs to hit the backend. During development:
- Local: `http://localhost:3000/api/v1/`
- Staging (Railway): `https://vici-backend.up.railway.app/api/v1/`
- Production: `https://api.vici.app/api/v1/` (custom domain TBD)

**Recommendation:** Use `--dart-define=API_URL=...` at build time. Default to Railway URL for TestFlight builds. Local for debug.

---

### 4. [ ] SSE Streaming in Flutter
**Context:** Goal creation uses SSE (Server-Sent Events). Flutter doesn't have EventSource natively.
- **Option A:** `http` package with stream parsing (manual, works)
- **Option B:** `eventsource` pub package (limited adoption)
- **Option C:** `dio` with response type `ResponseType.stream` + manual line parsing

**Recommendation:** Dio stream + manual parsing. We already use Dio for everything else. Keep one HTTP client.

---

### 5. [ ] WebSocket Client for Flutter
**Context:** Agent real-time events + chat use Socket.io on the backend.
- **`socket_io_client`** package: mirrors the JS Socket.io client. Works with our backend directly.
- **`web_socket_channel`** package: raw WebSocket, would need to handle Socket.io protocol manually.

**Recommendation:** `socket_io_client` — direct compatibility with our Socket.io backend. No protocol translation.

---

## Integration Decisions

### 6. [ ] Apple Health Permissions: Which Data Types?
**Context:** The `health` package supports 100+ data types. We need to request only what's relevant.
- **Must have:** Steps, Workouts (type, duration, distance, calories), Sleep (duration)
- **Nice to have:** Heart rate (resting), Active energy burned, Walking/running distance
- **Skip:** Blood pressure, glucose, reproductive health (not VICI's domain)

**Decision needed:** Confirm the exact HealthKit data types to request. More types = more permission prompts = higher rejection rate.

---

### 7. [ ] Tavily vs Brave Search vs Serper
**Context:** DuckDuckGo web_search is the #1 agent quality bottleneck.
- **Tavily** ($100/mo for 1000 searches, agent-native, pre-extracted content)
- **Brave Search API** (free tier: 2000/mo, URLs + snippets only)
- **Serper** ($50/mo for 2500 queries, Google results, snippets)

**Recommendation:** Tavily. Agent-native = fewer tool calls = less tokens. But confirm budget.

---

### 8. [ ] OAuth Callback URL Strategy
**Context:** OAuth callbacks need a fixed URL for backend + deep links for Flutter.
- **Backend callbacks** (GitHub, Notion, Linear): `https://api.vici.app/api/v1/integrations/:provider/callback`
- **Flutter deep links** (Strava, Google): custom URL scheme `vici://oauth/callback` or universal link

**Questions:**
- Do we have a custom domain ready? Railway gives `*.up.railway.app`.
- Google Calendar OAuth requires verified domain (can take days).
- Strava: can use custom URL scheme for mobile app.

**Priority decision:** Set up custom domain ASAP or use Railway URL for v0.0?

---

### 9. [ ] Gmail Integration: Read-Only vs Full Send
**Context:**
- **Read-only** (gmail.readonly): Agent reads inbox, surfaces action items. Safe.
- **Full send** (gmail.send): Agent drafts AND sends from user's real email. Risky but powerful.

**Recommendation:** Skip Gmail for v0.0 entirely. Google Calendar is the critical integration. Gmail adds OAuth scope complexity + Google verification requirements. Add post-launch.

---

### 10. [ ] Apple Health: Background Sync Strategy
**Context:** Apple Health data should sync without user opening the app.
- **`workmanager` package:** Background fetch every 15min (minimum iOS allows).
- **On app launch only:** Simpler, but misses data between opens.
- **Push-triggered:** Backend sends silent push → app wakes → syncs health data → posts to API.

**Recommendation:** On app launch + `workmanager` background fetch. Silent push adds complexity. Background fetch at 15min interval is sufficient — fitness tasks don't need real-time verification.

---

## Product Decisions

### 11. [ ] Pitch Demo Flow — Which Phone?
**Context:** iOS (TestFlight) is faster to demo. Android needs sideload or internal track.
- Demo on iPhone: TestFlight is instant, Apple Health works natively
- Demo on Android: Google Fit works, but TestFlight equivalent (Play Console internal) takes time

**Recommendation:** Primary demo on iPhone (TestFlight). Have one Android APK as backup.

---

### 12. [ ] Demo Goals for Pitch
**Suggested demo goals (pre-seeded with 4 weeks of history):**
1. "Run a half marathon in 12 weeks" — shows Strava auto-verify, Apple Health steps, training plan artifact
2. "Build a portfolio website" — shows GitHub auto-verify, coding tasks, agent-generated code review
3. "Learn machine learning fundamentals" — shows agent research, document creation, Notion sync

**Decision needed:** Confirm demo goals. Any preference for pitch audience?

---

### 13. [ ] Push Notification Provider
**Context:**
- **Firebase Cloud Messaging (FCM):** Works for both iOS (via APNs) and Android. Free. Industry standard.
- **OneSignal:** Easier setup, richer features, free tier. But another dependency.

**Recommendation:** FCM directly. We'll need Firebase anyway (Flutter standard). Keep dependencies minimal.

---

### 14. [ ] Pricing Tiers for Pitch
**Context:** Current tiers: `free` (1 active goal) and `pro` (unlimited). No payment integration.

**Questions:**
- Do we need Stripe / RevenueCat in the app for v0.0?
- Or just show the concept (free vs pro badge) without real payment?

**Recommendation:** Show concept only. "Free: 1 goal. Pro: unlimited + all integrations." No real payment flow for v0.0. Add RevenueCat post-launch.

---

## Technical Decisions

### 15. [ ] Backend Deploy: Railway Custom Domain
**Context:** Need HTTPS domain for:
- OAuth callbacks (GitHub, Google, Notion, Linear, Strava)
- Flutter app API base URL
- Email links (daily brief, approval requests)

**Decision needed:** Buy and configure a domain (e.g., `getvici.com`, `vici.so`, `tryvici.app`). Point `api.` subdomain to Railway.

---

### 16. [ ] Error Monitoring
**Context:** No error monitoring in place. If agent fails on Railway, we won't know.
- **Sentry:** Free tier (5K errors/mo). Flutter + NestJS SDKs available.
- **Crashlytics:** Firebase built-in. Flutter native. Free.

**Recommendation:** Sentry for backend (NestJS). Crashlytics for Flutter app (Firebase). Both free tier.

---

### 17. [ ] Supabase Plan
**Context:** Free tier limits: 500MB DB, 1GB storage, 50K MAU.

**Decision needed:** Are we on Pro ($25/mo)? Need to confirm before demo data + real users.

---

## Priority Order for Decisions (blocks Day 21)

1. **Flutter project location** (#2) — blocks `flutter create`
2. **State management** (#1) — blocks architecture
3. **Custom domain** (#15) — blocks OAuth + deploy
4. **Search API choice** (#7) — blocks Tavily swap
5. **Apple Health data types** (#6) — blocks Day 25
6. Everything else can be decided as encountered
