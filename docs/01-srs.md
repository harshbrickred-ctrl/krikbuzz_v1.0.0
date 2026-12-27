# 01 — Software Requirements Specification (SRS)

**Project**: Krikbuzz Live  
**Document Status**: Authoritative Baseline v1.0  
**Related Specs**: [02-system-design.md](./02-system-design.md) · [03-cricket-domain.md](./03-cricket-domain.md) · [04-database-design.md](./04-database-design.md) · [05-api-and-ws-contract.md](./05-api-and-ws-contract.md) · [06-ai-architecture.md](./06-ai-architecture.md) · [07-frontend-ux-spec.md](./07-frontend-ux-spec.md) · [08-testing-and-devops.md](./08-testing-and-devops.md) · [09-implementation-plan.md](./09-implementation-plan.md)

---

## 1. Product Vision & Scope

**Krikbuzz Live** is a mobile-first, real-time cricket match centre engineered as an event-driven SaaS application. Its central engineering guarantee is:

> **Every connected fan experiences the exact same match state, in strict delivery order, within one second of event persistence, without losing any delivery across network disconnects.**

The application delivers five integrated product experiences:
1. **Live Match Centre** — Real-time scoreboard, innings scorecard, and ball-by-ball feed.
2. **Over Predictions** — Pre-over run-bucket predictions (`0-5`, `6-10`, `11+`) with automatic locking and idempotent scoring.
3. **Fan Community Chat** — Persistent match-scoped chat with server-side sliding-window rate limiting and fail-closed AI moderation.
4. **AI Match Assistant ("Ask the Match")** — SQL-first, LLM-second grounded Q&A assistant backed by persisted match data, plus asynchronous per-ball AI commentary.
5. **Live Leaderboard** — Database-derived per-match rankings updated automatically as overs complete.

---

## 2. User Roles & Authorization Matrix

Role enforcement **MUST** be performed server-side on every protected HTTP endpoint and WebSocket handshake. Hiding UI controls in the frontend is never sufficient for authorization.

| Role | DB Enum | JSON Value | Capabilities | Provisioning |
| :--- | :--- | :--- | :--- | :--- |
| **Fan** | `FAN` | `"fan"` | Register, log in, list matches, view scoreboards/balls/commentary/leaderboard, subscribe to live WebSocket streams, submit over predictions, post moderated chat messages, query Ask the Match. | Self-registration via `POST /api/auth/signup`. |
| **Admin** | `ADMIN` | `"admin"` | All Fan capabilities plus match lifecycle management and demo simulation control via `POST /api/matches/:id/simulate` and internal metrics access. | Seeded via trusted `prisma/seed.ts` or CLI/DB migration only. Never assignable via public signup. |

---

## 3. Functional Requirements

### M1. Authentication & Role Management (Mandatory — 10 Points)
- **FR-M1-01**: Users register via `POST /api/auth/signup` with `name`, `email`, and `password`.
- **FR-M1-02**: Email addresses are normalized (trimmed, lowercased) and enforced unique at the database level.
- **FR-M1-03**: Passwords are hashed using **Argon2id** (minimum `memoryCost: 65536`, `timeCost: 3`, `parallelism: 1`) before persistence; plaintext passwords are never logged or stored.
- **FR-M1-04**: `POST /api/auth/signup` **MUST** ignore or reject any client-supplied `role` field and always persist `Role.FAN`.
- **FR-M1-05**: Users authenticate via `POST /api/auth/login` and receive `{ token, user: { id, name, email, role } }` where `token` is a signed JWT (`HS256` with configurable secret and expiry).
- **FR-M1-06**: Protected routes validate `Authorization: Bearer <token>` via NestJS `JwtAuthGuard`, and admin routes enforce `@Roles(Role.ADMIN)` via `RolesGuard`.
- **FR-M1-07**: A seeded Admin account (`admin@krikbuzz.live` / configured via `SEED_ADMIN_PASSWORD`) exists after running database seed.
- **Acceptance Criterion**: A fan attempting `POST /api/matches/demo/simulate` with a valid fan JWT receives HTTP `403 Forbidden`.

### M2. Live Match Engine & Scoreboard (Mandatory — 12 Points)
- **FR-M2-01**: The system maintains accurate cricket match state after every delivery, tracking batting team, bowling team, current innings (`1` or `2`), total runs, wickets (`0–10`), completed overs + balls (`X.Y`), legal balls bowled, current run rate (`CRR`), batter/bowler scorecards, and recent deliveries.
- **FR-M2-02**: Cricket scoring strictly distinguishes **legal deliveries** (dot, runs, bye, leg-bye, valid wicket on legal delivery) from **illegal deliveries** (wide, no-ball). Only 6 legal deliveries complete an over.
- **FR-M2-03**: Runs accounting separates `batterRuns`, `extras`, `extraType`, `totalRuns`, and `bowlerConcededRuns` (see [03-cricket-domain.md](./03-cricket-domain.md)).
- **FR-M2-04**: `CRR = (totalRuns * 6) / legalBalls`; when `legalBalls === 0`, return `0.00` (never `NaN` or `Infinity`).
- **FR-M2-05**: A dedicated background worker runs a continuous ball simulator for match slug `demo`, generating at least one delivery every **3 seconds** (default cadence `2500ms`, configurable via `SIMULATOR_INTERVAL_MS <= 3000`).
- **FR-M2-06**: Every delivery is validated, assigned a strictly increasing per-match sequence number (`seq`), and atomically persisted with updated `MatchInnings` and `Match.lastSeq` inside a single PostgreSQL transaction.

### M3. Real-Time Communication & Event Replay (Mandatory — 20 Points)
- **FR-M3-01**: Expose Native WebSocket endpoint `WS /ws?matchId=:id&since=:seq` with **strict JWT authentication** (`Authorization: Bearer <token>` header or `?token=<jwt>` query parameter).
- **FR-M3-02**: Every persisted ball is broadcast to all subscribers of that match as a JSON `ball` event containing at minimum `type`, `seq`, `matchId`, `innings`, `over`, `ball`, `runs`, `wicket`, and `timestamp`.
- **FR-M3-03**: **Persist before broadcast**: No delivery event may be broadcast before its PostgreSQL transaction commits.
- **FR-M3-04**: **Zero-gap reconnect replay**: When a client connects with `since=N` (defaulting to `0` if omitted), the server must:
  1. Authenticate JWT and resolve `matchId` (slug or UUID).
  2. Register the socket as a subscriber for that match and enable per-socket live event buffering.
  3. Query PostgreSQL for all balls where `seq > since` ordered `seq ASC`.
  4. Stream all historical balls in ascending `seq` order, then send `replay_complete`.
  5. Drain buffered live events deduplicated against the highest replayed `seq`.
  6. Transition socket to direct live delivery.
- **FR-M3-05**: Match isolation: Events for match `A` are never delivered to subscribers of match `B`.
- **FR-M3-06**: REST replay fallback `GET /api/matches/:id/balls?since=:seq` returns all persisted balls where `seq > since` ordered `seq ASC` without silent truncation.
- **FR-M3-07**: Clients track `lastProcessedSeq` (updated only after state reducer/UI state succeeds) and deduplicate incoming `seq <= lastProcessedSeq`.

### M4. Predictions & Leaderboard (Mandatory — 15 Points)
- **FR-M4-01**: Before an over begins, authenticated fans may submit one prediction via `POST /api/matches/:id/predictions` selecting bucket `"0-5"`, `"6-10"`, or `"11+"`.
- **FR-M4-02**: Uniqueness is enforced at the database level via `UNIQUE(user_id, match_id, innings, over_number)`. Duplicate submissions return HTTP `409 Conflict`.
- **FR-M4-03**: Predictions for `(matchId, innings, overNumber)` **lock immediately** upon the first recorded delivery of that over (including wides/no-balls). Late submissions or modifications return HTTP `409 Conflict`.
- **FR-M4-04**: Upon over completion (6 legal deliveries in that over, or innings termination mid-over), an idempotent scorer calculates actual total runs scored in that over (including extras) and creates `PredictionResult` rows (`UNIQUE(prediction_id)`):
  - Exact bucket match: **10 points**
  - Adjacent bucket (`0-5 <-> 6-10` or `6-10 <-> 11+`): **3 points**
  - Opposite bucket (`0-5 <-> 11+`): **0 points**
- **FR-M4-05**: `GET /api/matches/:id/leaderboard` returns rankings derived solely from persisted `PredictionResult` records, ordered by:
  1. `totalPoints DESC`
  2. `exactPredictions DESC`
  3. `firstScoredAt ASC` (earliest achievement tie-breaker)

### M5. Fan Chat & AI Moderation (Mandatory — 10 Points)
- **FR-M5-01**: Authenticated fans submit match-scoped messages via `POST /api/matches/:id/chat` with `{ text }` (trimmed, `1..500` characters).
- **FR-M5-02**: Server-side sliding-window rate limiter enforces **maximum 5 messages per user per 10 seconds** (Redis sorted-set/Lua script in distributed mode, with automatic single-node in-memory fallback only in isolated unit tests). The 6th message within 10 seconds returns HTTP `429 Too Many Requests` with `Retry-After`.
- **FR-M5-03**: Every message is evaluated synchronously by the AI Moderation Service **before** database persistence or WebSocket broadcast.
- **FR-M5-04**: **Fail-closed policy**:
  - If flagged as abusive/hate/harassment/spam/self-harm: reject with HTTP `422 Unprocessable Entity` (`{ statusCode: 422, code: "MODERATION_REJECTED", message: "Message violates community guidelines" }`); do not persist or broadcast.
  - If the AI provider times out (`> 2500ms`) or errors: fail closed (do not persist or broadcast) and return HTTP `503 Service Unavailable` (`code: "MODERATION_UNAVAILABLE"`).
- **FR-M5-05**: Approved messages are persisted in `chat_messages` and broadcast to match WebSocket subscribers as `chat_message` events. All user-generated text is safely escaped on render.

### M6. AI Features (Mandatory — 18 Points)
- **FR-M6-01 (Async Ball Commentary)**:
  - Every persisted ball triggers an asynchronous commentary job decoupled from the live ball broadcast path.
  - Uses only structured ball facts (no invented shots, stats, or match situations). Produces exactly one concise commentary line.
  - Tracks lifecycle `PENDING -> PROCESSING -> COMPLETED | FAILED` with `UNIQUE(ball_id)`.
  - On LLM failure/timeout, retries up to 3 times with exponential backoff, then generates a deterministic rule-based fallback commentary so no ball is left blank and live scoring is never blocked.
  - Broadcasts `commentary_update` over WebSocket once persisted.
- **FR-M6-02 (Ask the Match — SQL-First, LLM-Second)**:
  - Authenticated fans submit natural-language match questions via `POST /api/matches/:id/ask`.
  - Backend classifies the question into a documented catalog of supported intents (top scorer, batter runs, current batters, wickets fallen, top wicket-taker, bowler figures, sixes/fours count, current run rate, previous over runs, team total/score, current bowler, required run rate, chase status, partnership, extras, last ball, current over, yet to bat, last wicket, match status/result).
  - Backend executes **predefined, parameterized, read-only SQL/Prisma queries**—never LLM-generated arbitrary SQL.
  - Verified structured query output is passed to the LLM solely to formulate a concise natural-language answer.
  - If intent is unsupported, data is missing (e.g., 0 balls bowled, unknown player), or prompt injection is detected, respond deterministically with: `"I don't have enough match data to answer that question accurately."`

### M7. Product Quality & Frontend Experience (Mandatory — 15 Points)
- **FR-M7-01**: Mobile-first Next.js application featuring Login, Signup, Match Home, Match Centre (Scoreboard, Live Scorecard, Ball-by-Ball Feed with AI Commentary, Predictions, Leaderboard, Fan Chat, Ask the Match), and Admin Match Control.
- **FR-M7-02**: Loading skeletons, empty states, disconnected/reconnecting network banners, explicit error + retry states, and clear prediction lock/result indicators.
- **FR-M7-03**: Keyboard navigation, visible focus states, semantic landmarks, and `aria-live="polite"` announcements for live score updates.
- **FR-M7-04**: Optimistic UI allowed strictly for chat/prediction submission pending server reconciliation; the official scoreboard **MUST NEVER** be optimistically mutated.

### Good-to-Have & Bonus Features (+30 Points)
- **FR-G1 (Redis Pub/Sub & Horizontal Scaling)**: Multi-instance `apps/api` WebSocket gateways subscribe to Redis channels (`match:<slug>:events`) so fans connected to different instances receive identical live broadcasts. PostgreSQL remains source of truth for reconnect replay.
- **FR-G2 (AI Innings Summary)**: At the end of each innings, an async worker computes verified innings statistics via SQL/Prisma (top batters, top bowlers, last-5-over runs, turning points) and generates a 3-highlight summary persisted in `innings_summaries` and broadcast via `innings_summary`.
- **FR-B1 (Bonus Priority #1 — PWA Offline Scorecard)**: Web App Manifest + Service Worker caching the app shell and latest match state snapshot (`IndexedDB` / `Cache Storage`) so fans can view the last known scorecard while offline with an explicit offline indicator.
- **FR-B2 (Bonus — Wicket Notifications)**: Opt-in browser Web Notifications API alert triggered on `ball.wicket === true` events when tab is backgrounded.
- **FR-B3 (Bonus — Voice Ask the Match)**: Optional Web Speech API (`SpeechRecognition`) voice input wired directly to `POST /api/matches/:id/ask` with optional `speechSynthesis` playback.

---

## 4. Non-Functional Requirements (NFRs)

| Category | Requirement & Measurable Target |
| :--- | :--- |
| **Realtime Latency** | With **50 concurrent WebSocket clients** subscribed to `demo`, `p99` end-to-end delivery latency (DB commit timestamp to client receipt timestamp) **< 1000ms** (target `< 250ms` local). |
| **Ordering & Durability** | Strictly monotonically increasing per-match `seq`; `0` missing persisted events across reconnect replay; `0` unpersisted phantom broadcasts. |
| **Throughput** | Ball simulator sustains `<= 3s` per delivery continuously without memory leaks or DB connection exhaustion. |
| **Availability / Fault Isolation** | External LLM outage (Groq 5xx/timeout) **MUST NOT** delay or halt ball simulation, persistence, WebSocket broadcast, or prediction scoring. |
| **Security** | Argon2id password hashing; signed JWTs; server-side RBAC; strict Zod input validation; parameterized queries only; XSS-safe React rendering; CORS restricted via env; rate limiting on auth & chat. |
| **Concurrency Integrity** | Transactional row lock (`SELECT ... FOR UPDATE` on `matches`) serializes sequence allocation per match; DB `UNIQUE` constraints prevent race-condition duplicate balls, predictions, commentaries, and prediction results. |
| **Observability** | Structured JSON logs (`pino`) with correlation IDs + runtime metrics (`activeWsConnections`, `ballBroadcastLatencyMs`, `replayCount`, `sequenceGaps`, `redisPublishFailures`, `aiLatencyMs`, `commentaryBacklog`, `moderationRejections`). |
| **Accessibility** | WCAG 2.1 AA contrast, full keyboard operability, ARIA labels on interactive controls and live score updates. |

---

## 5. Formal Ambiguity Resolutions

All underspecified areas from the problem statement are formally resolved here and enforced across all downstream design docs:

| Area | Ambiguity | Authoritative Decision |
| :--- | :--- | :--- |
| **WebSocket Protocol** | Socket.IO vs. raw WebSocket on `/ws?matchId=:id&since=:seq` | **Native WebSockets (`ws`)** via `@nestjs/platform-ws` so raw WS clients, `k6/ws`, and evaluators connect directly without Socket.IO framing. |
| **WebSocket Auth** | How JWT is transmitted on WS upgrade | **Strict JWT auth**: accept `Authorization: Bearer <token>` header **or** `?token=<jwt>` query param. Reject missing/invalid tokens with HTTP `401` during upgrade (or WS close `1008`). |
| **Match `:id` Parameter** | UUID vs. slug `demo` | All `/api/matches/:id/...` and `WS /ws?matchId=:id` endpoints resolve **both** `matches.slug` (`"demo"`) and `matches.id` (UUID). |
| **Match Format & Restart** | When does `demo` end or restart? | `demo` is a seeded T20 match (India vs. Australia, 20 overs/innings, 10 wickets/innings). When Innings 1 ends, the simulator pauses `5s` (`INNINGS_BREAK`), starts Innings 2 without resetting `seq`. When Match completes, status becomes `COMPLETED` and simulation halts until Admin calls `POST /api/matches/demo/simulate` with `{ "action": "reset" }` or `{ "action": "start" }` (which resets a completed demo match cleanly). |
| **Over Numbering** | 0-indexed vs. 1-indexed overs | `Ball.overNumber` and `Prediction.overNumber` are **1-indexed (`1..20`)**. Display notation `oversDisplay` uses standard cricket `completedOvers.ballsInCurrentOver` (e.g., 3 legal balls in Over 1 = `"0.3"`; 6 legal balls in Over 1 = `"1.0"`). |
| **Prediction Lock Timing** | Does a wide/no-ball on ball 0 of an over lock predictions? | **Yes**. Predictions for `(matchId, innings, overNumber)` lock as soon as the **first recorded delivery** (legal or extra) of that over is persisted. |
| **Innings-Ending Mid-Over Predictions** | How are predictions scored if the 10th wicket falls or target is chased mid-over? | Scored immediately upon innings termination using the **actual total runs scored in that partial over** up to the final delivery. |
| **Over Completion** | Do wides/no-balls count toward 6 deliveries? | **No**. Exactly **6 legal deliveries** complete a normal over. |
| **Leaderboard Scope** | Global vs. per-match | **Cumulative per match** (`GET /api/matches/:id/leaderboard`), recalculated/derived from persisted `prediction_results`. |
| **Chat Moderation Outage** | Fail open vs. fail closed | **Fail closed**: never persist or broadcast an unmoderated message. Policy rejection -> HTTP `422`; provider timeout/error -> HTTP `503`. |
| **Simulate Endpoint Semantics** | Start-only vs. control | `POST /api/matches/:id/simulate` accepts optional `{ action?: "start" | "stop" | "status" | "reset", intervalMs?: number }`. Empty body defaults to `{ action: "start" }` for evaluator compatibility. |
| **AI Provider** | Gemini vs. Groq | **Groq default** behind pluggable `AiProvider` interface (`groq` | `gemini` | `mock`). |

---

## 6. Evaluation Rubric & 35-Item Acceptance Tracker

### Evaluation Points Mapping
| Category | Points | Governing Doc |
| :--- | :--- | :--- |
| M1: Authentication & Roles | 10 | [05-api-and-ws-contract.md](./05-api-and-ws-contract.md) |
| M2: Live Feed & Data Model | 12 | [03-cricket-domain.md](./03-cricket-domain.md), [04-database-design.md](./04-database-design.md) |
| M3: Realtime & Event Replay | 20 | [02-system-design.md](./02-system-design.md), [05-api-and-ws-contract.md](./05-api-and-ws-contract.md) |
| M4: Predictions & Leaderboard | 15 | [03-cricket-domain.md](./03-cricket-domain.md), [04-database-design.md](./04-database-design.md) |
| M5: Fan Chat & Moderation | 10 | [05-api-and-ws-contract.md](./05-api-and-ws-contract.md), [06-ai-architecture.md](./06-ai-architecture.md) |
| M6: AI Features | 18 | [06-ai-architecture.md](./06-ai-architecture.md) |
| M7: Engineering Quality & UX | 15 | [07-frontend-ux-spec.md](./07-frontend-ux-spec.md), [08-testing-and-devops.md](./08-testing-and-devops.md) |
| G1, G2 & Bonus | +30 | [02-system-design.md](./02-system-design.md), [06-ai-architecture.md](./06-ai-architecture.md), [07-frontend-ux-spec.md](./07-frontend-ux-spec.md) |

### 35-Item Acceptance Checklist
#### 1. Foundation & Authentication
- [x] `CHK-01` Monorepo (`pnpm` + Turborepo) and Docker Compose setup
- [x] `CHK-02` PostgreSQL and Prisma migrations applied cleanly
- [x] `CHK-03` `GET /api/health` contract implemented with DB/Redis checks
- [x] `CHK-04` `POST /api/auth/signup` and `POST /api/auth/login` working with Argon2id
- [x] `CHK-05` JWT authentication and server-side RBAC (`fan` blocked from `/simulate`)
- [x] `CHK-06` Seeded Admin account verified

#### 2. Cricket Engine & Realtime
- [x] `CHK-07` Seeded `demo` match (teams + XI rosters) created
- [x] `CHK-08` Dedicated Ball Simulator worker runs continuously
- [x] `CHK-09` Simulator sustains >= 1 delivery every 3 seconds
- [x] `CHK-10` Accurate cricket scoring (legal balls, extras, wickets, CRR, overs)
- [x] `CHK-11` Persistent monotonically increasing per-match `seq` (never resets across innings)
- [x] `CHK-12` Native WebSocket `/ws` broadcasts every persisted ball
- [x] `CHK-13` Reconnect replay (`?since=`) delivers all missed balls without gaps or duplicates
- [x] `CHK-14` `k6` 50-client load test passes `< 1s` p99 latency & 0 missing events

#### 3. Predictions & Community
- [x] `CHK-15` One prediction per user per over per innings (`UNIQUE` DB constraint)
- [x] `CHK-16` Predictions lock on first recorded delivery of the over
- [x] `CHK-17` Idempotent prediction scoring (`10` exact / `3` adjacent / `0` otherwise)
- [x] `CHK-18` Live DB-derived leaderboard with tie-breaking
- [x] `CHK-19` Persistent match-scoped fan chat
- [x] `CHK-20` Server-side rate limit: max 5 messages / 10 seconds (6th -> HTTP `429`)
- [x] `CHK-21` Fail-closed AI moderation rejects abusive messages with HTTP `422`

#### 4. AI & Product Experience
- [x] `CHK-22` One-line grounded AI commentary generated for every ball
- [x] `CHK-23` Commentary runs asynchronously and never blocks live ball broadcast (with fallback)
- [x] `CHK-24` SQL-first, LLM-second `Ask the Match` answers verified stats accurately
- [x] `CHK-25` Explicit insufficient-data refusal for unsupported/missing stats & prompt injection
- [x] `CHK-26` Mobile-first responsive Match Centre UI
- [x] `CHK-27` Loading skeletons, empty states, offline/reconnecting banners, error/retry UI
- [x] `CHK-28` Keyboard navigation and ARIA screen-reader support

#### 5. Engineering & Delivery
- [x] `CHK-29` Unit tests (`cricket-engine`, prediction scorer, replay buffer) and integration tests
- [x] `CHK-30` API contract test suite passing for all mandatory endpoints
- [x] `CHK-31` Automated WebSocket reconnect & replay race-condition tests
- [x] `CHK-32` `k6` load test metrics documented
- [x] `CHK-33` Multi-instance API + Redis Pub/Sub cross-instance broadcast test passing
- [x] `CHK-34` Complete `README.md` and engineering architecture docs
- [x] `CHK-35` Demo walkthrough prepared for all three evaluator questions
