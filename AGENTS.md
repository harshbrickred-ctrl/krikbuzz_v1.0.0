# AGENTS.md — Krikbuzz Live AI Operating Manual

This repository is built using an **engineering-spec-first, AI-assisted workflow**. Every AI coding assistant and human engineer working in this repo **MUST** treat this file and the `docs/` blueprint suite as the single source of truth. Never invent conflicting schemas, endpoint names, or domain rules.

---

## 1. Authoritative Documentation Index

Before modifying or creating any code, read the governing document(s) for your subsystem:

| Document | Governing Scope |
| :--- | :--- |
| [docs/01-srs.md](./docs/01-srs.md) | Functional requirements (M1–M7, G1–G2, Bonus), NFR SLAs, formal ambiguity resolutions, and the 35-item rubric tracker. |
| [docs/02-system-design.md](./docs/02-system-design.md) | Monorepo layout, NestJS + Worker topology, transactional outbox, Native WS zero-gap replay algorithm, Redis Pub/Sub scaling, observability, and 100k-fan analysis. |
| [docs/03-cricket-domain.md](./docs/03-cricket-domain.md) | Pure `@krikbuzz/cricket-engine` TypeScript API, delivery/extras accounting matrix, strike/bowler rotation, simulator rules, prediction state machine, and 6 Golden Unit Test Vectors. |
| [docs/04-database-design.md](./docs/04-database-design.md) | Mermaid ERD, copy-ready `prisma/schema.prisma`, database-level `UNIQUE` constraints & indexes, `SELECT ... FOR UPDATE` locking protocol, and deterministic seed plan. |
| [docs/05-api-and-ws-contract.md](./docs/05-api-and-ws-contract.md) | Exact REST request/response JSON schemas, HTTP status codes, error envelopes, and Native WebSocket `WS /ws?matchId=:id&since=:seq` handshake & event envelopes. |
| [docs/06-ai-architecture.md](./docs/06-ai-architecture.md) | Pluggable `AiProvider` (Groq default), async ball commentary + deterministic fallback, SQL-first `Ask the Match` predefined queries, fail-closed moderation (`422`/`503`), and G2 innings summary. |
| [docs/07-frontend-ux-spec.md](./docs/07-frontend-ux-spec.md) | Next.js App Router routes, mobile-first Match Centre UX, `useMatchWebSocket` (`lastProcessedSeq`), accessibility, and Bonus PWA offline scorecard. |
| [docs/08-testing-and-devops.md](./docs/08-testing-and-devops.md) | Unit/integration/E2E test matrices, `k6` 50-client `< 1s` load & replay test, Docker Compose + Nginx multi-instance setup, `.env.example`, and GitHub Actions CI. |
| [docs/09-implementation-plan.md](./docs/09-implementation-plan.md) | Dependency-ordered Phases 0–9 atomic task list, verification gates, checkpoint commits, and evaluator walkthrough prep. |
| [docs/12-live-deployment.md](./docs/12-live-deployment.md) | Live tester deploy: Vercel frontend + Railway API/Worker/Postgres/Redis, env tables, CORS, migrate/seed, and smoke checklist. |

---

## 2. Non-Negotiable Engineering Invariants

Violating any invariant below is a **critical defect** and must be rejected in code review:

1. **Persist Before Broadcast (Outbox Pattern)**: Never emit a ball event to Redis or WebSockets before PostgreSQL commits the `Ball`, updated `MatchInnings`, `Match.lastSeq`, and `OutboxEvent` inside one atomic transaction.
2. **Monotonic Per-Match Sequence (`seq`)**: Allocated exclusively under `SELECT ... FOR UPDATE` on `matches`. **NEVER** reset `seq` when transitioning from Innings 1 to Innings 2.
3. **Zero-Gap WebSocket Reconnect Replay**: On `WS /ws?matchId=:id&since=:seq`, use **Native WebSockets (`ws`)** (not Socket.IO), enforce **strict JWT auth** (`Authorization: Bearer <token>` or `?token=<jwt>`), register and buffer live events **before** querying PostgreSQL `seq > since`, send `replay_complete`, then drain buffered events deduplicated by `lastSentSeq`.
4. **Pure Cricket Domain Engine**: All scoring, extras, overs, CRR, strike rotation, and prediction points (`10/3/0`) live in `packages/cricket-engine` with zero NestJS/Prisma/Redis imports. Wides and no-balls **never** increment `legalBalls` or complete an over; `CRR` returns `0` when `legalBalls === 0`.
5. **Strict Server-Side RBAC**: `POST /api/auth/signup` **must** strip/ignore any client-supplied `role` and always assign `Role.FAN`. Admin endpoints (`POST /api/matches/:id/simulate`, `GET /api/metrics`) enforce `JwtAuthGuard` + `RolesGuard(@Roles(Role.ADMIN))`.
6. **Database-Enforced Uniqueness & Locking**:
   - `UNIQUE (match_id, seq)` on `balls`
   - `UNIQUE (user_id, match_id, innings, over_number)` on `predictions`
   - `UNIQUE (prediction_id)` on `prediction_results` (scored idempotently via `ON CONFLICT DO NOTHING`)
   - `UNIQUE (ball_id)` on `commentaries`
   - Predictions lock immediately upon the **first recorded delivery** of that over (including extras).
7. **Asynchronous, Non-Blocking Commentary**: Never await an LLM call inside the ball persistence or WebSocket broadcast path. Commentary runs in `apps/worker` with 3 retries and deterministic fallback.
8. **SQL-First, LLM-Second Ask the Match**: Never let an LLM generate or execute arbitrary SQL. Route to predefined, parameterized, read-only SQL/Prisma queries, verify numbers, and return `"I don't have enough match data to answer that question accurately."` for unsupported intents, missing data, or prompt injections.
9. **Fail-Closed Chat Moderation & Distributed Rate Limiting**: Enforce max `5 messages / 10 seconds` via Redis Lua sliding window (HTTP `429`), evaluate AI moderation synchronously before DB write/broadcast, reject violations with HTTP `422`, and fail closed (`503`) on provider timeout/outage without persisting or broadcasting.
10. **Contract Preservation & Slug/UUID Resolution**: Every `/api/matches/:id/...` and `WS /ws?matchId=:id` handler must resolve both `matches.slug` (`"demo"`) and UUID. `GET /api/matches/:id/balls?since=:seq` must support missing/`0` `since` and never silently truncate.
11. **No Optimistic Official Scoreboard Mutation**: Frontend may show pending UI for chat/prediction submission only; official runs/wickets/overs/balls update exclusively from server-authoritative events.

---

## 3. Monorepo & Coding Conventions

- **Package Manager**: `pnpm` with Turborepo (`pnpm-workspace.yaml`, `turbo.json`).
- **Stack**: TypeScript strict mode (`strict: true`, no unchecked `any`), NestJS 11 (`@nestjs/platform-ws`), Next.js 15 App Router + React 19 + Tailwind CSS, PostgreSQL 16 + Prisma, Redis 7 (`ioredis`), Argon2id, Zod (`packages/validation`), Groq default `AiProvider`.
- **JSON Field Conventions**:
  - Roles in JSON responses: lowercase `"fan"` | `"admin"`.
  - Prediction buckets in JSON: `"0-5"` | `"6-10"` | `"11+"`.
  - `overNumber`: 1-indexed (`1..20`); `oversDisplay`: `"${Math.floor(legalBalls / 6)}.${legalBalls % 6}"`.
- **Error Envelope**: Every REST error returns `{ statusCode, code, message, timestamp, path }` via the NestJS global exception filter.
- **Testing Discipline**: Use `AI_PROVIDER=mock` in CI/integration tests for determinism and speed; run live Groq smoke verification before release.

---

## 4. Phase Execution Rules for AI Agents

1. **Follow [docs/09-implementation-plan.md](./docs/09-implementation-plan.md) strictly from Phase 0 to Phase 9.**
2. **Never mark a phase complete** until its Verification Gate commands pass cleanly (`typecheck`, `lint`, unit/integration/E2E tests, and build).
3. **Update schemas via Prisma migrations** (`prisma/migrations/`), never manual ad-hoc SQL edits out of sync with `prisma/schema.prisma`.
4. **Keep secrets out of Git**: Only `.env.example` is committed; real keys (`GROQ_API_KEY`, `JWT_SECRET`, DB credentials) belong in `.env` (gitignored).
5. **Track acceptance progress** against `CHK-01..CHK-35` in [docs/01-srs.md](./docs/01-srs.md) as phases finish.
6. **Keep `Learning/` updated**: At the end of every completed Phase (0–9), append a concise summary to [Learning/05-phase-changelog.md](./Learning/05-phase-changelog.md) listing what was built, key files to show hackathon judges, and any tricky bugs or edge cases encountered.
