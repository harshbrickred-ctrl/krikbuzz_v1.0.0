import {
  type BallEventInput,
  type ExtraType,
  type InningsState,
  type ScoreboardSummary,
  T20_CONSTANTS,
} from './types';

export class CricketDomainError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CricketDomainError';
  }
}

export function isLegalDelivery(extraType: ExtraType): boolean {
  return extraType !== 'WIDE' && extraType !== 'NO_BALL';
}

export function calculateBowlerConcededRuns(
  ball: Pick<BallEventInput, 'extraType' | 'batterRuns' | 'extras'>,
): number {
  if (ball.extraType === 'BYE' || ball.extraType === 'LEG_BYE') {
    return 0;
  }
  return ball.batterRuns + ball.extras;
}

export function validateDelivery(ball: BallEventInput, state: InningsState): void {
  if (state.isCompleted) {
    throw new CricketDomainError('Cannot apply delivery to a completed innings');
  }
  if (state.wickets >= T20_CONSTANTS.maxWicketsPerInnings) {
    throw new CricketDomainError('Innings already all out');
  }
  if (state.legalBalls >= T20_CONSTANTS.maxLegalBallsPerInnings) {
    throw new CricketDomainError('Innings already reached max legal balls');
  }
  if (ball.innings !== state.inningsNumber) {
    throw new CricketDomainError(
      `Ball innings (${ball.innings}) does not match state innings (${state.inningsNumber})`,
    );
  }
  if (!Number.isInteger(ball.batterRuns) || ball.batterRuns < 0 || ball.batterRuns > 6) {
    throw new CricketDomainError(`Invalid batterRuns: ${ball.batterRuns}`);
  }
  if (!Number.isInteger(ball.extras) || ball.extras < 0 || ball.extras > 5) {
    throw new CricketDomainError(`Invalid extras: ${ball.extras}`);
  }
  if (ball.strikerId === ball.nonStrikerId) {
    throw new CricketDomainError('strikerId and nonStrikerId must be distinct');
  }

  if (ball.extraType === 'NONE' && ball.extras !== 0) {
    throw new CricketDomainError('Normal delivery (NONE) must have extras === 0');
  }
  if (ball.extraType === 'WIDE') {
    if (ball.batterRuns !== 0) {
      throw new CricketDomainError('WIDE delivery must have batterRuns === 0');
    }
    if (ball.extras < 1) {
      throw new CricketDomainError('WIDE delivery must have extras >= 1');
    }
    if (
      ball.isWicket &&
      ball.wicketType !== 'STUMPED' &&
      ball.wicketType !== 'RUN_OUT'
    ) {
      throw new CricketDomainError(
        `Invalid wicketType '${ball.wicketType}' on a WIDE delivery`,
      );
    }
  }
  if (ball.extraType === 'NO_BALL') {
    if (ball.extras < 1) {
      throw new CricketDomainError('NO_BALL delivery must have extras >= 1');
    }
    if (ball.isWicket && ball.wicketType !== 'RUN_OUT') {
      throw new CricketDomainError(
        `Only RUN_OUT is valid on a NO_BALL delivery (got ${ball.wicketType})`,
      );
    }
  }
  if (ball.extraType === 'BYE' || ball.extraType === 'LEG_BYE') {
    if (ball.batterRuns !== 0) {
      throw new CricketDomainError(`${ball.extraType} delivery must have batterRuns === 0`);
    }
    if (ball.extras < 1) {
      throw new CricketDomainError(`${ball.extraType} delivery must have extras >= 1`);
    }
  }

  if (ball.isWicket) {
    if (ball.wicketType === 'NONE') {
      throw new CricketDomainError('Wicket delivery must specify wicketType !== NONE');
    }
    if (
      !ball.dismissedPlayerId ||
      (ball.dismissedPlayerId !== ball.strikerId &&
        ball.dismissedPlayerId !== ball.nonStrikerId)
    ) {
      throw new CricketDomainError(
        'dismissedPlayerId must match either strikerId or nonStrikerId',
      );
    }
  } else if (ball.wicketType !== 'NONE') {
    throw new CricketDomainError('Non-wicket delivery must have wicketType === NONE');
  }
}

export function calculateLegalBalls(balls: ReadonlyArray<{ isLegal: boolean }>): number {
  let count = 0;
  for (const ball of balls) {
    if (ball.isLegal) count += 1;
  }
  return count;
}

export function formatOvers(legalBalls: number): string {
  const safeBalls = Math.max(0, Math.floor(legalBalls));
  const completedOvers = Math.floor(safeBalls / 6);
  const ballsInOver = safeBalls % 6;
  return `${completedOvers}.${ballsInOver}`;
}

export function calculateRunRate(totalRuns: number, legalBalls: number): number {
  if (legalBalls <= 0) {
    return 0;
  }
  return Number(((totalRuns * 6) / legalBalls).toFixed(2));
}

export function calculateRemainingRuns(targetRuns: number, runs: number): number {
  return Math.max(0, targetRuns - runs);
}

export function calculateRemainingBalls(legalBalls: number): number {
  const safeBalls = Math.max(0, Math.floor(legalBalls));
  return Math.max(0, T20_CONSTANTS.maxLegalBallsPerInnings - safeBalls);
}

export function calculateRequiredRunRate(
  targetRuns: number | null | undefined,
  runs: number,
  legalBalls: number,
): number | null {
  if (!targetRuns || targetRuns <= 0) {
    return null;
  }
  const remainingRuns = calculateRemainingRuns(targetRuns, runs);
  const remainingBalls = calculateRemainingBalls(legalBalls);
  if (remainingBalls <= 0) {
    return remainingRuns > 0 ? remainingRuns : 0;
  }
  return Number(((remainingRuns * 6) / remainingBalls).toFixed(2));
}

export function isOverComplete(legalBallsBefore: number, isLegal: boolean): boolean {
  if (!isLegal) {
    return false;
  }
  return (legalBallsBefore + 1) % 6 === 0;
}

export function calculateScore(
  balls: ReadonlyArray<{ totalRuns: number; isLegal: boolean; isWicket: boolean }>,
): ScoreboardSummary & { totalRuns: number } {
  let totalRuns = 0;
  let wickets = 0;
  let legalBalls = 0;

  for (const ball of balls) {
    totalRuns += ball.totalRuns;
    if (ball.isWicket) wickets += 1;
    if (ball.isLegal) legalBalls += 1;
  }

  return {
    totalRuns,
    runs: totalRuns,
    wickets,
    legalBalls,
    oversDisplay: formatOvers(legalBalls),
    crr: calculateRunRate(totalRuns, legalBalls),
  };
}
