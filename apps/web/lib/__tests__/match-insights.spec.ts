import { describe, expect, it } from 'vitest';
import { buildInsightSentence, requiredRunRate } from '../match-insights';

describe('requiredRunRate', () => {
  it('returns null without a target and computes chase RRR otherwise', () => {
    expect(requiredRunRate(null, 118, 62)).toBeNull();
    expect(requiredRunRate(161, 80, 60)).toBe(8.1);
  });
});

describe('buildInsightSentence', () => {
  it('describes first-innings scoring without inventing a required rate', () => {
    expect(
      buildInsightSentence({
        battingCode: 'AFR',
        battingTeamName: 'Africa',
        crr: 11.42,
        status: 'LIVE',
        currentInnings: 1,
        runs: 118,
        legalBalls: 62,
        partnership: { runs: 96, balls: 54 },
      }),
    ).toBe('AFR are scoring at 11.42 runs per over. Current partnership is 96 from 54 balls.');
  });

  it('describes the chase in innings 2', () => {
    expect(
      buildInsightSentence({
        battingCode: 'AUS',
        battingTeamName: 'Australia',
        crr: 10,
        status: 'LIVE',
        currentInnings: 2,
        targetRuns: 161,
        runs: 152,
        legalBalls: 110,
      }),
    ).toBe('Australia need 9 runs from 10 balls.');
  });
});
