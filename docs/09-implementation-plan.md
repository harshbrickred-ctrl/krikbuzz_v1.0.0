# 09 — AI-Driven Phased Implementation Plan

**Project**: Krikbuzz Live  
**Document Status**: Authoritative Baseline v1.0  
**Related Specs**: [AGENTS.md](../AGENTS.md) · [01-srs.md](./01-srs.md) · [02-system-design.md](./02-system-design.md) · [03-cricket-domain.md](./03-cricket-domain.md) · [04-database-design.md](./04-database-design.md) · [05-api-and-ws-contract.md](./05-api-and-ws-contract.md) · [06-ai-architecture.md](./06-ai-architecture.md) · [07-frontend-ux-spec.md](./07-frontend-ux-spec.md) · [08-testing-and-devops.md](./08-testing-and-devops.md)

---

## How to Use This Plan with AI Coding Assistants

Execute **one Phase at a time** in strict dependency order. Do **not** skip ahead to a later phase until the current phase's **Verification Gate** passes with zero failures.

Prompt template for any phase:
> "Read `AGENTS.md` and `docs/09-implementation-plan.md` Phase X along with its listed governing docs. Implement every task in Phase X cleanly, run all Phase X verification commands, and report any failing checks."

---

## Phase 0 — Monorepo Foundation & Infrastructure
**Governing Specs**: [02-system-design.md](./02-system-design.md), [04-database-design.md](./04-database-design.md), [08-testing-and-devops.md](./08-testing-and-devops.md)

### Tasks
1. Initialize `pnpm` workspace (`package.json`, `pnpm-workspace.yaml`, `turbo.json`, base `tsconfig.base.json`, ESLint/Prettier config, `.gitignore`, `.env.example`).
2. Scaffold shared packages:
   - `packages/shared-types`
   - `packages/validation` (Zod schemas + env validator)
   - `packages/api-contracts` (endpoint constants + error codes)
   - `packages/cricket-engine` (empty scaffold + Jest/Vitest config)
3. Scaffold apps:
   - `apps/api` (NestJS 11 + `@nestjs/platform-ws`, `pino` logger, `PrismaService`, `RedisService`, global exception filter matching [05-api-and-ws-contract.md](./05-api-and-ws-contract.md) error envelope)
   - `apps/worker` (standalone NestJS application context sharing Prisma + Redis)
   - `apps/web` (Next.js 15 App Router + TypeScript + Tailwind CSS)
4. Create `prisma/schema.prisma` directly from [04-database-design.md](./04-database-design.md) and generate initial migration (`0001_init`).
5. Create `docker-compose.yml` (`postgres`, `redis`) and `GET /api/health` checking DB + Redis connectivity.

### Exit Criteria & Verification Gate
- `docker compose up -d postgres redis` healthy.
- `pnpm prisma:generate && pnpm prisma migrate dev` succeeds.
- `curl http://localhost:4000/api/health` returns `200` with `{ "status": "ok", "services": { "database": "up", "redis": "up" } }`.
- `pnpm typecheck && pnpm build` passes across all workspaces.
- **Checkpoint Commit**: `chore: phase 0 monorepo foundation, prisma schema, and health check`

---

## Phase 1 — Authentication & Server-Side RBAC (M1)
**Governing Specs**: [01-srs.md](./01-srs.md) (M1), [04-database-design.md](./04-database-design.md), [05-api-and-ws-contract.md](./05-api-and-ws-contract.md)

### Tasks
1. Implement `apps/api/src/modules/auth/`:
   - Argon2id password hashing helper.
   - `POST /api/auth/signup` (strips/ignores `role`, always assigns `Role.FAN`, normalizes email, returns `201 { token, user }`, `409` on duplicate).
   - `POST /api/auth/login` (uniform `401` on invalid credentials, returns `200 { token, user }`).
   - `JwtAuthGuard`, `OptionalJwtAuthGuard`, `@Roles(...)` decorator, and `RolesGuard`.
2. Implement `prisma/seed.ts` (idempotent Admin + Demo Fan + India/Australia teams + 22 players + `demo` match).
3. Add stub protected admin route `POST /api/matches/:id/simulate` guarded by `@UseGuards(JwtAuthGuard, RolesGuard) @Roles(Role.ADMIN)` to verify RBAC immediately.
4. Write `tests/integration/auth.spec.ts` covering all M1 test cases.

### Exit Criteria & Verification Gate
- `pnpm db:seed` runs idempotently twice without error.
- `pnpm test tests/integration/auth.spec.ts` passes (including fan attempting `/simulate` -> `403`, signup with `role: "admin"` -> created as `"fan"`).
- **Checkpoint Commit**: `feat(auth): phase 1 argon2id auth, jwt guards, rbac, and seed`

---

## Phase 2 — Pure Cricket Domain Engine & Match Read APIs (M2)
**Governing Specs**: [03-cricket-domain.md](./03-cricket-domain.md), [05-api-and-ws-contract.md](./05-api-and-ws-contract.md)

### Tasks
1. Implement `packages/cricket-engine/src/`:
   - `scoring.ts` (`validateDelivery`, `calculateScore`, `calculateLegalBalls`, `calculateRunRate`, `formatOvers`, `isOverComplete`)
   - `transitions.ts` (`applyDelivery`, strike rotation, wicket replacement, bowler rotation, innings & match completion)
   - `predictions.ts` (`getRunsBucket`, `calculatePredictionPoints`, `isPredictionOpenForOver`)
   - `simulator.ts` (seedable realistic T20 outcome generator)
2. Write comprehensive unit tests in `packages/cricket-engine/src/__tests__/` asserting all **6 Golden Test Vectors** from [03-cricket-domain.md](./03-cricket-domain.md).
3. Implement `apps/api/src/modules/matches/` & `apps/api/src/modules/balls/`:
   - Match slug-or-UUID resolver (`MatchLookupService`).
   - `GET /api/matches`, `GET /api/matches/:id`, `GET /api/matches/:id/state`, `GET /api/matches/:id/scorecard`, `GET /api/matches/:id/balls?since=:seq` (no silent truncation).

### Exit Criteria & Verification Gate
- `pnpm --filter @krikbuzz/cricket-engine test` passes 100% including all 6 Golden Vectors.
- `GET /api/matches` and `GET /api/matches/demo/balls?since=0` return valid contract JSON.
- **Checkpoint Commit**: `feat(cricket-engine): phase 2 pure domain engine and match read apis`

---

## Phase 3 — Ball Simulator Worker & Transactional Outbox (M2, M3)
**Governing Specs**: [02-system-design.md](./02-system-design.md), [03-cricket-domain.md](./03-cricket-domain.md), [04-database-design.md](./04-database-design.md)

### Tasks
1. Implement `apps/worker/src/simulator/`:
   - `SimulatorCoordinator` using PostgreSQL advisory lock (`pg_try_advisory_lock`) + Redis `control:simulator` listener.
   - Atomic persistence transaction (`SELECT ... FOR UPDATE` on `matches`, increment `last_seq`, insert `Ball`, update `MatchInnings`, insert `Commentary(PENDING)`, insert `OutboxEvent(BALL_CREATED)`, `pg_notify('krikbuzz_outbox', matchId)`).
   - Innings 1 -> `5s` `INNINGS_BREAK` -> Innings 2 transition (strictly preserving monotonic `seq`), match completion, and clean `reset` handler.
2. Wire `POST /api/matches/:id/simulate` (`start` | `stop` | `status` | `reset`, empty body defaults to `start`) to persist `simulationActive`/`simulationIntervalMs` and publish Redis control signal.
3. Implement `apps/worker/src/outbox/outbox-publisher.service.ts`:
   - `LISTEN krikbuzz_outbox` + `100ms` safety fallback poll using `FOR UPDATE SKIP LOCKED`.
   - Publishes event payloads to `match:<matchId>:events` in Redis and marks `status = PUBLISHED`.

### Exit Criteria & Verification Gate
- Starting simulation via Admin JWT generates deliveries every `<= 3s`, persists balls with strictly increasing `seq` (`1, 2, 3...`), and marks outbox rows `PUBLISHED`.
- Verified via `tests/integration/balls.spec.ts` (including Innings 1 -> Innings 2 `seq` continuity).
- **Checkpoint Commit**: `feat(worker): phase 3 continuous ball simulator and transactional outbox`

---

## Phase 4 — Native WebSocket Gateway, Replay & 50-Client Load Test (M3, G1)
**Governing Specs**: [02-system-design.md](./02-system-design.md), [05-api-and-ws-contract.md](./05-api-and-ws-contract.md), [08-testing-and-devops.md](./08-testing-and-devops.md)

### Tasks
1. Configure `@nestjs/platform-ws` (`WsAdapter`) on `/ws` in `apps/api/src/main.ts`.
2. Implement `apps/api/src/modules/realtime/`:
   - Strict JWT verifier supporting `Authorization: Bearer <token>` and `?token=<jwt>`.
   - `MatchHubService` managing local rooms, Redis `redisSub` dynamic `SUBSCRIBE`/`UNSUBSCRIBE` on `match:<matchId>:events`, pre-serialized frame fan-out, and 30s `ping/pong` heartbeat.
   - Zero-gap Subscribe-Buffer-Replay-Drain handler (`state: REPLAYING -> LIVE`, `replay_complete`, deduplication by `lastSentSeq`).
   - Metrics counters (`ws_active_connections`, `ws_replay_requests_total`, `ball_broadcast_latency_ms`, `sequence_gaps_detected_total`).
3. Write `tests/e2e/ws-replay.spec.ts` (auth rejection, `since=0`, `since=mid`, mid-replay live-ball race test, match isolation).
4. Write `tests/load/ws-50-clients.js` (`k6`) and execute against running stack.

### Exit Criteria & Verification Gate
- `pnpm test tests/e2e/ws-replay.spec.ts` passes with 0 gaps and 0 dupes.
- `k6 run tests/load/ws-50-clients.js` passes **all thresholds** (`p99 < 1000ms`, `sequence_gaps == 0`, `replay_missing_events == 0`, `ws_connect_failures == 0`).
- **Checkpoint Commit**: `feat(realtime): phase 4 native ws gateway, zero-gap replay, and k6 load test`

---

## Phase 5 — Predictions & Live Leaderboard (M4)
**Governing Specs**: [03-cricket-domain.md](./03-cricket-domain.md), [04-database-design.md](./04-database-design.md), [05-api-and-ws-contract.md](./05-api-and-ws-contract.md)

### Tasks
1. Implement `apps/api/src/modules/predictions/`:
   - `POST /api/matches/:id/predictions` inside transaction with `FOR SHARE` lock on `matches`, zero-delivery lock check, `UNIQUE` duplicate catch (`409`).
   - `GET /api/matches/:id/predictions/me`.
2. Implement `apps/worker/src/prediction-scorer/prediction-scorer.service.ts`:
   - Triggered automatically when a persisted ball results in `overCompleted === true` or `inningsCompleted === true`.
   - Computes exact `SUM(total_runs)` for `(matchId, innings, overNumber)`, writes `prediction_results` with `ON CONFLICT (prediction_id) DO NOTHING`, invalidates Redis leaderboard cache, and emits `LEADERBOARD_UPDATED` outbox event.
3. Implement `apps/api/src/modules/leaderboard/`:
   - `GET /api/matches/:id/leaderboard` derived from `prediction_results` (`totalPoints DESC`, `exactPredictions DESC`, `MIN(scoredAt) ASC`) with short-lived Redis cache invalidated on score events.
4. Write `tests/integration/predictions.spec.ts` (including concurrent duplicate submissions, lock on wide delivery #1, idempotent double-scoring, leaderboard tie-breakers).

### Exit Criteria & Verification Gate
- `pnpm test tests/integration/predictions.spec.ts` passes 100%.
- **Checkpoint Commit**: `feat(predictions): phase 5 over predictions, idempotent scorer, and leaderboard`

---

## Phase 6 — Fan Chat, Sliding-Window Rate Limit & AI Moderation (M5)
**Governing Specs**: [02-system-design.md](./02-system-design.md), [05-api-and-ws-contract.md](./05-api-and-ws-contract.md), [06-ai-architecture.md](./06-ai-architecture.md)

### Tasks
1. Implement pluggable `AiProvider` layer (`GroqAiProvider`, `GeminiAiProvider`, `MockAiProvider`) in `apps/api/src/modules/ai/` (shared via package or mirrored cleanly for `apps/worker`).
2. Implement Redis Lua sliding-window rate limiter (`5 msgs / 10s` per user, returning `Retry-After`).
3. Implement `apps/api/src/modules/chat/`:
   - `POST /api/matches/:id/chat` (Auth -> Validate -> Idempotency-Key -> Rate Limit `429` -> Fail-Closed AI Moderation `422`/`503` -> Persist -> Publish `chat_message` to Redis).
   - `GET /api/matches/:id/chat` paginated history.
4. Write `tests/integration/chat.spec.ts` testing `201`, `400`, 6th message `429`, abusive `422` (no DB/WS), and provider timeout fail-closed `503` (no DB/WS).

### Exit Criteria & Verification Gate
- `pnpm test tests/integration/chat.spec.ts` passes 100%.
- **Checkpoint Commit**: `feat(chat): phase 6 rate-limited fan chat with fail-closed ai moderation`

---

## Phase 7 — Async Ball Commentary, SQL-First Ask the Match & G2 Summaries (M6, G2)
**Governing Specs**: [06-ai-architecture.md](./06-ai-architecture.md), [05-api-and-ws-contract.md](./05-api-and-ws-contract.md)

### Tasks
1. Implement `apps/worker/src/commentary/commentary.worker.ts`:
   - Claims `PENDING` rows via `FOR UPDATE SKIP LOCKED`, calls `AiProvider` with grounded prompt (`4s` timeout), retries 3x with backoff, falls back to deterministic generator, persists `COMPLETED` + `source`, inserts `COMMENTARY_UPDATED` outbox event.
2. Implement `apps/api/src/modules/ai/ask-match.service.ts` & `POST /api/matches/:id/ask`:
   - Prompt-injection filter + Intent classifier (`TOP_SCORER`, `BATTER_RUNS`, `CURRENT_BATTERS`, `WICKETS_FALLEN`, `TOP_WICKET_TAKER`, `BOWLER_FIGURES`, `SIXES_COUNT`, `FOURS_COUNT`, `CURRENT_RUN_RATE`, `PREVIOUS_OVER_RUNS`, `TEAM_TOTAL`, `UNSUPPORTED`).
   - Predefined parameterized read-only SQL/Prisma query handlers.
   - LLM verbalizer + numeric-grounding verifier + exact refusal string `"I don't have enough match data to answer that question accurately."`.
   - `GET /api/matches/:id/commentary?since=:seq`.
3. Implement G2 `apps/worker/src/summary/innings-summary.worker.ts` & `GET /api/matches/:id/summaries`.
4. Write `tests/integration/ai.spec.ts` covering commentary async/fallback, all Ask the Match intents, missing data refusal, prompt injection refusal, and G2 innings summary.

### Exit Criteria & Verification Gate
- `pnpm test tests/integration/ai.spec.ts` passes 100%.
- Verified with live Groq API key that commentary updates stream smoothly while ball broadcast latency stays `< 1s`.
- **Checkpoint Commit**: `feat(ai): phase 7 async commentary, sql-first ask the match, and innings summaries`

---

## Phase 8 — Mobile-First Frontend, Accessibility & Bonus PWA Scorecard (M7, Bonus)
**Governing Specs**: [07-frontend-ux-spec.md](./07-frontend-ux-spec.md), [05-api-and-ws-contract.md](./05-api-and-ws-contract.md)

### Tasks
1. Implement Auth context, typed API client, `/login`, `/signup`, and Match Home (`/`).
2. Implement `useMatchWebSocket.ts` (hydrate via `/state`, `lastProcessedSeq` ref, dedupe, `commentary_update` patching, exponential backoff with jitter, offline/reconnecting states).
3. Build Match Centre (`/matches/[id]`):
   - Sticky Scoreboard + `aria-live="polite"` score announcer + Current Over Strip.
   - Commentary Feed (`React.memo` rows, shimmer pending commentary).
   - Live Scorecard + G2 Innings Summary Card.
   - Predictions Panel (open/locked states, bucket selector, result badges).
   - Leaderboard Panel, Fan Chat Panel (422 & 429 inline handling), Ask the Match Panel (quick prompts + grounded badges + Bonus Voice input).
4. Build Admin Control Panel (`/admin`) for start/stop/reset/interval + live metrics view.
5. Implement Bonus PWA Offline Scorecard (`manifest.json`, `sw.js`, `useOfflineScorecard.ts`) and opt-in Wicket Notifications (`useWicketNotification.ts`).
6. Verify mobile (`375px`) and desktop (`1280px`) layouts, keyboard tabbing, loading skeletons, and offline reload.

### Exit Criteria & Verification Gate
- `pnpm --filter @krikbuzz/web build` succeeds with zero TS/ESLint errors.
- Manual/Playwright walkthrough verifies live balls, commentary patching, prediction lock & score, chat moderation `422` & rate-limit `429`, Ask AI, reconnect after network toggle, and offline PWA scorecard reload.
- **Checkpoint Commit**: `feat(web): phase 8 mobile-first match centre, accessibility, and pwa offline scorecard`

---

## Phase 9 — Multi-Instance Docker/Nginx, Observability, CI & Final Audit (G1, Engineering)
**Governing Specs**: [02-system-design.md](./02-system-design.md), [08-testing-and-devops.md](./08-testing-and-devops.md), [01-srs.md](./01-srs.md)

### Tasks
1. Create multi-stage Dockerfiles (`infrastructure/docker/api.Dockerfile`, `worker.Dockerfile`, `web.Dockerfile`) and `infrastructure/nginx/nginx.conf`.
2. Update `docker-compose.yml` to run full stack + `scale` profile (`api-1` + `api-2` behind Nginx).
3. Expose `GET /api/metrics` (Admin-only) returning all observability counters from [02-system-design.md](./02-system-design.md).
4. Write & run `tests/e2e/multi-instance-redis.spec.ts` proving Fan A on `api-1` and Fan B on `api-2` both receive identical live balls via Redis Pub/Sub.
5. Add `.github/workflows/ci.yml` and comprehensive root `README.md` with setup commands, architecture overview, and documented `k6` benchmark results.
6. Audit every single item `CHK-01` through `CHK-35` in [01-srs.md](./01-srs.md).

### Exit Criteria & Verification Gate
- `docker compose --profile scale up --build` brings up full stack cleanly.
- All unit, integration, E2E, multi-instance Redis, and `k6` 50-client load tests pass.
- All 35 checklist items in `docs/01-srs.md` verified.
- **Checkpoint Commit**: `chore(release): phase 9 docker multi-instance scaling, metrics, ci, and docs`

---

## Evaluator Walkthrough Prep Sheet

Keep these three code-backed walkthrough demonstrations ready during evaluation:
1. **"How does a reconnecting fan receive missed balls?"**
   - Show `apps/api/src/modules/realtime/match-hub.service.ts` (register + `liveBuffer` *before* Prisma `seq > since` query -> `replay_complete` -> deduplicated buffer drain) and `apps/web/hooks/useMatchWebSocket.ts` (`lastProcessedSeq`), then demonstrate live via `k6` reconnect results and browser DevTools Offline -> Online toggle.
2. **"How do you prevent AI from inventing statistics?"**
   - Show `apps/api/src/modules/ai/ask-match.service.ts` (predefined parameterized read-only SQL/Prisma query handlers, numeric grounding check, exact refusal string) and demo a live stat question followed by an unsupported/prompt-injection question.
3. **"What breaks first at 100,000 fans?"**
   - Walk through [02-system-design.md](./02-system-design.md) Section 7: single-node WS FD/event-loop saturation & `~267 Mbps` outbound bandwidth (`100k / 3 * 1 KB`), reconnect thundering herd on PostgreSQL, Redis Pub/Sub throughput, leaderboard/chat spikes, and `/ask` LLM fan-out — pointing to the working multi-instance `api-1`/`api-2` + Redis Pub/Sub demo as Stage 2 already implemented.
