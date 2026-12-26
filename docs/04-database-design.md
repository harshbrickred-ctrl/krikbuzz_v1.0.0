# 04 — Database Design & Prisma Schema Blueprint

**Project**: Krikbuzz Live  
**Database Engine**: PostgreSQL 16 + Prisma ORM (`prisma/schema.prisma`)  
**Document Status**: Authoritative Baseline v1.0  
**Related Specs**: [01-srs.md](./01-srs.md) · [02-system-design.md](./02-system-design.md) · [03-cricket-domain.md](./03-cricket-domain.md) · [05-api-and-ws-contract.md](./05-api-and-ws-contract.md) · [06-ai-architecture.md](./06-ai-architecture.md)

---

## 1. Entity Relationship Diagram (ERD)

```mermaid
erDiagram
    USERS ||--o{ PREDICTIONS : submits
    USERS ||--o{ CHAT_MESSAGES : sends
    TEAMS ||--o{ PLAYERS : rosters
    TEAMS ||--o{ MATCHES : plays_home
    TEAMS ||--o{ MATCHES : plays_away
    MATCHES ||--o{ MATCH_INNINGS : contains
    MATCHES ||--o{ BALLS : records
    MATCHES ||--o{ PREDICTIONS : accepts
    MATCHES ||--o{ CHAT_MESSAGES : hosts
    MATCHES ||--o{ OUTBOX_EVENTS : emits
    MATCHES ||--o{ INNINGS_SUMMARIES : summarizes
    MATCH_INNINGS ||--o{ BALLS : comprises
    BALLS ||--o| COMMENTARIES : generates
    PREDICTIONS ||--o| PREDICTION_RESULTS : scores

    USERS {
        uuid id PK
        string name
        string email UK
        string password_hash
        enum role
        timestamp created_at
    }

    TEAMS {
        uuid id PK
        string code UK
        string name
        uuid captain_id FK
        uuid vice_captain_id FK
    }

    PLAYERS {
        uuid id PK
        uuid team_id FK
        string name
        enum player_role
        int batting_order
        boolean is_bowler
    }

    MATCHES {
        uuid id PK
        string slug UK
        uuid home_team_id FK
        uuid away_team_id FK
        enum format
        enum status
        int current_innings
        int last_seq
        boolean simulation_active
        int simulation_interval_ms
        string result_text
    }

    MATCH_INNINGS {
        uuid id PK
        uuid match_id FK
        int innings_number
        uuid batting_team_id FK
        uuid bowling_team_id FK
        int total_runs
        int wickets
        int legal_balls
        int target_runs
        boolean is_completed
    }

    BALLS {
        uuid id PK
        uuid match_id FK
        uuid innings_id FK
        int innings_number
        int seq
        int over_number
        int ball_number
        uuid striker_id FK
        uuid non_striker_id FK
        uuid bowler_id FK
        uuid dismissed_player_id FK
        int batter_runs
        int extras
        enum extra_type
        int total_runs
        int bowler_conceded_runs
        boolean is_legal
        boolean is_wicket
        enum wicket_type
        timestamp created_at
    }

    COMMENTARIES {
        uuid id PK
        uuid ball_id FK
        text content
        enum status
        string source
        int retry_count
    }

    PREDICTIONS {
        uuid id PK
        uuid user_id FK
        uuid match_id FK
        int innings
        int over_number
        enum bucket
        timestamp created_at
    }

    PREDICTION_RESULTS {
        uuid id PK
        uuid prediction_id FK
        int actual_runs
        enum actual_bucket
        int points
        timestamp scored_at
    }

    CHAT_MESSAGES {
        uuid id PK
        uuid user_id FK
        uuid match_id FK
        text content
        timestamp created_at
    }

    OUTBOX_EVENTS {
        bigint id PK
        uuid match_id FK
        enum event_type
        int seq
        jsonb payload
        enum status
        timestamp created_at
        timestamp published_at
    }

    INNINGS_SUMMARIES {
        uuid id PK
        uuid match_id FK
        int innings
        jsonb highlights
        text batting_summary
        text bowling_summary
        timestamp created_at
    }
```

---

## 2. Authoritative `prisma/schema.prisma` Blueprint

> **Implementation Note on `seq` Type**: `Match.lastSeq` and `Ball.seq` use PostgreSQL `INT4` (`Int` in Prisma, supporting up to `2,147,483,647` deliveries per match) so sequence numbers serialize natively as JSON numbers without `BigInt` serialization errors. `OutboxEvent.id` uses `BigInt` autoincrement solely for internal cursor ordering and is never exposed directly in public API contracts.

```prisma
generator client {
  provider = "prisma-client-js"
}

datasource db {
  provider = "postgresql"
  url      = env("DATABASE_URL")
}

enum Role {
  FAN
  ADMIN
}

enum PlayerRole {
  BAT
  BOWL
  ALL
  WK
}

enum MatchFormat {
  T20
}

enum MatchStatus {
  SCHEDULED
  LIVE
  INNINGS_BREAK
  COMPLETED
}

enum ExtraType {
  NONE
  WIDE
  NO_BALL
  BYE
  LEG_BYE
}

enum WicketType {
  NONE
  BOWLED
  CAUGHT
  LBW
  RUN_OUT
  STUMPED
}

enum CommentaryStatus {
  PENDING
  PROCESSING
  COMPLETED
  FAILED
}

enum PredictionBucket {
  LOW_0_5
  MID_6_10
  HIGH_11_PLUS
}

enum OutboxEventType {
  BALL_CREATED
  COMMENTARY_UPDATED
  LEADERBOARD_UPDATED
  INNINGS_SUMMARY_CREATED
  MATCH_STATUS_CHANGED
}

enum OutboxStatus {
  PENDING
  PUBLISHED
  FAILED
}

model User {
  id           String        @id @default(uuid()) @db.Uuid
  name         String        @db.VarChar(100)
  email        String        @unique @db.VarChar(255)
  passwordHash String        @map("password_hash")
  role         Role          @default(FAN)
  createdAt    DateTime      @default(now()) @map("created_at")
  updatedAt    DateTime      @updatedAt @map("updated_at")

  predictions  Prediction[]
  chatMessages ChatMessage[]

  @@map("users")
}

model Team {
  id            String   @id @default(uuid()) @db.Uuid
  code          String   @unique @db.VarChar(10)
  name          String   @db.VarChar(100)
  captainId     String?  @unique @map("captain_id") @db.Uuid
  viceCaptainId String?  @unique @map("vice_captain_id") @db.Uuid
  createdAt     DateTime @default(now()) @map("created_at")

  captain        Player?        @relation("TeamCaptain", fields: [captainId], references: [id], onDelete: SetNull)
  viceCaptain    Player?        @relation("TeamViceCaptain", fields: [viceCaptainId], references: [id], onDelete: SetNull)
  players        Player[]
  homeMatches    Match[]        @relation("HomeTeam")
  awayMatches    Match[]        @relation("AwayTeam")
  battingInnings MatchInnings[] @relation("BattingTeam")
  bowlingInnings MatchInnings[] @relation("BowlingTeam")

  @@map("teams")
}

model Player {
  id           String     @id @default(uuid()) @db.Uuid
  teamId       String     @map("team_id") @db.Uuid
  name         String     @db.VarChar(100)
  playerRole   PlayerRole @map("player_role")
  battingOrder Int        @map("batting_order")
  isBowler     Boolean    @default(false) @map("is_bowler")

  team              Team   @relation(fields: [teamId], references: [id], onDelete: Cascade)
  captainedTeam     Team?  @relation("TeamCaptain")
  viceCaptainedTeam Team?  @relation("TeamViceCaptain")
  strikerBalls      Ball[] @relation("BallStriker")
  nonStrikerBalls   Ball[] @relation("BallNonStriker")
  bowlerBalls       Ball[] @relation("BallBowler")
  dismissedBalls    Ball[] @relation("BallDismissed")

  @@unique([teamId, battingOrder])
  @@index([teamId])
  @@map("players")
}

model Match {
  id                   String      @id @default(uuid()) @db.Uuid
  slug                 String      @unique @db.VarChar(64)
  title                String      @db.VarChar(150)
  venue                String      @db.VarChar(150)
  format               MatchFormat @default(T20)
  homeTeamId           String      @map("home_team_id") @db.Uuid
  awayTeamId           String      @map("away_team_id") @db.Uuid
  status               MatchStatus @default(SCHEDULED)
  currentInnings       Int         @default(1) @map("current_innings")
  lastSeq              Int         @default(0) @map("last_seq")
  simulationActive     Boolean     @default(false) @map("simulation_active")
  simulationIntervalMs Int         @default(2500) @map("simulation_interval_ms")
  resultText           String?     @map("result_text") @db.VarChar(200)
  createdAt            DateTime    @default(now()) @map("created_at")
  updatedAt            DateTime    @updatedAt @map("updated_at")

  homeTeam         Team             @relation("HomeTeam", fields: [homeTeamId], references: [id])
  awayTeam         Team             @relation("AwayTeam", fields: [awayTeamId], references: [id])
  innings          MatchInnings[]
  balls            Ball[]
  predictions      Prediction[]
  chatMessages     ChatMessage[]
  outboxEvents     OutboxEvent[]
  inningsSummaries InningsSummary[]

  @@index([status])
  @@map("matches")
}

model MatchInnings {
  id              String   @id @default(uuid()) @db.Uuid
  matchId         String   @map("match_id") @db.Uuid
  inningsNumber   Int      @map("innings_number")
  battingTeamId   String   @map("batting_team_id") @db.Uuid
  bowlingTeamId   String   @map("bowling_team_id") @db.Uuid
  totalRuns       Int      @default(0) @map("total_runs")
  wickets         Int      @default(0)
  legalBalls      Int      @default(0) @map("legal_balls")
  targetRuns      Int?     @map("target_runs")
  strikerId       String?  @map("striker_id") @db.Uuid
  nonStrikerId    String?  @map("non_striker_id") @db.Uuid
  currentBowlerId String?  @map("current_bowler_id") @db.Uuid
  lastOverBowlerId String? @map("last_over_bowler_id") @db.Uuid
  nextBatterIndex Int      @default(2) @map("next_batter_index")
  isCompleted     Boolean  @default(false) @map("is_completed")
  createdAt       DateTime @default(now()) @map("created_at")
  updatedAt       DateTime @updatedAt @map("updated_at")

  match       Match  @relation(fields: [matchId], references: [id], onDelete: Cascade)
  battingTeam Team   @relation("BattingTeam", fields: [battingTeamId], references: [id])
  bowlingTeam Team   @relation("BowlingTeam", fields: [bowlingTeamId], references: [id])
  balls       Ball[]

  @@unique([matchId, inningsNumber])
  @@index([matchId])
  @@map("match_innings")
}

model Ball {
  id                 String     @id @default(uuid()) @db.Uuid
  matchId            String     @map("match_id") @db.Uuid
  inningsId          String     @map("innings_id") @db.Uuid
  inningsNumber      Int        @map("innings_number")
  seq                Int
  overNumber         Int        @map("over_number")
  ballNumber         Int        @map("ball_number")
  strikerId          String     @map("striker_id") @db.Uuid
  nonStrikerId       String     @map("non_striker_id") @db.Uuid
  bowlerId           String     @map("bowler_id") @db.Uuid
  dismissedPlayerId  String?    @map("dismissed_player_id") @db.Uuid
  batterRuns         Int        @default(0) @map("batter_runs")
  extras             Int        @default(0)
  extraType          ExtraType  @default(NONE) @map("extra_type")
  totalRuns          Int        @map("total_runs")
  bowlerConcededRuns Int        @default(0) @map("bowler_conceded_runs")
  isLegal            Boolean    @default(true) @map("is_legal")
  isWicket           Boolean    @default(false) @map("is_wicket")
  wicketType         WicketType @default(NONE) @map("wicket_type")
  details            Json?
  createdAt          DateTime   @default(now()) @map("created_at")

  match           Match       @relation(fields: [matchId], references: [id], onDelete: Cascade)
  innings         MatchInnings @relation(fields: [inningsId], references: [id], onDelete: Cascade)
  striker         Player      @relation("BallStriker", fields: [strikerId], references: [id])
  nonStriker      Player      @relation("BallNonStriker", fields: [nonStrikerId], references: [id])
  bowler          Player      @relation("BallBowler", fields: [bowlerId], references: [id])
  dismissedPlayer Player?     @relation("BallDismissed", fields: [dismissedPlayerId], references: [id])
  commentary      Commentary?

  @@unique([matchId, seq])
  @@index([matchId, seq])
  @@index([matchId, inningsNumber, overNumber])
  @@index([matchId, strikerId])
  @@index([matchId, bowlerId])
  @@map("balls")
}

model Commentary {
  id          String           @id @default(uuid()) @db.Uuid
  ballId      String           @unique @map("ball_id") @db.Uuid
  content     String?          @db.Text
  status      CommentaryStatus @default(PENDING)
  source      String?          @db.VarChar(20) // "ai" | "fallback"
  retryCount  Int              @default(0) @map("retry_count")
  lastError   String?          @map("last_error") @db.Text
  createdAt   DateTime         @default(now()) @map("created_at")
  updatedAt   DateTime         @updatedAt @map("updated_at")

  ball Ball @relation(fields: [ballId], references: [id], onDelete: Cascade)

  @@index([status, createdAt])
  @@map("commentaries")
}

model Prediction {
  id         String           @id @default(uuid()) @db.Uuid
  userId     String           @map("user_id") @db.Uuid
  matchId    String           @map("match_id") @db.Uuid
  innings    Int
  overNumber Int              @map("over_number")
  bucket     PredictionBucket
  createdAt  DateTime         @default(now()) @map("created_at")

  user   User              @relation(fields: [userId], references: [id], onDelete: Cascade)
  match  Match             @relation(fields: [matchId], references: [id], onDelete: Cascade)
  result PredictionResult?

  @@unique([userId, matchId, innings, overNumber])
  @@index([matchId, innings, overNumber])
  @@index([userId, matchId])
  @@map("predictions")
}

model PredictionResult {
  id           String           @id @default(uuid()) @db.Uuid
  predictionId String           @unique @map("prediction_id") @db.Uuid
  actualRuns   Int              @map("actual_runs")
  actualBucket PredictionBucket @map("actual_bucket")
  points       Int
  scoredAt     DateTime         @default(now()) @map("scored_at")

  prediction Prediction @relation(fields: [predictionId], references: [id], onDelete: Cascade)

  @@index([scoredAt])
  @@map("prediction_results")
}

model ChatMessage {
  id        String   @id @default(uuid()) @db.Uuid
  userId    String   @map("user_id") @db.Uuid
  matchId   String   @map("match_id") @db.Uuid
  content   String   @db.VarChar(500)
  createdAt DateTime @default(now()) @map("created_at")

  user  User  @relation(fields: [userId], references: [id], onDelete: Cascade)
  match Match @relation(fields: [matchId], references: [id], onDelete: Cascade)

  @@index([matchId, createdAt(sort: Desc)])
  @@map("chat_messages")
}

model OutboxEvent {
  id          BigInt          @id @default(autoincrement())
  matchId     String          @map("match_id") @db.Uuid
  eventType   OutboxEventType @map("event_type")
  seq         Int?
  payload     Json
  status      OutboxStatus    @default(PENDING)
  retryCount  Int             @default(0) @map("retry_count")
  createdAt   DateTime        @default(now()) @map("created_at")
  publishedAt DateTime?       @map("published_at")

  match Match @relation(fields: [matchId], references: [id], onDelete: Cascade)

  @@index([status, id])
  @@index([matchId, createdAt])
  @@map("outbox_events")
}

model InningsSummary {
  id             String   @id @default(uuid()) @db.Uuid
  matchId        String   @map("match_id") @db.Uuid
  innings        Int
  highlights     Json     // string[] (3 verified highlights)
  battingSummary String   @map("batting_summary") @db.Text
  bowlingSummary String   @map("bowling_summary") @db.Text
  statsSnapshot  Json     @map("stats_snapshot")
  createdAt      DateTime @default(now()) @map("created_at")

  match Match @relation(fields: [matchId], references: [id], onDelete: Cascade)

  @@unique([matchId, innings])
  @@map("innings_summaries")
}
```

---

## 3. Mandatory Database Constraints & Index Verification

| Table | Constraint / Index | Purpose |
| :--- | :--- | :--- |
| `users` | `UNIQUE (email)` | Prevent duplicate registrations under concurrent requests |
| `matches` | `UNIQUE (slug)` | Guarantee canonical `demo` lookup |
| `match_innings` | `UNIQUE (match_id, innings_number)` | Strictly one record per innings (1 and 2) |
| `balls` | `UNIQUE (match_id, seq)` + `INDEX (match_id, seq)` | Strictly monotonic sequence and sub-millisecond replay queries (`seq > since`) |
| `balls` | `INDEX (match_id, innings_number, over_number)` | Fast prediction lock checks and over runs aggregation |
| `balls` | `INDEX (match_id, striker_id)` & `INDEX (match_id, bowler_id)` | Fast SQL-first Ask the Match & scorecard aggregations |
| `commentaries` | `UNIQUE (ball_id)` + `INDEX (status, created_at)` | Prevent duplicate commentary jobs; efficient worker claiming |
| `predictions` | `UNIQUE (user_id, match_id, innings, over_number)` | Database-enforced one prediction per user per over per innings |
| `prediction_results` | `UNIQUE (prediction_id)` | Database-enforced idempotent scoring (exactly once) |
| `chat_messages` | `INDEX (match_id, created_at DESC)` | Fast paginated chat history retrieval |
| `outbox_events` | `INDEX (status, id)` | Fast `SKIP LOCKED` worker polling in strict FIFO order |
| `innings_summaries` | `UNIQUE (match_id, innings)` | Exactly one G2 summary per innings |

---

## 4. Transactional Locking & Concurrency Protocols

### 4.1 Atomic Ball Persistence & Sequence Allocation
Every delivery write executes inside `prisma.$transaction(async (tx) => { ... })`:
1. Acquire row-level exclusive lock on the match:
   ```sql
   SELECT id, last_seq, current_innings, status
   FROM matches
   WHERE id = $1::uuid
   FOR UPDATE;
   ```
2. Load active `MatchInnings` row and validate delivery with `@krikbuzz/cricket-engine`.
3. Compute `nextSeq = match.last_seq + 1`.
4. Insert `balls` row with `seq = nextSeq`.
5. Update `matches.last_seq = nextSeq` (and `status`/`result_text` if innings/match transitioned).
6. Update `match_innings` (`total_runs`, `wickets`, `legal_balls`, striker/non-striker/bowler pointers, `is_completed`).
7. Insert `commentaries` row (`ball_id`, `status = 'PENDING'`).
8. Insert `outbox_events` row (`event_type = 'BALL_CREATED'`, `seq = nextSeq`, complete WS `ball` payload).
9. Execute `SELECT pg_notify('krikbuzz_outbox', $matchId)` to wake the `OutboxPublisher` immediately.
10. Commit transaction.

### 4.2 Prediction Locking Under Concurrency
Inside `POST /api/matches/:id/predictions`, execute inside a transaction:
1. Acquire `FOR SHARE` on `matches` row (serializes with `FOR UPDATE` in the ball simulator so a prediction cannot sneak in simultaneously with Delivery #1 of that over!).
2. Check `COUNT(*) FROM balls WHERE match_id = $1 AND innings_number = $2 AND over_number = $3`.
3. If `count > 0` or innings completed -> abort with `PREDICTION_OVER_LOCKED` (`409`).
4. Insert into `predictions`; catch PostgreSQL unique violation (`P2002`) -> return `PREDICTION_ALREADY_EXISTS` (`409`).

### 4.3 Outbox & Commentary Worker Claiming (`SKIP LOCKED`)
Both `OutboxPublisher` and `CommentaryWorker` use raw PostgreSQL `FOR UPDATE SKIP LOCKED` to claim batches safely:
```sql
SELECT id, match_id, event_type, seq, payload
FROM outbox_events
WHERE status = 'PENDING'
ORDER BY id ASC
LIMIT 50
FOR UPDATE SKIP LOCKED;
```

---

## 5. Deterministic Seed Plan (`prisma/seed.ts`)

`pnpm db:seed` MUST be **idempotent** (`upsert` everywhere) and provision:
1. **Admin user**: `email: "admin@krikbuzz.live"`, `name: "Krikbuzz Admin"`, `role: Role.ADMIN`, Argon2id hash of `SEED_ADMIN_PASSWORD` (default `"Admin@12345"` for local dev).
2. **Demo Fan user** (optional convenience): `email: "fan@krikbuzz.live"`, `name: "Demo Fan"`, `role: Role.FAN`, Argon2id hash of `"Fan@12345"`.
3. **Teams**: India (`IND`) and Australia (`AUS`).
4. **Players**: All 22 players from [03-cricket-domain.md](./03-cricket-domain.md) Section 7 with `battingOrder` `1..11` and `isBowler` flags.
5. **Demo Match**: `slug: "demo"`, `title: "India vs Australia — T20 Live Demo"`, `venue: "Wankhede Stadium, Mumbai"`, `status: SCHEDULED` (or auto-started if `AUTO_START_DEMO=true`), with Innings 1 initialized (`battingTeam = IND`, `bowlingTeam = AUS`, openers Rohit & Gill, opening bowler Mitchell Starc).
