export type ExtraType = 'NONE' | 'WIDE' | 'NO_BALL' | 'BYE' | 'LEG_BYE';

export type WicketType = 'NONE' | 'BOWLED' | 'CAUGHT' | 'LBW' | 'RUN_OUT' | 'STUMPED';

export type PredictionBucket = '0-5' | '6-10' | '11+';

export const T20_CONSTANTS = {
  maxOversPerInnings: 20,
  maxWicketsPerInnings: 10,
  maxLegalBallsPerInnings: 120,
  maxOversPerBowler: 4,
  maxLegalBallsPerBowler: 24,
} as const;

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
  nextBatterIndex: number;
  targetRuns: number | null;
  isCompleted: boolean;
}

export interface BowlingCandidate {
  playerId: string;
  legalBallsBowled: number;
}

export interface ScoreboardSummary {
  runs: number;
  wickets: number;
  legalBalls: number;
  oversDisplay: string;
  crr: number;
}

export interface AppliedBallResult {
  overNumber: number;
  ballNumber: number;
  totalRuns: number;
  bowlerConcededRuns: number;
  isLegal: boolean;
  overCompleted: boolean;
  inningsCompleted: boolean;
  nextInningsState: InningsState;
  scoreboard: ScoreboardSummary;
}

export interface BatterScorecardRow {
  playerId: string;
  name: string;
  runs: number;
  ballsFaced: number;
  fours: number;
  sixes: number;
  strikeRate: number;
  isOut: boolean;
  dismissalText: string | null;
}

export interface BowlerScorecardRow {
  playerId: string;
  name: string;
  legalBalls: number;
  oversDisplay: string;
  runsConceded: number;
  wickets: number;
  economy: number;
}
