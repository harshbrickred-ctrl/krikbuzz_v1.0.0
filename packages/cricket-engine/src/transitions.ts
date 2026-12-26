import {
  calculateBowlerConcededRuns,
  calculateRunRate,
  formatOvers,
  isLegalDelivery,
  isOverComplete,
  validateDelivery,
} from './scoring';
import {
  type AppliedBallResult,
  type BallEventInput,
  type BowlingCandidate,
  type InningsState,
  T20_CONSTANTS,
} from './types';

function shouldRotateStrikeMidOver(ball: BallEventInput): boolean {
  if (ball.extraType === 'WIDE') {
    return (ball.extras - 1) % 2 === 1;
  }
  if (ball.extraType === 'BYE' || ball.extraType === 'LEG_BYE') {
    return ball.extras % 2 === 1;
  }
  return ball.batterRuns % 2 === 1;
}

function selectNextBowler(
  previousOverBowlerId: string,
  candidates: ReadonlyArray<BowlingCandidate>,
): string {
  const eligible = candidates
    .filter(
      (c) =>
        c.playerId !== previousOverBowlerId &&
        c.legalBallsBowled < T20_CONSTANTS.maxLegalBallsPerBowler,
    )
    .sort((a, b) => a.legalBallsBowled - b.legalBallsBowled);

  if (eligible[0]) {
    return eligible[0].playerId;
  }

  const fallback = candidates.find((c) => c.playerId !== previousOverBowlerId);
  return fallback ? fallback.playerId : previousOverBowlerId;
}

export function applyDelivery(
  state: InningsState,
  ball: BallEventInput,
  battingXI: ReadonlyArray<string>,
  bowlingCandidates: ReadonlyArray<BowlingCandidate>,
): AppliedBallResult {
  validateDelivery(ball, state);

  const legalBallsBefore = state.legalBalls;
  const isLegal = isLegalDelivery(ball.extraType);
  const overNumber = Math.floor(legalBallsBefore / 6) + 1;
  const ballNumber = (legalBallsBefore % 6) + 1;

  const totalRuns = ball.batterRuns + ball.extras;
  const bowlerConcededRuns = calculateBowlerConcededRuns(ball);

  const nextTotalRuns = state.totalRuns + totalRuns;
  const nextWickets = state.wickets + (ball.isWicket ? 1 : 0);
  const nextLegalBalls = state.legalBalls + (isLegal ? 1 : 0);
  const overCompleted = isOverComplete(legalBallsBefore, isLegal);

  const targetReached = state.targetRuns !== null && nextTotalRuns >= state.targetRuns;
  const inningsCompleted =
    nextWickets >= T20_CONSTANTS.maxWicketsPerInnings ||
    nextLegalBalls >= T20_CONSTANTS.maxLegalBallsPerInnings ||
    targetReached;

  let nextStrikerId = state.strikerId;
  let nextNonStrikerId = state.nonStrikerId;
  let nextBatterIndex = state.nextBatterIndex;

  if (shouldRotateStrikeMidOver(ball)) {
    [nextStrikerId, nextNonStrikerId] = [nextNonStrikerId, nextStrikerId];
  }

  if (ball.isWicket && !inningsCompleted) {
    const incomingBatter = battingXI[nextBatterIndex];
    if (incomingBatter) {
      if (ball.dismissedPlayerId === nextStrikerId) {
        nextStrikerId = incomingBatter;
      } else if (ball.dismissedPlayerId === nextNonStrikerId) {
        nextNonStrikerId = incomingBatter;
      }
      nextBatterIndex += 1;
    }
  }

  let nextBowlerId = state.currentBowlerId;
  let nextLastOverBowlerId = state.lastOverBowlerId;

  if (overCompleted && !inningsCompleted) {
    [nextStrikerId, nextNonStrikerId] = [nextNonStrikerId, nextStrikerId];
    nextLastOverBowlerId = state.currentBowlerId;
    nextBowlerId = selectNextBowler(state.currentBowlerId, bowlingCandidates);
  }

  const nextInningsState: InningsState = {
    ...state,
    totalRuns: nextTotalRuns,
    wickets: nextWickets,
    legalBalls: nextLegalBalls,
    strikerId: nextStrikerId,
    nonStrikerId: nextNonStrikerId,
    currentBowlerId: nextBowlerId,
    lastOverBowlerId: nextLastOverBowlerId,
    nextBatterIndex,
    isCompleted: inningsCompleted,
  };

  return {
    overNumber,
    ballNumber,
    totalRuns,
    bowlerConcededRuns,
    isLegal,
    overCompleted,
    inningsCompleted,
    nextInningsState,
    scoreboard: {
      runs: nextTotalRuns,
      wickets: nextWickets,
      legalBalls: nextLegalBalls,
      oversDisplay: formatOvers(nextLegalBalls),
      crr: calculateRunRate(nextTotalRuns, nextLegalBalls),
    },
  };
}

export function formatMatchResult(params: {
  innings1Runs: number;
  innings2Runs: number;
  innings2Wickets: number;
  battingFirstTeamName: string;
  chasingTeamName: string;
}): string {
  const {
    innings1Runs,
    innings2Runs,
    innings2Wickets,
    battingFirstTeamName,
    chasingTeamName,
  } = params;

  if (innings2Runs > innings1Runs) {
    const wicketsRemaining = Math.max(1, T20_CONSTANTS.maxWicketsPerInnings - innings2Wickets);
    return `${chasingTeamName} won by ${wicketsRemaining} wicket${wicketsRemaining === 1 ? '' : 's'}`;
  }
  if (innings2Runs === innings1Runs) {
    return 'Match Tied';
  }
  const margin = innings1Runs - innings2Runs;
  return `${battingFirstTeamName} won by ${margin} run${margin === 1 ? '' : 's'}`;
}
