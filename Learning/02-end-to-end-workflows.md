# 02 — End-to-End Workflows (Step-by-Step)

Use this file to trace **exactly what happens under the hood** for every major feature in Krikbuzz Live.

**Current status:** signed-in fans use the JWT WebSocket path below. Guests hydrate and poll public REST. Ask the Match now maps both natural questions and the brief tool names (`top_scorer`, `run_rate`, `over_runs(n)`, …). Forgot password is implemented locally; production stores the code in Redis and does not email it.

---

## 1. Live Ball Lifecycle (Persist Before Broadcast)
1. **Admin triggers simulation**: `POST /api/matches/demo/simulate` (verified by `JwtAuthGuard` + `RolesGuard(@Roles(ADMIN))`) sets `simulation_active = true` in PostgreSQL and publishes a control signal to Redis `control:simulator`.
2. **Single-writer coordination**: `apps/worker`'s `SimulatorCoordinator` holds a PostgreSQL advisory lock (`pg_try_advisory_lock`) so only one simulator loop runs per match.
3. **Delivery generation**: Every `2.5s` (`<= 3s`), `@krikbuzz/cricket-engine` generates a realistic T20 delivery and validates it against the current innings state.
4. **Atomic DB Transaction**:
   - Locks `matches` row with `SELECT ... FOR UPDATE`.
   - Increments `matches.last_seq` (`seq = last_seq + 1`, never resetting across innings).
   - Inserts `balls` row, updates `match_innings` (`total_runs`, `wickets`, `legal_balls`, striker/bowler).
   - Inserts `commentaries` row with `status = 'PENDING'`.
   - Inserts `outbox_events` row (`BALL_CREATED`, full WS payload).
   - Fires `SELECT pg_notify('krikbuzz_outbox', matchId)` and **COMMITS**.
5. **Outbox -> Redis -> WebSockets**:
   - `OutboxPublisher` wakes immediately on `NOTIFY` (with `100ms` fallback poll), claims rows via `FOR UPDATE SKIP LOCKED`, publishes to Redis `match:<matchId>:events`, and marks rows `PUBLISHED`.
   - Every `apps/api` instance subscribed to `match:<matchId>:events` pre-serializes the JSON once and sends it to all local WebSocket clients in that match room.

---

## 2. Zero-Gap WebSocket Reconnect Replay
When a fan loses internet after `seq = 102` and reconnects while `seq = 106` is happening live:
1. Client connects to `WS /ws?matchId=demo&since=102&token=<jwt>` (or `Authorization: Bearer <jwt>`).
2. Server verifies JWT and resolves `demo` -> match UUID.
3. **Critical Step**: Server registers the socket in the match room in state `REPLAYING` with an empty `liveBuffer = []` **BEFORE** querying PostgreSQL.
4. While the DB query is running, live ball `106` arrives from Redis -> server pushes `106` into `client.liveBuffer` (does not send yet).
5. Server queries PostgreSQL: `SELECT * FROM balls WHERE match_id = ? AND seq > 102 ORDER BY seq ASC` -> gets `103, 104, 105`.
6. Server sends `103`, `104`, `105`, updates `lastSentSeq = 105`, and sends `replay_complete`.
7. Server drains `liveBuffer`: skips anything with `seq <= 105`, sends `106`, updates `lastSentSeq = 106`, switches socket state to `LIVE`.
8. On the browser, `useMatchWebSocket` updates `lastProcessedSeq` only after React state applies the ball, and deduplicates any `seq <= lastProcessedSeq`.

---

## 3. Prediction & Leaderboard Lifecycle
1. **Before Over `N` starts**: Fan calls `POST /api/matches/demo/predictions` with `{ innings, over, bucket }` (example `{ "innings": 1, "over": 11, "bucket": "6-10" }`). `overNumber` remains an accepted alias.
2. **Atomic Lock Check**: API opens a transaction, acquires `FOR SHARE` on `matches` (serializing against the simulator's `FOR UPDATE`), checks `COUNT(*) FROM balls WHERE match_id=? AND innings_number=? AND over_number=11`.
   - If `> 0` (even a single Wide!) -> returns `409 PREDICTION_OVER_LOCKED`.
   - Inserts into `predictions`; if duplicate `(user_id, match_id, innings, over_number)` -> DB `UNIQUE` throws `P2002` -> returns `409 PREDICTION_ALREADY_EXISTS`.
3. **Over Completion (or Mid-Over Innings End)**:
   - After 6 legal balls in Over `N` (or if the 10th wicket falls / target is chased mid-over), `PredictionScorer` sums `SUM(total_runs)` for that over (including extras).
   - Maps actual runs to bucket (`0-5`, `6-10`, `11+`), calculates `10` (exact) / `3` (adjacent) / `0` (opposite).
   - Inserts into `prediction_results` using `ON CONFLICT (prediction_id) DO NOTHING` (100% idempotent).
   - Invalidates Redis leaderboard cache and emits `LEADERBOARD_UPDATED` outbox event.
4. **Leaderboard**: `GET /api/matches/demo/leaderboard` aggregates persisted `prediction_results` ordered by `totalPoints DESC`, `exactPredictions DESC`, `MIN(scoredAt) ASC`.

---

## 4. Fan Chat & Fail-Closed AI Moderation
1. Fan sends `POST /api/matches/demo/chat` with `{ text: "What a six!" }`.
2. **Auth & Validation**: `JwtAuthGuard` + Zod (`1..500` trimmed chars).
3. **Distributed Rate Limit**: Redis Lua sliding window checks last `10,000ms` for `ratelimit:chat:<userId>`. If `>= 5` messages, rejects immediately with HTTP `429` + `Retry-After`.
4. **Synchronous Fail-Closed AI Moderation**:
   - Calls Groq (`llama-3.1-8b-instant`, `2500ms` timeout, JSON mode).
   - If `allowed === false` -> returns HTTP `422` (`"Message violates community guidelines"`). Nothing persisted, nothing broadcast.
   - If Groq times out or errors -> **fail closed**: returns HTTP `503`. Nothing persisted, nothing broadcast.
5. **Persist & Broadcast**: If `allowed === true`, inserts into `chat_messages`, publishes `chat_message` to Redis Pub/Sub, returns HTTP `201`.

---

## 5. Async AI Ball Commentary
1. Ball transaction already committed and broadcast to fans in `< 50ms` (with `commentary: null`).
2. `CommentaryWorker` in `apps/worker` claims `PENDING` rows via `FOR UPDATE SKIP LOCKED`, sets `PROCESSING`.
3. Sends **only** the structured JSON facts of that ball to Groq (`4000ms` timeout) with a strict prompt forbidding invented shot types or stats.
4. On failure, retries up to 3 times with backoff; if still failing, generates a deterministic rule-based fallback line (`source: "fallback"`).
5. Persists `COMPLETED` commentary, inserts `COMMENTARY_UPDATED` outbox event -> WebSocket patches the commentary line in place on every fan's screen.

---

## 6. SQL-First, LLM-Second "Ask the Match"
1. Fan sends `POST /api/matches/demo/ask` with `{ question: "Who is the top scorer?" }`.
2. **Prompt-Injection Filter**: Blocks override phrases (`ignore previous instructions`, `drop table`, etc.).
3. **Intent Router**: Maps the question, or a brief tool name such as `top_scorer` / `run_rate` / `over_runs(3)`, onto the catalog. Current intents: `TOP_SCORER`, `BATTER_RUNS`, `CURRENT_BATTERS`, `WICKETS_FALLEN`, `TOP_WICKET_TAKER`, `BOWLER_FIGURES`, `SIXES_COUNT`, `FOURS_COUNT`, `CURRENT_RUN_RATE`, `PREVIOUS_OVER_RUNS`, `TEAM_TOTAL`, `CURRENT_BOWLER`, `REQUIRED_RUN_RATE`, `CHASE_STATUS`, `PARTNERSHIP`, `EXTRAS`, `LAST_BALL`, `CURRENT_OVER`, `YET_TO_BAT`, `LAST_WICKET`, `MATCH_STATUS`, or `UNSUPPORTED`.
4. **Predefined Read-Only SQL/Prisma Query**: Executes parameterized aggregation against PostgreSQL. Never runs LLM-generated SQL.
5. **Refusal Gate**: If `UNSUPPORTED` or DB returns empty/0 balls -> returns `"I don't have enough match data to answer that question accurately."` (`grounded: false`). `MATCH_STATUS` may answer when `lastSeq` is `0`.
6. **LLM Verbalizer + Numeric Check**: The configured `AiProvider` converts `<verified_match_data>` into 1–2 natural sentences; backend verifies no ungrounded numbers were invented (falling back to a deterministic template if needed). The live tester uses `AI_PROVIDER=mock`.

---

## 7. Guest Match Centre (private window)
1. Visitor opens `/matches/demo` with no JWT.
2. The page hydrates from public `GET /api/matches/demo/state` and `GET /api/matches/demo/balls?since=0`.
3. Local Match Centre then polls those public snapshots every 2.5s, plus leaderboard and chat, and shows a read-only `GUEST` snapshot.
4. Predict, chat send, and Ask stay behind sign-in. After login, the same page switches to JWT `WS /ws?matchId=demo&since=<lastSeq>` with zero-gap replay.

The last deployed Vercel build still hydrates a guest snapshot and then waits for sign-in. Guest polling is in the current local `useMatchWebSocket` hook and needs a frontend deploy to reach the public tester.

---

## 8. Forgot / Reset Password
1. Fan clicks **Forgot password?** on `/login` and submits `POST /api/auth/forgot-password` with `{ email }`.
2. The API always returns the same generic message. If the email exists, it stores a hashed 6-digit code in Redis for 15 minutes.
3. When `NODE_ENV !== 'production'`, the response includes `devResetCode` and the login page shows **Local Dev Reset Code**.
4. Fan submits `POST /api/auth/reset-password` with `{ email, code, newPassword }`. The API verifies the Redis hash, writes a new Argon2id password, and deletes the code.
5. Production (`NODE_ENV=production` on Railway) does not return `devResetCode` and does not send email. Testers use the seeded accounts until email delivery is added.
