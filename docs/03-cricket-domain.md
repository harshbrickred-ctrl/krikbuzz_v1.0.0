# 03 — Cricket Domain & Prediction Engine Specification

**Project**: Krikbuzz Live  
**Package**: `packages/cricket-engine` (`@krikbuzz/cricket-engine`)  
**Document Status**: Authoritative Baseline v1.0  
**Related Specs**: [01-srs.md](./01-srs.md) · [02-system-design.md](./02-system-design.md) · [04-database-design.md](./04-database-design.md) · [05-api-and-ws-contract.md](./05-api-and-ws-contract.md)

---

## 1. Design Principle: Pure, Framework-Agnostic Domain Engine

All cricket rules and prediction scoring live inside `packages/cricket-engine` as **pure, deterministic TypeScript functions** with zero dependencies on NestJS, Prisma, Redis, or WebSockets.

Consumers of `@krikbuzz/cricket-engine`:
- `apps/worker` (Ball Simulator + Prediction Scorer)
- `apps/api` (Scorecard aggregation, state validation, prediction lock check)
- `apps/web` (Display formatting, client-side validation)
- `tests/` (Exhaustive deterministic unit tests)

---

## 2. Cricket Format & Match Rules (`demo` Match)

- **Format**: T20 (`maxOversPerInnings = 20`, `maxWicketsPerInnings = 10`, `maxLegalBallsPerInnings = 120`, `maxOversPerBowler = 4`).
- **Innings**:
  - **Innings 1**: Home team (India) bats first; Away team (Australia) bowls.
  - **Innings 2**: Away team (Australia) chases `target = innings1.totalRuns + 1`; Home team bowls.
- **Innings Completion Conditions**:
  - `wickets >= 10` (all out), **OR**
  - `legalBalls >= 120` (20 completed overs), **OR**
  - (Innings 2 only) `totalRuns >= target` (chasing team wins immediately on that delivery).
- **Match Result Calculation**:
  - If Innings 2 `totalRuns >= target`: Chasing team wins by `(10 - innings2.wickets) wickets`.
  - If Innings 2 ends with `totalRuns === innings1.totalRuns`: `Match Tied`.
  - If Innings 2 ends with `totalRuns < innings1.totalRuns`: Batting-first team wins by `(innings1.totalRuns - innings2.totalRuns) runs`.

---

## 3. Delivery Accounting Matrix (Critical Rules)

Every recorded delivery MUST be classified cleanly so team totals, batter stats, bowler stats, and over counts remain 100% consistent.

| Delivery Type | `extraType` | `batterRuns` | `extras` | `totalRuns` | `bowlerConcededRuns` | `isLegal` | Counts as Ball Faced by Batter? | Credited to Bowler Wicket? |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Dot ball** | `NONE` | `0` | `0` | `0` | `0` | `true` | `true` | N/A |
| **Scored runs (1, 2, 3, 4, 6)** | `NONE` | `r` | `0` | `r` | `r` | `true` | `true` | N/A |
| **Wide** | `WIDE` | `0` | `1 + bonus` | `1 + bonus` | `1 + bonus` | `false` | `false` | Only `STUMPED` / `RUN_OUT` (`RUN_OUT` not bowler's) |
| **No-ball** | `NO_BALL` | `r` (0..6) | `1` | `1 + r` | `1 + r` | `false` | `true` | Only `RUN_OUT` (not bowler's) |
| **Bye** | `BYE` | `0` | `1..4` | `extras` | `0` | `true` | `true` | N/A |
| **Leg bye** | `LEG_BYE` | `0` | `1..4` | `extras` | `0` | `true` | `true` | N/A |
| **Bowled / Caught / LBW / Stumped** | `NONE` (or `WIDE` for stumped) | `0` | `0` (or `1` if wide) | `0` (or `1`) | `0` (or `1`) | `true` (`false` if wide) | `true` (`false` if wide) | `true` |
| **Run out** | `NONE` / `NO_BALL` / `WIDE` / `BYE` / `LEG_BYE` | `r` (completed) | `e` | `r + e` | per extra type | per extra type | per extra type | **`false`** (team wicket only) |

### Invariants Enforced by `validateDelivery()`
1. `totalRuns === batterRuns + extras` (always exact).
2. `isLegal === (extraType !== 'WIDE' && extraType !== 'NO_BALL')`.
3. `batterRuns >= 0 && batterRuns <= 6`; `extras >= 0 && extras <= 5`.
4. If `isWicket === true`, `wicketType !== 'NONE'` and `dismissedPlayerId` MUST equal either `strikerId` or `nonStrikerId`.
5. If `extraType === 'WIDE'`, `batterRuns === 0` and `extras >= 1`.
6. If `extraType === 'NO_BALL'`, `extras >= 1` and `wicketType` may only be `NONE` or `RUN_OUT`.
7. If `extraType === 'BYE' || extraType === 'LEG_BYE'`, `batterRuns === 0`, `extras >= 1`, and `bowlerConcededRuns === 0`.
8. `strikerId !== nonStrikerId` and `bowlerId` belongs to the bowling team.

---

## 4. Over Numbering, Notation & Formulae

### Standard Notation (Eliminating Off-by-One Bugs)
Let `legalBallsBefore` be the innings legal ball count **before** the current delivery (`0..119`).
- **`overNumber` (1-indexed)**:
  ```ts
  overNumber = Math.floor(legalBallsBefore / 6) + 1; // 1..20
  ```
- **`ballNumber` (1-indexed legal slot within the over)**:
  - For a **legal delivery**: `ballNumber = (legalBallsBefore % 6) + 1` (`1..6`).
  - For an **illegal delivery** (`WIDE` / `NO_BALL`): `ballNumber = (legalBallsBefore % 6) + 1` (represents the legal slot being attempted; `legalBalls` does **not** increment, so the subsequent legal delivery also occupies that slot).
- **`oversDisplay`** (cricket display after delivery with `legalBallsAfter`):
  ```ts
  const completedOvers = Math.floor(legalBallsAfter / 6);
  const ballsInOver = legalBallsAfter % 6;
  const oversDisplay = `${completedOvers}.${ballsInOver}`;
  // Example: 6 legal balls -> "1.0"; 111 legal balls -> "18.3"; 0 legal balls -> "0.0"
  ```
- **Current Run Rate (`CRR`)**:
  ```ts
  export function calculateRunRate(totalRuns: number, legalBalls: number): number {
    if (legalBalls <= 0) return 0;
    return Number(((totalRuns * 6) / legalBalls).toFixed(2));
  }
  ```
- **Over Completion Check**:
  ```ts
  export function isOverComplete(legalBallsBefore: number, isLegal: boolean): boolean {
    if (!isLegal) return false;
    return (legalBallsBefore + 1) % 6 === 0;
  }
  ```
- **Sequence Number (`seq`)**:
  - Strictly monotonic integer per match (`1, 2, 3, ...`), allocated inside the DB transaction by incrementing `matches.last_seq`.
  - **NEVER resets** when Innings 2 starts (e.g., if Innings 1 ends on `seq = 124`, the first ball of Innings 2 is `seq = 125`).

### Strike Rotation & Bowler Rotation Rules
1. **Mid-over rotation**: Rotate `strikerId <-> nonStrikerId` if runs actually run between wickets is **odd**:
   - Normal / No-ball: rotate when `batterRuns % 2 === 1`.
   - Bye / Leg-bye: rotate when `extras % 2 === 1`.
   - Wide: rotate when `(extras - 1) % 2 === 1`.
2. **Wicket replacement**: When `isWicket === true`, replace `dismissedPlayerId` with the next available batter from the batting XI order (`battingOrder` `1..11`). If `wickets === 10`, innings ends immediately.
3. **End-of-over rotation**: When `isOverComplete` is `true` and the innings has not ended:
   - Swap `strikerId <-> nonStrikerId` (applied *after* mid-over rotation).
   - Select next bowler from the bowling team who:
     1. Did **not** bowl the over that just finished (`bowlerId !== previousOverBowlerId`), AND
     2. Has bowled fewer than `4` completed overs (`bowlerOvers < 4`).

---

## 5. Pure TypeScript API (`packages/cricket-engine`)

```ts
export type ExtraType = 'NONE' | 'WIDE' | 'NO_BALL' | 'BYE' | 'LEG_BYE';
export type WicketType = 'NONE' | 'BOWLED' | 'CAUGHT' | 'LBW' | 'RUN_OUT' | 'STUMPED';
export type PredictionBucket = '0-5' | '6-10' | '11+';

export interface BallEventInput {
  innings: 1 | 2;
  batterRuns: number;
  extras: number;
  extraType: ExtraType;
  isWicket: boolean;
  wicketType: WicketType;
  strikerId: string;
  nonStrikerId: string;
  bowlerId: string;
  dismissedPlayerId?: string | null;
}

export interface InningsState {
  inningsNumber: 1 | 2;
  battingTeamId: string;
  bowlingTeamId: string;
  totalRuns: number;
  wickets: number;
  legalBalls: number;
  strikerId: string;
  nonStrikerId: string;
  currentBowlerId: string;
  lastOverBowlerId: string | null;
  nextBatterIndex: number; // 0-indexed into battingXI (starts at 2 after openers 0 & 1)
  targetRuns: number | null; // null in innings 1, innings1.totalRuns + 1 in innings 2
  isCompleted: boolean;
}

export interface AppliedBallResult {
  overNumber: number;        // 1..20
  ballNumber: number;        // 1..6
  totalRuns: number;
  bowlerConcededRuns: number;
  isLegal: boolean;
  overCompleted: boolean;
  inningsCompleted: boolean;
  nextInningsState: InningsState;
  scoreboard: {
    runs: number;
    wickets: number;
    legalBalls: number;
    oversDisplay: string;
    crr: number;
  };
}

// Required exported functions:
export function validateDelivery(ball: BallEventInput, state: InningsState): void;
export function applyDelivery(
  state: InningsState,
  ball: BallEventInput,
  battingXI: string[],
  bowlingCandidates: { playerId: string; legalBallsBowled: number }[],
): AppliedBallResult;
export function calculateScore(balls: Pick<AppliedBallResult, 'totalRuns' | 'isLegal'>[] & { isWicket: boolean }[]): {
  totalRuns: number;
  wickets: number;
  legalBalls: number;
  oversDisplay: string;
  crr: number;
};
export function calculateLegalBalls(balls: { isLegal: boolean }[]): number;
export function calculateRunRate(totalRuns: number, legalBalls: number): number;
export function formatOvers(legalBalls: number): string;
export function isOverComplete(legalBallsBefore: number, isLegal: boolean): boolean;
export function getRunsBucket(actualRuns: number): PredictionBucket;
export function calculatePredictionPoints(predicted: PredictionBucket, actualRuns: number): {
  actualBucket: PredictionBucket;
  points: 0 | 3 | 10;
};
export function isPredictionOpenForOver(params: {
  targetInnings: number;
  targetOver: number;
  currentInnings: number;
  recordedDeliveriesInTargetOver: number;
  inningsCompleted: boolean;
  maxOversPerInnings?: number;
}): boolean;
```

---

## 6. Prediction Lifecycle & Scoring Rules (M4)

```mermaid
stateDiagram-v2
    [*] --> OPEN: Before first delivery of (innings, over)
    OPEN --> LOCKED: First recorded delivery of over persisted (including Wide/No-ball)
    LOCKED --> IN_PROGRESS: Deliveries 1..5 legal balls
    IN_PROGRESS --> COMPLETED: 6th legal ball OR innings ends mid-over
    COMPLETED --> SCORED: PredictionScorer writes PredictionResult (idempotent)
    SCORED --> [*]
```

### Bucket & Points Matrix
- **Bucket mapping (`getRunsBucket(actualRuns)`)**:
  - `0 <= actualRuns <= 5` -> `"0-5"` (index `0`)
  - `6 <= actualRuns <= 10` -> `"6-10"` (index `1`)
  - `actualRuns >= 11` -> `"11+"` (index `2`)
- **Points formula**:
  - `diff = Math.abs(bucketIndex(predicted) - bucketIndex(actualBucket))`
  - `diff === 0` -> **10 points** (Exact)
  - `diff === 1` -> **3 points** (Adjacent)
  - `diff === 2` -> **0 points** (Incorrect)

| Predicted | Actual Runs | Actual Bucket | Points |
| :--- | :--- | :--- | :--- |
| `0-5` | `4` | `0-5` | `10` |
| `0-5` | `8` | `6-10` | `3` |
| `0-5` | `14` | `11+` | `0` |
| `6-10` | `2` | `0-5` | `3` |
| `6-10` | `10` | `6-10` | `10` |
| `6-10` | `11` | `11+` | `3` |
| `11+` | `5` | `0-5` | `0` |
| `11+` | `6` | `6-10` | `3` |
| `11+` | `18` | `11+` | `10` |

### Lock & Validation Rules
1. `overNumber` MUST be an integer in `1..20` and `innings` MUST be `1` or `2`.
2. Users may predict any upcoming over in the current innings where **zero deliveries** have been recorded yet (`SELECT COUNT(*) FROM balls WHERE match_id=? AND innings_number=? AND over_number=? === 0`).
3. Once the **first recorded delivery** of `(matchId, innings, overNumber)` is inserted (even a Wide or No-Ball), predictions for that over are **LOCKED** (any POST returns HTTP `409 Conflict`, code `PREDICTION_OVER_LOCKED`).
4. A user can submit at most one prediction per `(user_id, match_id, innings, over_number)` (enforced by PostgreSQL `UNIQUE` constraint -> HTTP `409 Conflict`, code `PREDICTION_ALREADY_EXISTS`).
5. **Idempotent Scoring**: When `overCompleted === true` OR `inningsCompleted === true`, `PredictionScorer` runs inside a transaction using `INSERT INTO prediction_results (...) ON CONFLICT (prediction_id) DO NOTHING`, guaranteeing each prediction is scored **exactly once** even if the worker retries.

---

## 7. Ball Simulator Specification (`demo` Match)

### Seeded `demo` Match Roster
- **Match Slug**: `demo` — **India (`IND`) vs Australia (`AUS`)**, Venue: `Wankhede Stadium, Mumbai`, Format: `T20`.
- **India XI** (battingOrder 1..11; `isBowler` on #7..#11 + #6 all-rounder):
  1. Rohit Sharma (BAT)
  2. Shubman Gill (BAT)
  3. Virat Kohli (BAT)
  4. Suryakumar Yadav (BAT)
  5. Rishabh Pant (WK)
  6. Hardik Pandya (ALL)
  7. Ravindra Jadeja (ALL)
  8. Axar Patel (ALL)
  9. Kuldeep Yadav (BOWL)
  10. Jasprit Bumrah (BOWL)
  11. Arshdeep Singh (BOWL)
- **Australia XI** (battingOrder 1..11; `isBowler` on #6..#11):
  1. Travis Head (BAT)
  2. Mitchell Marsh (ALL)
  3. Steve Smith (BAT)
  4. Glenn Maxwell (ALL)
  5. Marcus Stoinis (ALL)
  6. Josh Inglis (WK)
  7. Tim David (BAT)
  8. Pat Cummins (BOWL)
  9. Mitchell Starc (BOWL)
  10. Adam Zampa (BOWL)
  11. Josh Hazlewood (BOWL)

### Realistic Delivery Probability Distribution (T20 Tuned)
Using a seedable PRNG (default random in live mode, injectable seed in tests) inside `packages/cricket-engine/src/simulator.ts`:
- Dot (`0` runs, legal): `31%`
- Single (`1` run, legal): `32%`
- Two (`2` runs, legal): `8%`
- Three (`3` runs, legal): `1%`
- Four (`4` runs, legal): `11%`
- Six (`6` runs, legal): `5%`
- Wide (`+1` extra, illegal): `4%`
- No-ball (`+1` extra + `0/1/4/6` batter runs, illegal): `1.5%`
- Bye / Leg-bye (`1–2` extras, legal): `1.5%`
- Wicket (`CAUGHT 55%`, `BOWLED 22%`, `LBW 13%`, `RUN_OUT 7%`, `STUMPED 3%`): `5%`

### Cadence & Lifecycle Policy
- Default interval: `2500ms` (`SIMULATOR_INTERVAL_MS`, must remain `<= 3000ms` to satisfy ">= 1 ball every 3 seconds").
- When Innings 1 completes: set `match.status = 'INNINGS_BREAK'`, trigger G2 Innings Summary job for Innings 1, wait `5000ms`, initialize Innings 2 (`currentInnings = 2`, `status = 'LIVE'`, continuing `last_seq` monotonically), and resume deliveries.
- When Innings 2 completes: set `match.status = 'COMPLETED'`, record `resultText`, trigger G2 Innings Summary job for Innings 2, set `simulation_active = false`. Admin calling `POST /api/matches/demo/simulate` with `{ action: "start" }` on a `COMPLETED` match automatically performs a clean reset and starts a fresh `demo` match (or `{ action: "reset" }` resets without auto-starting).

---

## 8. Golden Unit Test Vectors (Must Pass in Phase 2)

1. **Wide Over Vector** (from SRS M2):
   - Sequence in Over 1: `1`, `4`, `Wd(1)`, `0`, `6`, `2`, `1` (7 recorded deliveries, 6 legal).
   - Expected after delivery 6 (`2`): `totalRuns = 14`, `legalBalls = 5`, `oversDisplay = "0.5"`, `overCompleted = false`.
   - Expected after delivery 7 (`1`): `totalRuns = 15`, `legalBalls = 6`, `oversDisplay = "1.0"`, `overCompleted = true`, `crr = 15.00`.
2. **Zero Legal Balls Vector**:
   - Over 1 Delivery 1 is `Wd(1)`: `totalRuns = 1`, `legalBalls = 0`, `oversDisplay = "0.0"`, `crr = 0` (not `Infinity`/`NaN`), Over 1 predictions are now `LOCKED`.
3. **Bye / Leg-Bye Accounting Vector**:
   - `BYE` with `extras = 2`: `innings.totalRuns += 2`, `batter.runs += 0`, `batter.ballsFaced += 1`, `bowler.concededRuns += 0`, `bowler.legalBalls += 1`, strike does NOT rotate (even).
4. **No-Ball + Four Vector**:
   - `NO_BALL` with `batterRuns = 4, extras = 1`: `totalRuns = 5`, `batter.runs += 4`, `bowler.concededRuns += 5`, `isLegal = false`, `legalBalls` unchanged.
5. **Mid-Over Innings End Prediction Vector**:
   - Innings 1 at `19.2`, 9 wickets down, Over 20 has `4` runs so far. Ball `19.3` is a `BOWLED` wicket (`0` runs). `wickets === 10` -> `inningsCompleted = true` -> Over 20 predictions scored immediately against `actualRuns = 4` (`bucket = "0-5"`).
6. **Chasing Target Exact Win Vector**:
   - Innings 1 total `150` (`target = 151`). Innings 2 at `148/4` hits a `SIX`: `totalRuns = 154`, `inningsCompleted = true`, `matchCompleted = true`, result `"Australia won by 6 wickets"`.
