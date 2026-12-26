import { describe, expect, it } from 'vitest';
import {
  applyDelivery,
  createPrng,
  generateSimulatedDelivery,
  type BowlingCandidate,
  type InningsState,
} from '../index';

const BATTING_XI = Array.from({ length: 11 }, (_, i) => `bat-${i + 1}`);
const BOWLER_IDS = ['bowl-1', 'bowl-2', 'bowl-3', 'bowl-4', 'bowl-5'];

function makeState(): InningsState {
  return {
    inningsNumber: 1,
    battingTeamId: 'IND',
    bowlingTeamId: 'AUS',
    totalRuns: 0,
    wickets: 0,
    legalBalls: 0,
    strikerId: 'bat-1',
    nonStrikerId: 'bat-2',
    currentBowlerId: 'bowl-1',
    lastOverBowlerId: null,
    nextBatterIndex: 2,
    targetRuns: null,
    isCompleted: false,
  };
}

describe('Seeded T20 simulator', () => {
  it('produces identical delivery sequences for the same seed and completes an innings validly', () => {
    const runInnings = (seed: number) => {
      const rng = createPrng(seed);
      let state = makeState();
      const bowlerBalls = new Map<string, number>(BOWLER_IDS.map((id) => [id, 0]));
      let deliveries = 0;

      while (!state.isCompleted && deliveries < 300) {
        const ball = generateSimulatedDelivery(state, rng);
        const candidates: BowlingCandidate[] = BOWLER_IDS.map((playerId) => ({
          playerId,
          legalBallsBowled: bowlerBalls.get(playerId) ?? 0,
        }));
        const res = applyDelivery(state, ball, BATTING_XI, candidates);
        if (res.isLegal) {
          bowlerBalls.set(ball.bowlerId, (bowlerBalls.get(ball.bowlerId) ?? 0) + 1);
        }
        state = res.nextInningsState;
        deliveries += 1;
      }

      return { totalRuns: state.totalRuns, wickets: state.wickets, legalBalls: state.legalBalls, deliveries };
    };

    const runA = runInnings(42);
    const runB = runInnings(42);

    expect(runA).toEqual(runB);
    expect(runA.legalBalls).toBeLessThanOrEqual(120);
    expect(runA.wickets).toBeLessThanOrEqual(10);
    expect(runA.legalBalls === 120 || runA.wickets === 10).toBe(true);
  });
});
