export function requiredRunRate(
  targetRuns: number | null | undefined,
  runs: number,
  legalBalls: number,
): number | null {
  if (!targetRuns || targetRuns <= 0) return null;
  const remainingRuns = Math.max(0, targetRuns - runs);
  const remainingBalls = Math.max(0, 120 - legalBalls);
  if (remainingBalls <= 0) return remainingRuns > 0 ? remainingRuns : 0;
  return Number(((remainingRuns * 6) / remainingBalls).toFixed(2));
}

export function buildInsightSentence(input: {
  battingCode: string;
  battingTeamName: string;
  crr: number;
  status: string;
  currentInnings: number;
  targetRuns?: number | null;
  runs: number;
  legalBalls: number;
  partnership?: { runs: number; balls: number } | null;
  resultText?: string | null;
}): string {
  if (input.status === 'SCHEDULED') {
    return 'Match has not started yet. Insights will update after the first delivery.';
  }
  if (input.status === 'COMPLETED' && input.resultText) {
    return input.resultText;
  }
  if (input.status === 'INNINGS_BREAK') {
    return `${input.battingCode} innings is complete. Insights will resume when the chase begins.`;
  }

  const remainingRuns =
    input.targetRuns && input.targetRuns > 0
      ? Math.max(0, input.targetRuns - input.runs)
      : null;
  const remainingBalls = Math.max(0, 120 - input.legalBalls);

  if (input.currentInnings === 2 && remainingRuns !== null) {
    if (remainingRuns === 0) {
      return `${input.battingTeamName} have reached the target.`;
    }
    return `${input.battingTeamName} need ${remainingRuns} run${remainingRuns === 1 ? '' : 's'} from ${remainingBalls} ball${remainingBalls === 1 ? '' : 's'}.`;
  }

  const partnershipBit = input.partnership
    ? ` Current partnership is ${input.partnership.runs} from ${input.partnership.balls} balls.`
    : '';
  return `${input.battingCode} are scoring at ${input.crr.toFixed(2)} runs per over.${partnershipBit}`;
}
