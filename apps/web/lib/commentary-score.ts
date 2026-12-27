import type { BallFeedItemDto } from './api-client';

export interface BallScoreSnapshot {
  runs: number;
  wickets: number;
  legalBalls: number;
  oversDisplay: string;
}

export function formatOversDisplay(legalBalls: number): string {
  return `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`;
}

/** Cumulative innings score after each delivery, keyed by ball seq. */
export function buildBallScoreLookup(
  ballsNewestFirst: BallFeedItemDto[],
): Map<number, BallScoreSnapshot> {
  const chronological = [...ballsNewestFirst].sort((a, b) => a.seq - b.seq);
  const byInnings = new Map<number, BallScoreSnapshot>();
  const lookup = new Map<number, BallScoreSnapshot>();

  for (const ball of chronological) {
    const prev = byInnings.get(ball.innings) ?? {
      runs: 0,
      wickets: 0,
      legalBalls: 0,
      oversDisplay: '0.0',
    };
    const legalBalls = prev.legalBalls + (ball.isLegal ? 1 : 0);
    const next: BallScoreSnapshot = {
      runs: prev.runs + ball.runs,
      wickets: prev.wickets + (ball.wicket ? 1 : 0),
      legalBalls,
      oversDisplay: formatOversDisplay(legalBalls),
    };
    byInnings.set(ball.innings, next);
    lookup.set(ball.seq, next);
  }

  return lookup;
}

export function battingCodeForInnings(
  innings: number,
  currentInnings: number,
  battingTeamCode: string | undefined,
  homeCode: string,
  awayCode: string,
): string {
  const current = battingTeamCode ?? homeCode;
  if (innings === currentInnings) return current;
  return current === homeCode ? awayCode : homeCode;
}
