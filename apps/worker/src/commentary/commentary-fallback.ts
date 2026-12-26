export interface CommentaryBallFacts {
  innings: number;
  over: number;
  ball: number;
  striker: string;
  bowler: string;
  batterRuns: number;
  extras: number;
  extraType: 'NONE' | 'WIDE' | 'NO_BALL' | 'BYE' | 'LEG_BYE';
  totalRuns: number;
  isWicket: boolean;
  wicketType: 'NONE' | 'BOWLED' | 'CAUGHT' | 'LBW' | 'RUN_OUT' | 'STUMPED';
  dismissedPlayer: string | null;
  teamScore: string;
  oversDisplay: string;
}

/**
 * Deterministic grounded commentary fallback guaranteeing zero blank balls
 * when external LLM providers fail after 3 retry attempts.
 */
export function generateDeterministicCommentary(facts: CommentaryBallFacts): string {
  const {
    striker,
    bowler,
    batterRuns,
    extras,
    extraType,
    totalRuns,
    isWicket,
    wicketType,
    teamScore,
    oversDisplay,
  } = facts;

  if (isWicket) {
    const method = wicketType.toLowerCase().replace('_', ' ');
    return `Wicket! ${striker} is out (${method}) off ${bowler}; score moves to ${teamScore} (${oversDisplay}).`;
  }

  if (extraType === 'WIDE' || extraType === 'NO_BALL') {
    const label = extraType === 'WIDE' ? 'Wide' : 'No-ball';
    return `${label} from ${bowler}, ${totalRuns} run${totalRuns === 1 ? '' : 's'} added; score ${teamScore}.`;
  }

  if (extraType === 'BYE' || extraType === 'LEG_BYE') {
    const label = extraType === 'BYE' ? 'bye' : 'leg-bye';
    return `${extras} ${label}${extras === 1 ? '' : 's'} off ${bowler} to ${striker}; score ${teamScore}.`;
  }

  if (batterRuns === 6 || batterRuns === 4) {
    const boundary = batterRuns === 6 ? 'SIX' : 'FOUR';
    return `${boundary}! ${striker} scores ${batterRuns} runs off ${bowler}; score ${teamScore}.`;
  }

  const runsLabel =
    batterRuns === 0
      ? 'Dot ball'
      : `${batterRuns} run${batterRuns === 1 ? '' : 's'}`;
  return `${runsLabel} to ${striker} off ${bowler}; score ${teamScore} (${oversDisplay}).`;
}
