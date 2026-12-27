import { describe, expect, it } from 'vitest';
import type { BallFeedItemDto } from '../api-client';
import { battingCodeForInnings, buildBallScoreLookup } from '../commentary-score';

function ball(partial: Partial<BallFeedItemDto> & Pick<BallFeedItemDto, 'seq' | 'innings' | 'runs' | 'isLegal'>): BallFeedItemDto {
  return {
    id: `ball-${partial.seq}`,
    matchId: 'm1',
    over: 1,
    ball: partial.seq,
    batterRuns: partial.runs,
    extras: 0,
    extraType: 'NONE',
    wicket: false,
    wicketType: 'NONE',
    striker: { id: 's', name: 'Striker' },
    bowler: { id: 'b', name: 'Bowler' },
    commentary: null,
    timestamp: '2026-01-01T00:00:00.000Z',
    ...partial,
  };
}

describe('buildBallScoreLookup', () => {
  it('accumulates innings runs, wickets, and overs from oldest to newest', () => {
    const lookup = buildBallScoreLookup([
      ball({ seq: 3, innings: 1, runs: 4, isLegal: true, batterRuns: 4 }),
      ball({ seq: 2, innings: 1, runs: 1, isLegal: false, extraType: 'WIDE' }),
      ball({ seq: 1, innings: 1, runs: 0, isLegal: true, wicket: true }),
    ]);

    expect(lookup.get(1)).toEqual({
      runs: 0,
      wickets: 1,
      legalBalls: 1,
      oversDisplay: '0.1',
    });
    expect(lookup.get(2)).toEqual({
      runs: 1,
      wickets: 1,
      legalBalls: 1,
      oversDisplay: '0.1',
    });
    expect(lookup.get(3)).toEqual({
      runs: 5,
      wickets: 1,
      legalBalls: 2,
      oversDisplay: '0.2',
    });
  });
});

describe('battingCodeForInnings', () => {
  it('uses the current batting side and the opposite side for the other innings', () => {
    expect(battingCodeForInnings(2, 2, 'AUS', 'IND', 'AUS')).toBe('AUS');
    expect(battingCodeForInnings(1, 2, 'AUS', 'IND', 'AUS')).toBe('IND');
  });
});
