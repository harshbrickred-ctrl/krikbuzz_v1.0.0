# 03 — Hard Pain Points & How We Solved Them

These are the hardest engineering traps in Krikbuzz Live. Judges love asking about these because naive implementations silently break under concurrency, disconnects, or AI failures.

**Current status:** the original eight traps remain solved. Two later product constraints now sit beside them: guests must be able to watch without a JWT, and password reset must not leak account existence. The live tester still uses mock AI and has no reset-email sender.

---

### Pain Point 1: The Dual-Write Problem (Phantom or Lost Balls)
- **What goes wrong naively**: You save a ball to PostgreSQL, then call `ws.broadcast(ball)`. If the process crashes after DB commit (before broadcast) or if broadcast happens before DB commit and the DB fails, fans see inconsistent/unrecoverable scores.
- **Our solution**: **Transactional Outbox Pattern**. The `Ball`, updated `MatchInnings`, `Match.lastSeq`, and `OutboxEvent` are committed in **one PostgreSQL transaction**. `OutboxPublisher` reads committed outbox rows (`FOR UPDATE SKIP LOCKED`) and publishes to Redis. No fan ever sees an unpersisted ball.

### Pain Point 2: The Reconnect Race Condition (Gap Between Replay & Live)
- **What goes wrong naively**: Client reconnects with `since=102`. Server queries DB (`103, 104, 105`), sends them, and *then* subscribes the client to live events. If ball `106` happened while the DB query was in flight, the fan **permanently misses `106`**.
- **Our solution**: **Subscribe-Buffer-Replay-Drain**. We register the socket and buffer incoming live events into `client.liveBuffer` **before** querying PostgreSQL. After streaming `103..105` and sending `replay_complete`, we drain `liveBuffer` deduplicating against `lastSentSeq`.

### Pain Point 3: Sequence Collisions & Innings-Transition Resets
- **What goes wrong naively**: Generating `seq` in application memory or resetting `seq` to `1` in Innings 2 breaks `?since=120` replay because both innings would have `seq = 1..120`.
- **Our solution**: `matches.last_seq` is allocated inside PostgreSQL under `SELECT ... FOR UPDATE` and **never resets** between Innings 1 and Innings 2. `UNIQUE (match_id, seq)` enforces this at the database layer.

### Pain Point 4: Cricket Scoring Edge Cases
- **What goes wrong naively**: Dividing total recorded deliveries by 6 for overs (wrong when wides/no-balls happen), crediting byes to the bowler's conceded runs, or dividing by `0` legal balls for CRR (`Infinity`/`NaN`).
- **Our solution**: Isolated pure `@krikbuzz/cricket-engine` package with a strict accounting matrix separating `batterRuns`, `extras`, `totalRuns`, `bowlerConcededRuns`, and `isLegal`, locked down by **6 Golden Unit Test Vectors**.

### Pain Point 5: Concurrent Duplicate Predictions & Over-Start Lock Race
- **What goes wrong naively**: Two parallel clicks submit two predictions for the same over, or a prediction slips in at the exact millisecond Delivery #1 (or a Wide) of that over is being persisted.
- **Our solution**: `UNIQUE (user_id, match_id, innings, over_number)` in PostgreSQL + `FOR SHARE` lock on `matches` during prediction submission (which serializes against the simulator's `FOR UPDATE` lock) + idempotent `ON CONFLICT (prediction_id) DO NOTHING` during scoring.

### Pain Point 6: Slow LLM Blocking the `< 1s` Live Scoreboard
- **What goes wrong naively**: Calling Groq inside the ball-generation loop. When Groq takes 3–4 seconds (or goes down), the live scoreboard freezes and fails the `< 1s` 50-client SLA.
- **Our solution**: Decoupled `CommentaryWorker` in `apps/worker`. Balls broadcast immediately (`< 50ms`) with `commentary: null`; commentary arrives asynchronously via `commentary_update`, with 3 retries and a deterministic rule-based fallback if Groq is down.

### Pain Point 7: LLM Hallucinating Match Statistics
- **What goes wrong naively**: Feeding chat history or raw prompts to an LLM and letting it compute totals or write arbitrary SQL (causes wrong numbers and SQL injection risks).
- **Our solution**: **SQL-First, LLM-Second**. Predefined, parameterized, read-only Prisma/SQL queries compute the exact truth from PostgreSQL; the LLM only turns that verified JSON into a sentence, backed by a numeric check and exact refusal string `"I don't have enough match data to answer that question accurately."`.

### Pain Point 8: Chat Spam & Moderation Outage Bypass
- **What goes wrong naively**: Broadcasting chat first and moderating later (abusive text flashes on screens), or failing open when Groq times out, or using an in-memory rate limiter that breaks with 2 API instances.
- **Our solution**: Atomic **Redis Lua sliding-window** (`5 msgs / 10s` -> `429`) + **synchronous fail-closed** Groq moderation (`2500ms` timeout) *before* DB write/broadcast: abusive -> `422`, outage/timeout -> `503`, zero leakage to DB or WebSockets.

### Pain Point 9: Private-Window Viewing Without Opening Public WebSockets
- **What goes wrong naively**: Either anonymous sockets subscribe to the live hub, or a guest hydrates once and then stares at a frozen score while the match continues.
- **Our solution**: Keep `WS /ws` JWT-only. Guests hydrate public REST, then the local Match Centre polls `GET /api/matches/:id/state` and `/balls?since=` every 2.5s. Official scores still come only from the server. The public Vercel tester will pick up that poll loop on the next frontend deploy.

### Pain Point 10: Password Reset Without Leaking Accounts or Shipping Email Yet
- **What goes wrong naively**: Returning "email not found", storing reset codes in plaintext, or showing the production code in the API response.
- **Our solution**: `POST /api/auth/forgot-password` always returns the same message. Codes are hashed, stored in Redis for 15 minutes, and consumed once. Local development returns `devResetCode` so the login page can complete the flow. Production withholds the code; email delivery is still out of scope for the live tester.
