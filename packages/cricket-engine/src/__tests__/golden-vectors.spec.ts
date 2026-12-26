import { describe, expect, it } from 'vitest';
import {
  applyDelivery,
  calculatePredictionPoints,
  calculateRunRate,
  formatMatchResult,
  isPredictionOpenForOver,
  type BallEventInput,
  type BowlingCandidate,
  type InningsState,
} from '../index';

const BATTING_XI = [
  'bat-1',
  'bat-2',
  'bat-3',
  'bat-4',
  'bat-5',
  'bat-6',
  'bat-7',
  'bat-8',
  'bat-9',
  'bat-10',
  'bat-11',
];

const BOWLERS: BowlingCandidate[] = [
  { playerId: 'bowl-1', legalBallsBowled: 0 },
  { playerId: 'bowl-2', legalBallsBowled: 0 },
  { playerId: 'bowl-3', legalBallsBowled: 0 },
  { playerId: 'bowl-4', legalBallsBowled: 0 },
  { playerId: 'bowl-5', legalBallsBowled: 0 },
];

function createInitialState(overrides: Partial<InningsState> = {}): InningsState {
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
    ...overrides,
  };
}

describe('6 Golden Test Vectors (docs/03-cricket-domain.md Section 8)', () => {
  it('Vector 1: Wide Over (1, 4, Wd, 0, 6, 2, 1) -> 15/0 in 1.0 overs, CRR 15.00', () => {
    let state = createInitialState();
    const deliveries: Array<Pick<BallEventInput, 'batterRuns' | 'extras' | 'extraType'>> = [
      { batterRuns: 1, extras: 0, extraType: 'NONE' },
      { batterRuns: 4, extras: 0, extraType: 'NONE' },
      { batterRuns: 0, extras: 1, extraType: 'WIDE' },
      { batterRuns: 0, extras: 0, extraType: 'NONE' },
      { batterRuns: 6, extras: 0, extraType: 'NONE' },
      { batterRuns: 2, extras: 0, extraType: 'NONE' },
      { batterRuns: 1, extras: 0, extraType: 'NONE' },
    ];

    let result = applyDelivery(
      state,
      {
        innings: 1,
        ...deliveries[0]!,
        isWicket: false,
        wicketType: 'NONE',
        strikerId: state.strikerId,
        nonStrikerId: state.nonStrikerId,
        bowlerId: state.currentBowlerId,
      },
      BATTING_XI,
      BOWLERS,
    );
    state = result.nextInningsState;

    for (let i = 1; i < deliveries.length; i++) {
      result = applyDelivery(
        state,
        {
          innings: 1,
          ...deliveries[i]!,
          isWicket: false,
          wicketType: 'NONE',
          strikerId: state.strikerId,
          nonStrikerId: state.nonStrikerId,
          bowlerId: state.currentBowlerId,
        },
        BATTING_XI,
        BOWLERS,
      );
      state = result.nextInningsState;

      if (i === 5) {
        expect(result.scoreboard).toEqual({
          runs: 14,
          wickets: 0,
          legalBalls: 5,
          oversDisplay: '0.5',
          crr: 16.8,
        });
        expect(result.overCompleted).toBe(false);
      }
    }

    expect(result.scoreboard).toEqual({
      runs: 15,
      wickets: 0,
      legalBalls: 6,
      oversDisplay: '1.0',
      crr: 15,
    });
    expect(result.overCompleted).toBe(true);
    expect(state.currentBowlerId).not.toBe('bowl-1');
  });

  it('Vector 2: Zero Legal Balls (Wide on delivery 1) -> CRR 0, overs 0.0, Over 1 locked', () => {
    const state = createInitialState();
    const res = applyDelivery(
      state,
      {
        innings: 1,
        batterRuns: 0,
        extras: 1,
        extraType: 'WIDE',
        isWicket: false,
        wicketType: 'NONE',
        strikerId: state.strikerId,
        nonStrikerId: state.nonStrikerId,
        bowlerId: state.currentBowlerId,
      },
      BATTING_XI,
      BOWLERS,
    );

    expect(res.isLegal).toBe(false);
    expect(res.scoreboard).toEqual({
      runs: 1,
      wickets: 0,
      legalBalls: 0,
      oversDisplay: '0.0',
      crr: 0,
    });
    expect(calculateRunRate(1, 0)).toBe(0);
    expect(
      isPredictionOpenForOver({
        targetInnings: 1,
        targetOver: 1,
        currentInnings: 1,
        recordedDeliveriesInTargetOver: 1,
        inningsCompleted: false,
      }),
    ).toBe(false);
  });

  it('Vector 3: Bye / Leg-Bye (2 byes) -> team +2, bowlerConceded 0, legalBalls +1, no strike rotation', () => {
    const state = createInitialState();
    const res = applyDelivery(
      state,
      {
        innings: 1,
        batterRuns: 0,
        extras: 2,
        extraType: 'BYE',
        isWicket: false,
        wicketType: 'NONE',
        strikerId: state.strikerId,
        nonStrikerId: state.nonStrikerId,
        bowlerId: state.currentBowlerId,
      },
      BATTING_XI,
      BOWLERS,
    );

    expect(res.isLegal).toBe(true);
    expect(res.totalRuns).toBe(2);
    expect(res.bowlerConcededRuns).toBe(0);
    expect(res.nextInningsState.legalBalls).toBe(1);
    expect(res.nextInningsState.strikerId).toBe('bat-1');
  });

  it('Vector 4: No-Ball + Four -> totalRuns 5, bowlerConceded 5, isLegal false, legalBalls unchanged', () => {
    const state = createInitialState({ legalBalls: 10 });
    const res = applyDelivery(
      state,
      {
        innings: 1,
        batterRuns: 4,
        extras: 1,
        extraType: 'NO_BALL',
        isWicket: false,
        wicketType: 'NONE',
        strikerId: state.strikerId,
        nonStrikerId: state.nonStrikerId,
        bowlerId: state.currentBowlerId,
      },
      BATTING_XI,
      BOWLERS,
    );

    expect(res.totalRuns).toBe(5);
    expect(res.bowlerConcededRuns).toBe(5);
    expect(res.isLegal).toBe(false);
    expect(res.nextInningsState.legalBalls).toBe(10);
  });

  it('Vector 5: Mid-Over Innings End (10th wicket at 19.3) -> inningsCompleted true, Over 20 scored against 4 runs', () => {
    const state = createInitialState({
      totalRuns: 160,
      wickets: 9,
      legalBalls: 116, // 19.2
      strikerId: 'bat-10',
      nonStrikerId: 'bat-11',
      nextBatterIndex: 11,
    });

    const res = applyDelivery(
      state,
      {
        innings: 1,
        batterRuns: 0,
        extras: 0,
        extraType: 'NONE',
        isWicket: true,
        wicketType: 'BOWLED',
        strikerId: 'bat-10',
        nonStrikerId: 'bat-11',
        bowlerId: 'bowl-1',
        dismissedPlayerId: 'bat-10',
      },
      BATTING_XI,
      BOWLERS,
    );

    expect(res.overNumber).toBe(20);
    expect(res.ballNumber).toBe(3);
    expect(res.inningsCompleted).toBe(true);
    expect(res.nextInningsState.wickets).toBe(10);
    expect(calculatePredictionPoints('0-5', 4)).toEqual({
      actualBucket: '0-5',
      points: 10,
    });
  });

  it('Vector 6: Chasing Target Exact Win (148/4 + SIX vs target 151) -> inningsCompleted true, Australia won by 6 wickets', () => {
    const state = createInitialState({
      inningsNumber: 2,
      battingTeamId: 'AUS',
      bowlingTeamId: 'IND',
      totalRuns: 148,
      wickets: 4,
      legalBalls: 102,
      targetRuns: 151,
    });

    const res = applyDelivery(
      state,
      {
        innings: 2,
        batterRuns: 6,
        extras: 0,
        extraType: 'NONE',
        isWicket: false,
        wicketType: 'NONE',
        strikerId: state.strikerId,
        nonStrikerId: state.nonStrikerId,
        bowlerId: state.currentBowlerId,
      },
      BATTING_XI,
      BOWLERS,
    );

    expect(res.nextInningsState.totalRuns).toBe(154);
    expect(res.inningsCompleted).toBe(true);
    expect(
      formatMatchResult({
        innings1Runs: 150,
        innings2Runs: res.nextInningsState.totalRuns,
        innings2Wickets: res.nextInningsState.wickets,
        battingFirstTeamName: 'India',
        chasingTeamName: 'Australia',
      }),
    ).toBe('Australia won by 6 wickets');
  });
});
