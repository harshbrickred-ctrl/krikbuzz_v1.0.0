# 02 — System Design & Realtime Architecture

**Project**: Krikbuzz Live  
**Document Status**: Authoritative Baseline v1.0  
**Related Specs**: [01-srs.md](./01-srs.md) · [03-cricket-domain.md](./03-cricket-domain.md) · [04-database-design.md](./04-database-design.md) · [05-api-and-ws-contract.md](./05-api-and-ws-contract.md) · [08-testing-and-devops.md](./08-testing-and-devops.md)

---

## 1. Architectural Style & Topology

Krikbuzz Live uses a **Modular Monolith (`apps/api`) + Dedicated Background Worker (`apps/worker`)** topology inside a `pnpm` + Turborepo monorepo. This enforces clean domain boundaries and horizontal WebSocket scalability without introducing premature distributed-systems overhead (e.g., Kafka or microservices).

```mermaid
flowchart TB
    subgraph clients [Clients]
        Web["Next.js Web / PWA (apps/web)"]
        Load["k6 / Automated Evaluator"]
    end

    subgraph edge [Edge / Reverse Proxy]
        Nginx["Nginx (HTTP + WS Upgrade Proxy)"]
    end

    subgraph apiCluster [Stateless API + WS Cluster]
        Api1["NestJS API + Native WS Instance 1 (apps/api)"]
        Api2["NestJS API + Native WS Instance 2 (apps/api)"]
    end

    subgraph workers [Background Worker Process (apps/worker)]
        Sim["Ball Simulator Worker"]
        Outbox["Transactional Outbox Publisher"]
        Comm["AI Commentary Worker"]
        Scorer["Prediction Scorer"]
        Summary["Innings Summary Worker"]
    end

    subgraph data [Data & Messaging]
        PG["PostgreSQL (Source of Truth + Outbox)"]
        Redis["Redis (Pub/Sub + Rate Limit + Cache)"]
    end

    subgraph external [External AI]
        Groq["Groq API (Pluggable AiProvider)"]
    end

    Web --> Nginx
    Load --> Nginx
    Nginx --> Api1
    Nginx --> Api2

    Api1 --> PG
    Api2 --> PG
    Api1 <--> Redis
    Api2 <--> Redis
    Api1 --> Groq
    Api2 --> Groq

    Sim --> PG
    Outbox --> PG
    Outbox --> Redis
    Comm --> PG
    Comm --> Groq
    Scorer --> PG
    Summary --> PG
    Summary --> Groq
```

### Why Separate `apps/api` and `apps/worker`?
1. **Event-loop isolation**: Ball simulation loops, outbox polling, and LLM commentary retries never compete with HTTP request handling or WebSocket fan-out on the API event loop.
2. **Safe horizontal scaling**: You can scale `apps/api` to `N` instances behind Nginx for WebSocket connections while running **exactly one** Ball Simulator coordinator (protected by a PostgreSQL advisory lock or Redis lease lock) so deliveries are never double-generated.
3. **Fault containment**: Worker crashes or AI provider slowdowns never drop active fan WebSocket connections.

---

## 2. Canonical Monorepo Structure

```text
krikbuzz-live/
├── AGENTS.md                         # AI operating manual & invariant rules
├── package.json                      # pnpm workspace root scripts
├── pnpm-workspace.yaml
├── turbo.json
├── docker-compose.yml                # Single-instance + multi-instance profiles
├── .env.example
├── docs/                             # Engineering blueprint suite (01..09)
├── prisma/
│   ├── schema.prisma                 # Canonical PostgreSQL schema
│   ├── migrations/
│   └── seed.ts                       # Admin user + demo match + 22 players
├── packages/
│   ├── cricket-engine/               # Pure TypeScript cricket & prediction domain
│   │   └── src/
│   │       ├── scoring.ts            # Runs, legal balls, overs, CRR, scorecards
│   │       ├── transitions.ts        # Strike rotation, over/innings completion
│   │       ├── predictions.ts        # Bucket mapping & 10/3/0 scoring
│   │       ├── simulator.ts          # Delivery outcome generator
│   │       └── index.ts
│   ├── shared-types/                 # Shared DTOs, enums, WS event envelopes
│   ├── validation/                   # Shared Zod request/env validators
│   └── api-contracts/                # Typed endpoint paths & error code constants
├── apps/
│   ├── api/                          # NestJS modular monolith + Native WS
│   │   └── src/
│   │       ├── main.ts               # WsAdapter registration, global pipes/filters
│   │       ├── app.module.ts
│   │       ├── common/               # Guards, decorators, pino logger, metrics
│   │       ├── database/             # PrismaService, RedisService
│   │       └── modules/
│   │           ├── health/           # GET /api/health
│   │           ├── auth/             # Signup, login, Argon2id, JWT, RBAC guards
│   │           ├── matches/          # Match lookup (slug/UUID), simulate trigger
│   │           ├── balls/            # Ball history (?since=), state snapshot
│   │           ├── predictions/      # Prediction submission, lock enforcement
│   │           ├── leaderboard/      # DB-derived leaderboard + Redis short cache
│   │           ├── chat/             # Sliding-window rate limit + AI moderation
│   │           ├── ai/               # AiProvider (Groq/Gemini/Mock), Ask the Match
│   │           └── realtime/         # Native WS gateway, MatchHub, ReplayService
│   ├── worker/                       # Standalone background workers
│   │   └── src/
│   │       ├── main.ts
│   │       ├── simulator/            # Continuous demo match loop + Redis control listener
│   │       ├── outbox/               # Transactional outbox poller -> Redis Pub/Sub
│   │       ├── commentary/           # Async commentary worker + deterministic fallback
│   │       ├── prediction-scorer/    # Over-complete / innings-end idempotent scorer
│   │       └── summary/              # G2 verified-stats innings summary worker
│   └── web/                          # Next.js 15 App Router mobile-first frontend
│       ├── app/                      # Routes: /, /login, /signup, /matches/[id], /admin
│       ├── components/               # Shared UI primitives, skeletons, banners
│       ├── features/                 # auth, matches, scoreboard, predictions, leaderboard, chat, ask-match
│       ├── hooks/                    # useMatchWebSocket, useOfflineScorecard
│       ├── lib/                      # API client, WS client, IndexedDB cache
│       └── public/                   # PWA manifest.json, sw.js, icons
├── infrastructure/
│   ├── docker/                       # Dockerfiles for api, worker, web
│   ├── nginx/                        # nginx.conf (HTTP + /ws upgrade + upstream lb)
│   └── scripts/                      # Wait-for-db, multi-instance smoke scripts
└── tests/
    ├── integration/                  # Supertest API & contract suites
    ├── e2e/                          # WebSocket replay & multi-instance tests
    └── load/                         # k6 50-client realtime latency & replay test
```

---

## 3. Complete Ball-Processing Lifecycle (Persist Before Broadcast)

**Invariant**: No ball event is ever broadcast to fans before PostgreSQL commits the ball, updated innings score, and outbox row in one atomic transaction.

```mermaid
sequenceDiagram
    participant Sim as BallSimulator
    participant PG as PostgreSQL
    participant Outbox as OutboxPublisher
    participant Redis as RedisPubSub
    participant Hub as ApiWsHub
    participant Fan as ConnectedFans
    participant Comm as CommentaryWorker
    participant Scorer as PredictionScorer

    Sim->>PG: BEGIN TRANSACTION
    Sim->>PG: SELECT * FROM matches WHERE id=? FOR UPDATE
    Sim->>Sim: Validate delivery via @krikbuzz/cricket-engine
    Sim->>PG: Increment matches.last_seq, INSERT balls, UPDATE match_innings
    Sim->>PG: INSERT commentaries (status=PENDING)
    Sim->>PG: INSERT outbox_events (type=BALL_CREATED, seq=N, payload)
    Sim->>PG: COMMIT
    Outbox->>PG: Poll PENDING outbox_events ORDER BY id ASC FOR UPDATE SKIP LOCKED
    Outbox->>Redis: PUBLISH match:<slug>:events (ball event)
    Outbox->>PG: UPDATE outbox_events SET status=PUBLISHED
    Redis-->>Hub: Message delivered to all API instances
    Hub-->>Fan: Send JSON ball frame (target < 1s from commit)
    Comm->>PG: Claim PENDING commentaries -> call Groq (or fallback) -> persist + outbox
    Note over Sim,Scorer: If over completed (6 legal balls) or innings ended:
    Scorer->>PG: Score predictions idempotently + emit LEADERBOARD_UPDATED outbox
```

### Outbox Latency Budget
To stay well below the `< 1000ms` p99 requirement:
- The `OutboxPublisher` listens on PostgreSQL `LISTEN krikbuzz_outbox` (triggered by a lightweight `NOTIFY krikbuzz_outbox` inside the transaction) **plus** a `100ms` safety fallback poll interval.
- Typical time from `COMMIT` -> `NOTIFY` -> `Redis PUBLISH` -> `WS send`: **10–40ms** locally.
- Every `outbox_events` row carries `created_at` and the `ball` payload carries `timestamp` (UTC ISO-8601 generated right before commit) so `k6` accurately measures end-to-end persistence-to-receipt latency.

### Simulator Control Coordination (`POST /api/matches/:id/simulate`)
- When an Admin calls `POST /api/matches/:id/simulate`, `apps/api` updates `matches.simulation_active` (and `simulation_interval_ms`) in PostgreSQL and publishes a control signal on Redis channel `control:simulator`.
- `apps/worker`'s `SimulatorCoordinator` acquires a PostgreSQL session advisory lock (`pg_try_advisory_lock(hashtext('sim:' || match.id))`) per active match, ensuring **at most one** simulator loop runs per match even if multiple worker replicas are deployed.
- For `action: "reset"` on `demo`, the worker halts the loop, clears match balls/innings/predictions/results/commentaries/summaries in a transaction, resets `last_seq = 0`, re-initializes Innings 1, and optionally restarts if `start` was requested.

---

## 4. Native WebSocket Hub & Zero-Gap Reconnect Replay

### Protocol Choice: Native WebSockets (`@nestjs/platform-ws`)
- Mounted on path `/ws` via NestJS `WsAdapter` (backed by the `ws` library).
- Standard RFC 6455 WebSocket connections connect directly to:
  ```text
  ws://<host>/ws?matchId=demo&since=125&token=<jwt>
  ```
  or with HTTP upgrade header:
  ```text
  Authorization: Bearer <jwt>
  ```
- **Strict JWT Verification**: Performed during connection setup before registering the client in any match room. Invalid/missing JWT immediately rejects the upgrade with HTTP `401` (or closes socket with `1008 Policy Violation` and `{ type: "error", code: "UNAUTHORIZED" }`).

### Zero-Gap Reconnect Algorithm (Subscribe-Buffer-Replay-Drain)
Without buffering live events *before* executing the historical DB query, any ball committed between the DB read and subscription registration is permanently lost.

```mermaid
sequenceDiagram
    participant Fan as FanClient
    participant Hub as ApiWsHub
    participant PG as PostgreSQL
    participant Redis as RedisPubSub

    Fan->>Hub: WS Connect /ws?matchId=demo&since=102 (+ JWT)
    Hub->>Hub: Verify JWT + resolve match slug/UUID
    Hub->>Hub: Register client in state = REPLAYING with liveBuffer = []
    Redis-->>Hub: Live ball seq=106 arrives during replay
    Hub->>Hub: Append seq=106 to client.liveBuffer (do NOT send yet)
    Hub->>PG: SELECT balls + commentary WHERE match_id=? AND seq > 102 ORDER BY seq ASC
    PG-->>Hub: Rows seq=103, 104, 105
    Hub-->>Fan: Send ball 103, 104, 105
    Hub-->>Fan: Send replay_complete (lastReplayedSeq=105)
    Hub->>Hub: Drain liveBuffer where event.seq > 105 -> Send ball 106
    Hub->>Hub: Transition client.state = LIVE
    Redis-->>Hub: Live ball seq=107 arrives
    Hub-->>Fan: Send ball 107 directly
```

### Concrete Client Connection State Machine (TypeScript Blueprint)
```ts
type ClientState = 'REPLAYING' | 'LIVE' | 'CLOSED';

interface ManagedSocket {
  id: string;
  userId: string;
  matchId: string;       // Canonical UUID
  matchSlug: string;
  socket: WebSocket;
  state: ClientState;
  lastSentSeq: number;
  liveBuffer: WsServerEvent[];
  isAlive: boolean;      // For 30s heartbeat ping/pong
}
```
1. **Register early**: Add `ManagedSocket` to `matchRooms.get(matchId)` with `state = 'REPLAYING'` and `lastSentSeq = since` **before** awaiting the PostgreSQL query.
2. **Buffer during replay**: While `client.state === 'REPLAYING'`, incoming Redis broadcasts for `matchId` are pushed onto `client.liveBuffer` (capped at e.g. `2000` events to protect memory; if overflowed, close with `1013 Try Again Later` so client reconnects cleanly).
3. **Stream historical balls**: Query `balls` (`seq > since`, `ORDER BY seq ASC`) joined with `commentaries` and stream each `ball` event; update `client.lastSentSeq = ball.seq`.
4. **Emit `replay_complete`**: Send `{ type: 'replay_complete', matchId: matchSlug, lastReplayedSeq: client.lastSentSeq, replayedCount, timestamp }`.
5. **Drain & deduplicate**: Sort/iterate `client.liveBuffer`:
   - For `ball` events: skip if `event.seq <= client.lastSentSeq`; otherwise send and update `client.lastSentSeq = event.seq`.
   - For non-ball events (`commentary_update`, `chat_message`, `leaderboard_update`, `innings_summary`): forward in arrival order.
   - Clear `client.liveBuffer = []` and set `client.state = 'LIVE'`.
6. **Heartbeat**: Every `30s`, send WS protocol `ping`; terminate dead sockets that miss 2 consecutive `pong` frames to free file descriptors.

---

## 5. Multi-Instance Scaling via Redis Pub/Sub (G1)

### Channel Naming Convention
- `match:<matchId>:events` — carries JSON-serialized `WsServerEvent` envelopes (`ball`, `commentary_update`, `chat_message`, `leaderboard_update`, `innings_summary`).
- `control:simulator` — carries `{ matchId, action, intervalMs }` commands from API to Worker.

### Connection Lifecycle
- Each `apps/api` instance maintains **two** dedicated `ioredis` clients:
  1. `redisPub` (commands, rate limiting, leaderboard cache, publishing chat messages).
  2. `redisSub` (dedicated subscriber connection; dynamically `SUBSCRIBE`s to `match:<matchId>:events` when the first local socket joins a match and `UNSUBSCRIBE`s when the last local socket leaves).
- **Important Durability Caveat**: Redis Pub/Sub is fire-and-forget. If an API instance temporarily loses its Redis connection, on `redisSub` reconnect it closes affected local sockets with code `1012 Service Restart`, triggering client exponential-backoff reconnect with `?since=<lastProcessedSeq>` so PostgreSQL replay heals any missed balls with zero data loss.

### Distributed Rate Limiting (Chat — M5)
Implemented via an atomic Redis Lua sliding-window script (`ZREMRANGEBYSCORE` + `ZCARD` + conditional `ZADD` + `PEXPIRE`):
- Key: `ratelimit:chat:<userId>`
- Window: `10,000 ms`
- Limit: `5` messages
- Returns `{ allowed: boolean, remaining: number, retryAfterMs: number }` atomically across all API instances.

---

## 6. Observability & Metrics

All services log structured JSON via `pino` with `service`, `instanceId`, `requestId`, `matchId`, and `seq`.

Exposed via `GET /api/metrics` (Admin-protected) and internal log summaries:
- `ws_active_connections{match}` — current open sockets per match
- `ws_disconnections_total{reason}` — disconnects by close code
- `ws_replay_requests_total` & `ws_replay_events_sent_total` — reconnect replay volume
- `ball_generation_total` & `ball_tx_duration_ms` — simulator DB transaction latency
- `ball_broadcast_latency_ms` — histogram of `publish_ts - ball_commit_ts`
- `sequence_gaps_detected_total` — invariant monitor (must always be `0`)
- `redis_publish_failures_total` — Redis transport errors
- `ai_provider_latency_ms{task}` — latency split by `commentary`, `moderation`, `ask`, `summary`
- `commentary_queue_backlog` — count of `PENDING`/`PROCESSING` commentary rows
- `chat_moderation_total{outcome}` — counts of `approved`, `rejected`, `unavailable`

---

## 7. Scalability Analysis: What Breaks First at 100,000 Concurrent Fans?

100,000 concurrent fans do **not** generate 100,000 DB queries/sec if reads are decoupled from broadcasts—every fan receives the *same* persisted ball pushed from memory via WebSockets.

### Back-of-the-Envelope Outbound Bandwidth
- **Fans**: `100,000`
- **Cadence**: `1` ball every `3 seconds` (`0.333` balls/sec)
- **Ball Payload Size**: `~1 KB` uncompressed JSON
- **Fan-out Rate**: `100,000 / 3 ≈ 33,333` WS frames/sec
- **Outbound Bandwidth**: `33,333 KB/s ≈ 33.3 MB/s ≈ 267 Mbps` (before TCP/TLS framing, commentary updates, and chat fan-out—real peak ~`450–600 Mbps`).

### Failure Order & Concrete Mitigations

| Order | Component | What Breaks First | Mitigation Strategy |
| :--- | :--- | :--- | :--- |
| **1st** | **Single WS Node OS & Event Loop** | Ephemeral port/FD limits (`ulimit -n`), ~`10k–25k` concurrent TLS/WS sockets saturate a single Node.js event loop and NIC. | Scale horizontally to `10–20` stateless `apps/api` WS instances behind L4/Nginx load balancers (`~5k–10k` sockets/node), pre-serialize JSON once per broadcast (`Buffer.from(json)`) instead of `JSON.stringify` per socket, enable selective `perMessageDeflate` or compact payloads. |
| **2nd** | **Reconnect Thundering Herd on PostgreSQL** | If a regional ISP drops 20,000 fans simultaneously, all 20,000 reconnect at once hitting `SELECT * FROM balls WHERE seq > since`. | Client jittered exponential backoff; cache the latest `N` serialized balls (e.g., entire match ball log of `~260` rows = `< 300 KB`) in Redis Sorted Set (`ZRANGEBYSCORE match:<id>:balls (since +inf`) with PostgreSQL fallback; PgBouncer connection pooling + read replicas. |
| **3rd** | **Redis Pub/Sub Single-Core Saturation** | Single Redis instance fanning out high-frequency chat + balls to dozens of WS nodes. | Separate Redis clusters/instances for Pub/Sub vs. rate-limiting/cache; shard channels by match (`Redis Cluster` sharded pub/sub `SSUBSCRIBE`) or adopt NATS/Kafka for durable fan-out. |
| **4th** | **Leaderboard & Chat Spikes** | Repeated `GROUP BY` leaderboard reads after every over; bursts of chat messages hitting LLM moderation rate limits. | Cache match leaderboard in Redis invalidated only on `LEADERBOARD_UPDATED`; maintain incremental `leaderboard_snapshots` table; enforce strict chat rate limits + pre-filter obvious rule-based spam before LLM call. |
| **5th** | **AI Provider Rate Limits** | 100k fans hammering `POST /api/matches/:id/ask` simultaneously. | Per-user rate limit on `/ask`; cache normalized intent+matchSeq responses in Redis (`ask:<matchId>:<intent>:<lastSeq>`) so 5,000 fans asking "Who is the top scorer?" after ball 126 trigger **one** DB query and **one** LLM call! |

### Three-Stage Scaling Roadmap
- **Stage 1 (Core Correctness)**: 1 `apps/api`, 1 `apps/worker`, 1 PostgreSQL, 1 Redis. Proves strict ordering, replay, and 50-client `< 1s` target.
- **Stage 2 (G1 Distributed Proof — Included in Repo)**: 2+ `apps/api` instances behind Nginx, shared Redis Pub/Sub + distributed Lua rate limiter, PgBouncer-ready Prisma pool, verified by cross-instance broadcast test.
- **Stage 3 (100k-Fan Production Blueprint)**: Auto-scaled WS edge fleet, Redis ZSET hot-replay cache, PostgreSQL read replicas, sharded Pub/Sub or Kafka/NATS, and sequence-keyed `/ask` response caching.
