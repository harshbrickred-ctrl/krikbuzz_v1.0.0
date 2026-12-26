# Krikbuzz Live

A real-time, AI-powered live cricket match platform engineered with **zero-gap WebSocket reconnect replay**, **persist-before-broadcast transactional outbox**, **pure domain scoring**, **SQL-grounded Ask the Match**, **fail-closed AI chat moderation**, **over-by-over predictions**, and **horizontal multi-instance Redis Pub/Sub scaling**.

---

## Architecture Overview

```mermaid
flowchart LR
    Fans["Fans / Browser / k6"] --> Nginx["Nginx (:80)<br/>least_conn + /ws Upgrade"]
    Nginx -->|"/* "| Web["Next.js 15 App Router<br/>apps/web (:3000) + PWA"]
    Nginx -->|"/api/* & /ws"| Api1["NestJS API Node 1<br/>apps/api (:4000)"]
    Nginx -->|"/api/* & /ws"| Api2["NestJS API Node 2<br/>apps/api (:4000)"]
    Api1 <--> Redis["Redis 7<br/>Pub/Sub · Lua Rate Limit · Cache"]
    Api2 <--> Redis
    Worker["Background Worker<br/>Simulator · Outbox · AI Commentary ·<br/>Prediction Scorer · Innings Summary"] --> PG["PostgreSQL 16<br/>Prisma + Row Locks + Unique Constraints"]
    Worker -->|"PUBLISH match:<id>:events"| Redis
    Api1 --> PG
    Api2 --> PG
```

### Key Engineering Invariants
1. **Persist Before Broadcast (Transactional Outbox)**: Every delivery commits `Ball`, updated `MatchInnings`, monotonic `Match.lastSeq` (under `SELECT ... FOR UPDATE`), and `OutboxEvent` inside a single PostgreSQL transaction before publishing to Redis/WebSockets.
2. **Zero-Gap Native WebSocket Replay**: `WS /ws?matchId=:id&since=:seq` authenticates JWT strictly, subscribes and buffers live Redis events **before** reading PostgreSQL `seq > since`, emits `replay_complete`, and drains deduplicated live events in strict ascending `seq` order.
3. **Pure Cricket Domain Engine (`@krikbuzz/cricket-engine`)**: Zero framework/DB dependencies. Handles legal deliveries, wides, no-balls (never incrementing `legalBalls`), byes/leg-byes, wickets, strike & bowler rotation, `CRR = 0` when `legalBalls === 0`, and `10 / 3 / 0` prediction scoring.
4. **Non-Blocking Async AI Commentary**: Never blocks ball persistence or WebSocket delivery; runs in `apps/worker` with 3 retries and deterministic cricket commentary fallback.
5. **SQL-First, LLM-Second Ask the Match**: Parameterized read-only Prisma/SQL templates ground all answers; unsupported intents, missing data, or prompt injections return `"I don't have enough match data to answer that question accurately."`.
6. **Fail-Closed Chat Moderation & Distributed Rate Limiting**: Redis Lua sliding window enforces `5 messages / 10s` (`429` + `Retry-After`) across all API nodes; synchronous AI moderation rejects abusive content (`422`) and fails closed (`503`) on provider timeout/outage without writing or broadcasting.

---

## Monorepo Layout

```text
Krikbuzz/
├── apps/
│   ├── api/                 # NestJS 11 REST API + Native WebSocket (/ws) + Admin Metrics
│   ├── worker/              # T20 Simulator, Outbox Publisher, AI Commentary, Prediction Scorer, Innings Summary
│   └── web/                 # Next.js 15 App Router Match Centre, Admin Dashboard & Offline PWA
├── packages/
│   ├── cricket-engine/      # Pure TypeScript cricket rules, scoring & prediction engine
│   ├── ai-provider/         # Pluggable AiProvider (Groq default, Gemini, deterministic Mock)
│   ├── shared-types/        # Canonical REST & WebSocket DTO types
│   ├── api-contracts/       # Endpoint constants, error codes & Redis channel helpers
│   └── validation/          # Zod schemas for env, auth, chat, predictions & Ask the Match
├── prisma/                  # PostgreSQL schema, migrations & deterministic seed
├── infrastructure/
│   ├── docker/              # Multi-stage Dockerfiles (api, worker, web)
│   └── nginx/               # Nginx least_conn + HTTP/1.1 WebSocket upgrade proxy
├── tests/
│   ├── integration/         # Auth, Matches, Simulator/Outbox, Predictions, Chat, AI, Metrics
│   ├── e2e/                 # Zero-gap WS replay & Multi-instance Redis Pub/Sub E2E
│   └── load/                # k6 & Node 50-client WS load + chaos reconnect harness
└── docs/                    # Authoritative engineering blueprint suite (01-srs .. 09-plan)
```

---

## Quick Start (Local Development)

### Prerequisites
- Node.js `>= 20`
- `pnpm@9.15.0` (`corepack enable && corepack prepare pnpm@9.15.0 --activate`)
- Docker Desktop (for PostgreSQL 16 and Redis 7)

### 1. Start PostgreSQL & Redis
```bash
cp .env.example .env
# Optional: set GROQ_API_KEY in .env (or set AI_PROVIDER=mock for offline deterministic AI)
docker compose up -d
```

### 2. Install Dependencies, Migrate & Seed
```bash
pnpm install
pnpm prisma:generate
pnpm prisma:migrate:deploy
pnpm db:seed
```

Seeded demo accounts:
- **Admin**: `admin@krikbuzz.live` / `Admin@12345`
- **Fan**: `fan@krikbuzz.live` / `Fan@12345`

### 3. Run API, Worker & Web
```bash
pnpm dev
```
- **Web App**: `http://localhost:3000` (Match Centre: `http://localhost:3000/matches/demo`, Admin: `http://localhost:3000/admin`)
- **REST API**: `http://localhost:4000/api/health`
- **Native WebSocket**: `ws://localhost:4000/ws?matchId=demo&since=0`

---

## Multi-Instance Production Stack (`--profile scale`)

Launch the full horizontally scaled stack behind Nginx (`nginx` -> `api-1` + `api-2` + `web`, plus `worker`, `postgres`, `redis`, and one-shot `migrate`):

```bash
docker compose --profile scale up --build -d
```
- Access the unified platform through Nginx on **`http://localhost`** (or override with `NGINX_PORT=8080`).
- REST requests (`/api/*`) and Native WebSocket upgrades (`/ws`) are load-balanced across `api-1` and `api-2` via `least_conn`, while `worker` publishes live balls/commentary/scores over Redis Pub/Sub to both nodes.
- Tear down scale services cleanly:
  ```bash
  docker compose --profile scale down
  ```

---

## REST & WebSocket Contract Summary

| Method / Protocol | Endpoint | Auth | Purpose |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/health` | Public | Liveness & DB/Redis dependency check + `instanceId` |
| `POST` | `/api/auth/signup` | Public | Register fan (`Role.FAN` always enforced server-side) |
| `POST` | `/api/auth/login` | Public | Issue HS256 JWT (`role: "fan" \| "admin"`) |
| `GET` | `/api/auth/me` | JWT | Current authenticated user profile |
| `GET` | `/api/matches` | Public | List seeded matches (e.g. `demo` — India vs. Australia T20) |
| `GET` | `/api/matches/:id` | Public | Full match state, innings scoreboard, batting/bowling cards & AI innings summaries |
| `GET` | `/api/matches/:id/balls?since=:seq` | Public | Ordered ball replay (`seq > since`, never silently truncated) |
| `POST` | `/api/matches/:id/simulate` | Admin | `start`, `stop`, `reset`, `status` T20 ball simulator controls |
| `GET` / `POST` | `/api/matches/:id/predictions` | Public / JWT | Submit/view over run-bucket predictions (`0-5`, `6-10`, `11+`), locked on first delivery |
| `GET` | `/api/matches/:id/leaderboard` | Public | Ranked prediction leaderboard (`10` exact / `3` adjacent / `0` miss) |
| `GET` / `POST` | `/api/matches/:id/chat` | Public / JWT | Live match chat (`5 msgs / 10s` Redis Lua + fail-closed AI moderation) |
| `POST` | `/api/matches/:id/ask` | JWT | SQL-grounded natural-language `Ask the Match` Q&A |
| `GET` | `/api/metrics` | Admin | Realtime WS counters, delivery latency percentiles, moderation & pipeline backlog metrics |
| `WS` | `/ws?matchId=:id&since=:seq` | JWT | Zero-gap replay + live `ball`, `commentary`, `chat_message`, `prediction_result`, `innings_summary` |

---

## Testing & Verification Commands

```bash
pnpm typecheck            # TypeScript strict check across all 8 workspace packages
pnpm lint                 # Workspace lint checks
pnpm test                 # Unit tests (Cricket Engine Golden Vectors + API + Web)
pnpm test:integration     # Integration tests (Auth, Matches, Simulator, Predictions, Chat, AI, Metrics)
pnpm test:e2e             # Zero-gap WS replay E2E + Multi-instance api-1/api-2 Redis Pub/Sub E2E
pnpm build                # Full production build (packages + api + worker + web)
```

### Verified 50-Client Realtime Load & Chaos Reconnect Benchmark
Recorded from `tests/load/results/latest-summary.json` (`50` concurrent WebSocket fans, `10` mid-stream chaos-disconnect VUs sleeping `7s` and replaying via `since=<lastProcessedSeq>`, `45s` run at `1500ms` ball cadence):

| Metric | Target SLA | Measured Result | Status |
| :--- | :--- | :--- | :--- |
| Live Ball Delivery Latency (`p50`) | — | **`30.0 ms`** | Pass |
| Live Ball Delivery Latency (`p95`) | `< 500 ms` | **`182.0 ms`** | Pass |
| Live Ball Delivery Latency (`p99`) | `< 1000 ms` | **`216.9 ms`** | Pass |
| Live Ball Delivery Latency (`max`) | `< 1500 ms` | **`220.0 ms`** | Pass |
| Live / Replayed Balls Verified | All ordered | **`1,407` live + `43` replayed** | Pass |
| Sequence Gaps / Out-of-Order / Duplicates | `0` | **`0` / `0` / `0`** | Pass |
| WS Connect Failures / Missing Replays | `0` | **`0` / `0`** | Pass |

Run the load harness yourself (with `apps/api` and `apps/worker` running):
```bash
# With k6 installed:
k6 run tests/load/ws-50-clients.js

# Or with the zero-dependency Node runner:
npx tsx tests/load/run-50-clients-node.ts
```

---

## Scaling to 100,000 Concurrent Fans (Bottleneck Analysis)

1. **WebSocket Connection Fan-Out**: Single Node.js `ws` instance comfortably handles `15k–25k` concurrent sockets; horizontal scaling via `5–8` stateless `apps/api` nodes behind L4/Nginx load balancer + Redis Pub/Sub (or Redis Cluster / NATS JetStream for >100k fan-out) distributes TCP file descriptors and memory linearly.
2. **Reconnect Replay Thundering Herd**: When thousands of mobile fans reconnect simultaneously after a stadium signal drop, PostgreSQL `GET seq > since` queries are protected by a Redis ZSET hot-replay cache (`match:<id>:balls` keyed by `seq`) with PostgreSQL read-replica fallback and jittered client backoff.
3. **Database Write Contention**: Per-match `SELECT ... FOR UPDATE` serializes only ball writes for one match (~0.5 writes/sec), while high-volume prediction/chat writes scale independently via connection pooling (`PgBouncer`), partitioned `balls`/`chat_messages` tables, and batched `INSERT ... ON CONFLICT DO NOTHING` scoring.
4. **LLM Cost & Latency Isolation**: Commentary and innings summaries execute asynchronously in worker queues with deterministic fallback; chat moderation runs on fast 8B models with circuit-breaking and fail-closed safety (`503`); `Ask the Match` caches frequent read-only SQL templates in Redis.

See [docs/02-system-design.md](./docs/02-system-design.md) for the complete architecture deep-dive.

---

## Evaluator Walkthrough (2-Minute Demo Script)

1. **Start Stack**: Run `docker compose --profile scale up --build -d` (or local `pnpm dev`).
2. **Admin Simulation**: Log in at `/login` as `admin@krikbuzz.live` / `Admin@12345`, open `/admin`, set cadence to `1500ms`, click **Start** on `demo`, and inspect live `GET /api/metrics`.
3. **Live Match Centre**: Open `/matches/demo` in a second browser window as `fan@krikbuzz.live` / `Fan@12345` — watch real-time scoreboard, ball timeline, and async AI commentary arrive without page refresh.
4. **Zero-Gap Reconnect**: Toggle browser offline for 8 seconds, then back online — observe offline PWA snapshot banner followed by seamless `?since=<lastProcessedSeq>` catch-up with zero skipped balls.
5. **Predictions, Chat & Ask the Match**: Lock an over bucket prediction (`0-5`, `6-10`, `11+`), test chat moderation (try abusive message -> `422` rejected, 6 rapid messages -> `429` rate-limited), and ask `"What is the current run rate?"` vs `"Who won the 1999 World Cup?"` (refusal guard).
