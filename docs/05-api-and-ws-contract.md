# 05 — API & WebSocket Contract Specification

**Project**: Krikbuzz Live  
**Base URL**: `http://localhost:4000` (behind Nginx: `http://localhost`)  
**WebSocket URL**: `ws://localhost:4000/ws` (behind Nginx: `ws://localhost/ws`)  
**Document Status**: Authoritative Baseline v1.0  
**Related Specs**: [01-srs.md](./01-srs.md) · [02-system-design.md](./02-system-design.md) · [03-cricket-domain.md](./03-cricket-domain.md) · [04-database-design.md](./04-database-design.md) · [06-ai-architecture.md](./06-ai-architecture.md)

---

## 1. Global API Conventions

1. **Content-Type**: All REST requests with bodies and all responses use `application/json; charset=utf-8`.
2. **Match `:id` Resolution**: Every route with `:id` (and WS `matchId`) resolves **both** `matches.slug` (e.g., `"demo"`) and `matches.id` (UUID). Missing match returns HTTP `404`.
3. **Authentication Header**: `Authorization: Bearer <jwt>`.
4. **Role Serialization**: Always lowercase in JSON (`"fan"` or `"admin"`), mapped from Prisma `Role.FAN` / `Role.ADMIN`.
5. **Prediction Bucket Serialization**: Always `"0-5"`, `"6-10"`, or `"11+"` in JSON, mapped to/from Prisma `LOW_0_5`, `MID_6_10`, `HIGH_11_PLUS`.
6. **Standard Error Envelope**:
   ```json
   {
     "statusCode": 422,
     "code": "MODERATION_REJECTED",
     "message": "Message violates community guidelines",
     "timestamp": "2026-12-22T10:30:00.000Z",
     "path": "/api/matches/demo/chat"
   }
   ```

---

## 2. Mandatory REST API Contracts (Evaluator Non-Negotiable)

### 2.1 `GET /api/health` — Public
- **Auth**: None
- **Response `200 OK`**:
  ```json
  {
    "status": "ok",
    "timestamp": "2026-12-22T10:30:00.000Z",
    "services": {
      "database": "up",
      "redis": "up"
    }
  }
  ```
- **Response `503 Service Unavailable`** if PostgreSQL or Redis ping fails.

---

### 2.2 `POST /api/auth/signup` — Public (M1)
- **Auth**: None
- **Request Body**:
  ```json
  {
    "name": "Harsh",
    "email": "harsh@example.com",
    "password": "StrongPassword123"
  }
  ```
- **Validation Rules**:
  - `name`: trimmed string, `2..100` chars.
  - `email`: valid email, normalized to lowercase.
  - `password`: string, `8..128` chars.
  - **SECURITY RULE**: Any `role` field in the request body **MUST be stripped/ignored** (or rejected with `400` if strict whitelist enabled — **recommended**: strip via Zod schema and hardcode `Role.FAN` in service so signup never fails if an evaluator passes `"role": "admin"` expecting the server to assign `"fan"` safely, AND verify returned `user.role === "fan"`).
- **Response `201 Created`**:
  ```json
  {
    "token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
    "user": {
      "id": "b1a7e8f0-1234-4abc-9def-0123456789ab",
      "name": "Harsh",
      "email": "harsh@example.com",
      "role": "fan"
    }
  }
  ```
- **Error Responses**: `400` (`VALIDATION_ERROR`), `409` (`EMAIL_ALREADY_EXISTS`).

---

### 2.3 `POST /api/auth/login` — Public (M1)
- **Auth**: None
- **Request Body**:
  ```json
  {
    "email": "harsh@example.com",
    "password": "StrongPassword123"
  }
  ```
- **Response `200 OK`**: Same shape as `/api/auth/signup` (`{ token, user }`).
- **Error Responses**: `400` (`VALIDATION_ERROR`), `401` (`INVALID_CREDENTIALS` — uniform message regardless of whether email exists).

---

### 2.3.1 `GET /api/auth/me` — Authenticated
- **Auth**: `Authorization: Bearer <jwt>`
- **Response `200 OK`**:
  ```json
  {
    "user": {
      "id": "b1a7e8f0-1234-4abc-9def-0123456789ab",
      "name": "Harsh",
      "email": "harsh@example.com",
      "role": "fan"
    }
  }
  ```
- **Error Responses**: `401` (`UNAUTHORIZED`) when the token is missing, invalid, expired, or the user no longer exists. The frontend uses this endpoint to restore the session after reload.

---

### 2.4 `GET /api/matches` — Public / Fan (M2)
- **Auth**: Optional (Public read)
- **Response `200 OK`**:
  ```json
  {
    "matches": [
      {
        "id": "a0f8c1d2-...",
        "slug": "demo",
        "title": "India vs Australia — T20 Live Demo",
        "venue": "Wankhede Stadium, Mumbai",
        "format": "T20",
        "status": "LIVE",
        "currentInnings": 1,
        "lastSeq": 42,
        "simulationActive": true,
        "homeTeam": { "id": "...", "code": "IND", "name": "India" },
        "awayTeam": { "id": "...", "code": "AUS", "name": "Australia" },
        "scoreboard": {
          "battingTeamCode": "IND",
          "bowlingTeamCode": "AUS",
          "runs": 58,
          "wickets": 1,
          "legalBalls": 40,
          "oversDisplay": "6.4",
          "crr": 8.7
        },
        "resultText": null
      }
    ]
  }
  ```

---

### 2.5 `GET /api/matches/:id/balls?since=:seq` — Public / Fan (M2, M3)
- **Auth**: Optional (Public read)
- **Query Params**:
  - `since`: optional non-negative integer; missing or `0` returns all deliveries from `seq = 1`. Invalid negative/non-integer returns `400`.
- **Contract Guarantee**: Returns **all** persisted balls where `seq > since` ordered `seq ASC`. **MUST NOT** silently paginate or truncate results.
- **Response `200 OK`**:
  ```json
  {
    "matchId": "demo",
    "since": 125,
    "lastSeq": 127,
    "balls": [
      {
        "id": "uuid",
        "seq": 126,
        "matchId": "demo",
        "innings": 1,
        "over": 20,
        "ball": 5,
        "batterRuns": 4,
        "extras": 0,
        "extraType": "NONE",
        "runs": 4,
        "isLegal": true,
        "wicket": false,
        "wicketType": "NONE",
        "striker": { "id": "...", "name": "Virat Kohli" },
        "bowler": { "id": "...", "name": "Mitchell Starc" },
        "commentary": {
          "text": "Virat Kohli finds four runs off Mitchell Starc!",
          "status": "COMPLETED",
          "source": "ai"
        },
        "timestamp": "2026-12-22T10:30:00.000Z"
      }
    ]
  }
  ```

---

### 2.6 `POST /api/matches/:id/predictions` — Fan / Admin (M4)
- **Auth**: Required (`Authorization: Bearer <jwt>`)
- **Request Body**:
  ```json
  {
    "overNumber": 11,
    "bucket": "6-10",
    "innings": 1
  }
  ```
  - `innings` is optional: if omitted, defaults to `match.currentInnings`.
  - `over` alias: accept `overNumber` (canonical) and also gracefully alias `over` in Zod preprocessing if an evaluator sends `{ "over": 11, "bucket": "6-10" }`.
  - `bucket`: strictly `"0-5" | "6-10" | "11+"`.
- **Response `201 Created`**:
  ```json
  {
    "id": "uuid",
    "matchId": "demo",
    "innings": 1,
    "overNumber": 11,
    "bucket": "6-10",
    "status": "LOCKED_PENDING_OVER",
    "createdAt": "2026-12-22T10:28:10.000Z"
  }
  ```
- **Error Responses**:
  - `400` (`VALIDATION_ERROR` — invalid bucket or out-of-range over `1..20`)
  - `401` (`UNAUTHORIZED`)
  - `404` (`MATCH_NOT_FOUND`)
  - `409` (`PREDICTION_OVER_LOCKED` — first recorded delivery of that over already persisted or innings completed)
  - `409` (`PREDICTION_ALREADY_EXISTS` — duplicate `(user_id, match_id, innings, over_number)`)

---

### 2.7 `GET /api/matches/:id/leaderboard` — Public / Fan (M4)
- **Auth**: Optional (Public read)
- **Response `200 OK`**:
  ```json
  {
    "matchId": "demo",
    "updatedAt": "2026-12-22T10:31:00.000Z",
    "entries": [
      {
        "rank": 1,
        "userId": "uuid",
        "name": "Harsh",
        "initials": "HA",
        "totalPoints": 23,
        "exactPredictions": 2,
        "totalPredictions": 3
      }
    ]
  }
  ```
- **Ordering**: `totalPoints DESC`, `exactPredictions DESC`, `MIN(scored_at) ASC`.

---

### 2.8 `POST /api/matches/:id/chat` — Fan / Admin (M5)
- **Auth**: Required (`Authorization: Bearer <jwt>`)
- **Request Body**:
  ```json
  {
    "text": "What a brilliant six!"
  }
  ```
  - Optional header `Idempotency-Key` (deduplicates client double-submits via Redis `30s` TTL).
- **Pipeline Order**: Authenticate -> Validate (`1..500` trimmed chars) -> Sliding-window rate limit (`5 msgs / 10s`) -> Fail-closed AI Moderation -> Persist `chat_messages` -> Publish `chat_message` to Redis/WS -> Return `201`.
- **Response `201 Created`**:
  ```json
  {
    "id": "uuid",
    "matchId": "demo",
    "userId": "uuid",
    "userName": "Harsh",
    "text": "What a brilliant six!",
    "createdAt": "2026-12-22T10:30:05.000Z"
  }
  ```
- **Error Responses**:
  - `400` (`VALIDATION_ERROR` — empty or `> 500` chars)
  - `401` (`UNAUTHORIZED`)
  - `422` (`MODERATION_REJECTED`, message: `"Message violates community guidelines"`)
  - `429` (`RATE_LIMIT_EXCEEDED`, includes `Retry-After` header)
  - `503` (`MODERATION_UNAVAILABLE` — fail-closed on AI provider timeout/outage; not persisted/broadcast)

---

### 2.9 `POST /api/matches/:id/ask` — Fan / Admin (M6)
- **Auth**: Required (`Authorization: Bearer <jwt>`)
- **Request Body**:
  ```json
  {
    "question": "Who is the top scorer?"
  }
  ```
  - Validation: trimmed string `2..300` chars.
  - Supported intents include the original stats catalog plus `CURRENT_BOWLER`, `REQUIRED_RUN_RATE`, `CHASE_STATUS`, `PARTNERSHIP`, `EXTRAS`, `LAST_BALL`, `CURRENT_OVER`, `YET_TO_BAT`, `LAST_WICKET`, and `MATCH_STATUS`. `MATCH_STATUS` may be answered when `lastSeq` is `0`; other intents still refuse a 0-ball match.
- **Response `200 OK`**:
  ```json
  {
    "matchId": "demo",
    "question": "Who is the top scorer?",
    "intent": "TOP_SCORER",
    "grounded": true,
    "answer": "Virat Kohli is currently the top scorer with 56 runs off 32 balls.",
    "data": {
      "playerName": "Virat Kohli",
      "runs": 56,
      "ballsFaced": 32,
      "innings": 1
    },
    "asOfSeq": 126
  }
  ```
- **Insufficient Data / Unsupported Question (`200 OK`, `grounded: false`)**:
  ```json
  {
    "matchId": "demo",
    "question": "Who will win the World Cup next year?",
    "intent": "UNSUPPORTED",
    "grounded": false,
    "answer": "I don't have enough match data to answer that question accurately.",
    "data": null,
    "asOfSeq": 126
  }
  ```

---

### 2.10 `POST /api/matches/:id/simulate` — Admin Only (M1, M2)
- **Auth**: Required (`Authorization: Bearer <jwt>` + `@Roles(Role.ADMIN)`)
- **Request Body** (optional; empty `{}` defaults to `{ "action": "start" }`):
  ```json
  {
    "action": "start",
    "intervalMs": 2500
  }
  ```
  - `action`: `"start" | "stop" | "status" | "reset"` (default `"start"`).
  - `intervalMs`: optional integer `500..3000` (default `2500`).
- **Response `200 OK`**:
  ```json
  {
    "matchId": "demo",
    "status": "LIVE",
    "simulationActive": true,
    "intervalMs": 2500,
    "lastSeq": 42
  }
  ```
- **Error Responses**:
  - `401` (`UNAUTHORIZED`)
  - `403` (`FORBIDDEN` — any non-admin including valid `fan` JWT)
  - `404` (`MATCH_NOT_FOUND`)

---

## 3. Recommended Product REST APIs

| Method | Endpoint | Auth | Purpose |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/auth/me` | Authenticated | Restore `{ user }` from a Bearer JWT after page reload |
| `GET` | `/api/matches/:id` | Public | Full match metadata, teams, current scoreboard, active batters/bowler with `runs`/`ballsFaced`, and current `partnership` `{ runs, balls }` |
| `GET` | `/api/matches/:id/state` | Public | Atomic snapshot (`lastSeq`, scoreboard, current crease, partnership, current over deliveries, next open prediction over, last 20 balls, summaries) for initial hydration & PWA offline cache |
| `GET` | `/api/matches/:id/scorecard` | Public | Full batting XI in `battingOrder` (yet-to-bat rows as `0`/`0`), innings `extras` `{ total, wides, noBalls, byes, legByes }`, and bowling table (`O`, `M`, `R`, `W`, `NB`, `WD`, Econ) |
| `GET` | `/api/matches/:id/squad` | Public | Both teams' playing XIs with `playerRole`, `isCaptain`, `isViceCaptain`, plus `captain` and `viceCaptain` summaries |
| `GET` | `/api/teams` | Public | Team registry with 11-player squads, roles, captain, and vice-captain |
| `POST` | `/api/teams` | Admin | Create a team; body requires 11 players plus `captainBattingOrder` and `viceCaptainBattingOrder` (distinct 1–11) |
| `PUT` | `/api/teams/:id/squad` | Admin | Replace a team's XI and reassign captain / vice-captain |
| `GET` | `/api/matches/:id/chat?limit=50&before=:iso` | Public/Fan | Paginated persisted chat history (newest-first page, displayed chronologically) |
| `GET` | `/api/matches/:id/predictions/me` | Fan | Authenticated user's predictions & scored results for this match |
| `GET` | `/api/matches/:id/commentary?since=:seq` | Public | Persisted commentaries ordered by `seq ASC` |
| `GET` | `/api/matches/:id/summaries` | Public | G2 verified-stats AI innings summaries for completed innings |
| `GET` | `/api/metrics` | Admin | JSON observability metrics snapshot |

---

## 4. Native WebSocket Contract (`WS /ws?matchId=:id&since=:seq`)

### 4.1 Handshake & Strict Authentication
- **Endpoint**: `WS /ws?matchId=<slug-or-uuid>&since=<seq>`
- **Authentication (Strict)**:
  1. Preferred for non-browser clients (`k6`, evaluators): HTTP upgrade header `Authorization: Bearer <jwt>`.
  2. Browser-compatible fallback: query param `&token=<jwt>`.
  3. If token is missing, malformed, or expired: reject HTTP upgrade with `401 Unauthorized` (or if already upgraded by framework adapter, immediately send `{ "type": "error", "code": "UNAUTHORIZED", "message": "Valid JWT required" }` and close with code `1008`).
- **Match Validation**:
  - Missing `matchId` or unknown match -> close with code `1008` after sending `{ "type": "error", "code": "MATCH_NOT_FOUND", "message": "Match not found" }`.
- **`since` Parameter**:
  - Optional integer `>= 0`. Defaults to `0` if omitted. Non-numeric or `< 0` -> close with code `1008` (`INVALID_SINCE`).

### 4.2 WebSocket Close Codes
| Code | Meaning | Client Reconnect Behavior |
| :--- | :--- | :--- |
| `1000` | Normal closure | Do not auto-reconnect |
| `1008` | Policy violation (`UNAUTHORIZED`, `MATCH_NOT_FOUND`, `INVALID_SINCE`) | Do not auto-reconnect; redirect/prompt login or fix matchId |
| `1012` | Service restart / Redis reconnect | Auto-reconnect with jittered backoff using `?since=<lastProcessedSeq>` |
| `1013` | Try again later (replay buffer overflow) | Auto-reconnect with jittered backoff using `?since=<lastProcessedSeq>` |
| `1006` | Abnormal network drop | Auto-reconnect with jittered exponential backoff (`500ms -> 1s -> 2s -> 5s -> 10s max`) |

### 4.3 Server-to-Client Event Envelopes

#### `ball` (Mandatory M3 Contract — Top-Level Fields Guaranteed)
```json
{
  "type": "ball",
  "seq": 126,
  "matchId": "demo",
  "innings": 1,
  "over": 20,
  "ball": 5,
  "runs": 4,
  "batterRuns": 4,
  "extras": 0,
  "extraType": "NONE",
  "isLegal": true,
  "wicket": false,
  "wicketType": "NONE",
  "strikerId": "uuid",
  "strikerName": "Virat Kohli",
  "bowlerId": "uuid",
  "bowlerName": "Mitchell Starc",
  "commentary": null,
  "scoreboard": {
    "battingTeamCode": "IND",
    "runs": 178,
    "wickets": 4,
    "legalBalls": 119,
    "oversDisplay": "19.5",
    "crr": 8.97
  },
  "timestamp": "2026-12-22T10:30:00.000Z"
}
```
> Note: During historical replay (`since < lastSeq`), if commentary is already `COMPLETED`, `commentary` is populated inline (`{ "text": "...", "source": "ai" }`); for freshly broadcast live balls, `commentary` is `null` and arrives asynchronously via `commentary_update`.

#### `replay_complete`
```json
{
  "type": "replay_complete",
  "matchId": "demo",
  "lastReplayedSeq": 125,
  "replayedCount": 23,
  "timestamp": "2026-12-22T10:30:00.050Z"
}
```

#### `commentary_update`
```json
{
  "type": "commentary_update",
  "matchId": "demo",
  "ballId": "uuid",
  "seq": 126,
  "text": "Four runs for Virat Kohli off Mitchell Starc to take India to 178/4.",
  "status": "COMPLETED",
  "source": "ai",
  "timestamp": "2026-12-22T10:30:01.240Z"
}
```

#### `chat_message`
```json
{
  "type": "chat_message",
  "matchId": "demo",
  "message": {
    "id": "uuid",
    "userId": "uuid",
    "userName": "Harsh",
    "text": "What a brilliant six!",
    "createdAt": "2026-12-22T10:30:05.000Z"
  }
}
```

#### `leaderboard_update`
```json
{
  "type": "leaderboard_update",
  "matchId": "demo",
  "innings": 1,
  "scoredOver": 11,
  "actualRuns": 9,
  "actualBucket": "6-10",
  "topEntries": [
    {
      "rank": 1,
      "userId": "uuid",
      "name": "Harsh",
      "initials": "HA",
      "totalPoints": 23,
      "exactPredictions": 2,
      "totalPredictions": 3
    }
  ],
  "timestamp": "2026-12-22T10:31:00.000Z"
}
```

#### `innings_summary` (G2)
```json
{
  "type": "innings_summary",
  "matchId": "demo",
  "innings": 1,
  "highlights": [
    "Virat Kohli top-scored with 75 runs off 48 balls.",
    "India added 45 runs in the final five overs.",
    "Mitchell Starc led the bowling attack with 3 wickets."
  ],
  "battingSummary": "India posted 182/6 in 20.0 overs at 9.10 RPO.",
  "bowlingSummary": "Mitchell Starc finished with 3/31 in 4.0 overs.",
  "timestamp": "2026-12-22T10:35:00.000Z"
}
```

#### `error`
```json
{
  "type": "error",
  "code": "UNAUTHORIZED",
  "message": "Valid JWT required"
}
```

### 4.4 Client-to-Server Messages
- `{ "type": "ping" }` -> server responds `{ "type": "pong", "timestamp": "..." }`. (Standard RFC 6455 control `ping/pong` frames are also handled automatically.)
- All state-changing mutations (chat, predictions, ask, simulate) go through authenticated REST endpoints to preserve uniform validation, rate limiting, and HTTP status semantics.
