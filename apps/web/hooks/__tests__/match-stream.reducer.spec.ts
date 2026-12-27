import { describe, expect, it } from 'vitest';
import type { WsBallEvent, WsCommentaryUpdateEvent } from '@krikbuzz/shared-types';
import type { MatchStateDto } from '../../lib/api-client';
import { formatDeliveryOverBall } from '../../lib/format-delivery';
import {
  buildSnapshotFromStream,
  INITIAL_MATCH_STREAM_STATE,
  matchStreamReducer,
} from '../match-stream.reducer';

const BASE_STATE_DTO: MatchStateDto = {
  match: {
    id: 'match-1',
    slug: 'demo',
    title: 'IND vs AUS',
    venue: 'Wankhede Stadium',
    format: 'T20',
    status: 'LIVE',
    currentInnings: 1,
    lastSeq: 0,
    simulationActive: true,
    simulationIntervalMs: 2500,
    homeTeam: { id: 't1', code: 'IND', name: 'India' },
    awayTeam: { id: 't2', code: 'AUS', name: 'Australia' },
    scoreboard: {
      battingTeamCode: 'IND',
      bowlingTeamCode: 'AUS',
      runs: 0,
      wickets: 0,
      legalBalls: 0,
      oversDisplay: '0.0',
      crr: 0,
      targetRuns: null,
    },
    resultText: null,
    activePlayers: {
      striker: { id: 'p1', name: 'Rohit Sharma', runs: 0, ballsFaced: 0 },
      nonStriker: { id: 'p2', name: 'Virat Kohli', runs: 0, ballsFaced: 0 },
      bowler: { id: 'b1', name: 'Mitchell Starc' },
    },
    partnership: { runs: 0, balls: 0 },
  },
  lastSeq: 0,
  currentOverNumber: 1,
  currentOverDeliveries: [],
  nextOpenPredictionOver: 1,
  recentBalls: [],
  summaries: [],
};

function makeFeedBall(
  seq: number,
  overrides: Partial<MatchStateDto['recentBalls'][number]> = {},
): MatchStateDto['recentBalls'][number] {
  return {
    id: `b-${seq}`,
    seq,
    matchId: 'demo',
    innings: 1,
    over: 1,
    ball: seq,
    batterRuns: 4,
    extras: 0,
    extraType: 'NONE',
    runs: 4,
    isLegal: true,
    wicket: false,
    wicketType: 'NONE',
    striker: { id: 'p1', name: 'Rohit Sharma' },
    bowler: { id: 'b1', name: 'Mitchell Starc' },
    commentary: null,
    timestamp: new Date().toISOString(),
    ...overrides,
  };
}

function makeBallEvent(seq: number, overrides: Partial<WsBallEvent> = {}): WsBallEvent {
  return {
    type: 'ball',
    seq,
    matchId: 'demo',
    innings: 1,
    over: 1,
    ball: seq,
    runs: 4,
    batterRuns: 4,
    extras: 0,
    extraType: 'NONE',
    isLegal: true,
    wicket: false,
    wicketType: 'NONE',
    strikerId: 'p1',
    strikerName: 'Rohit Sharma',
    bowlerId: 'b1',
    bowlerName: 'Mitchell Starc',
    commentary: null,
    scoreboard: {
      battingTeamCode: 'IND',
      bowlingTeamCode: 'AUS',
      runs: seq * 4,
      wickets: 0,
      legalBalls: seq,
      oversDisplay: `0.${seq}`,
      crr: 24,
    },
    timestamp: new Date().toISOString(),
    ...overrides,
  };
}

describe('formatDeliveryOverBall', () => {
  it('maps stored 1-indexed overs onto scoreboard display labels', () => {
    expect(formatDeliveryOverBall(1, 1)).toBe('0.1');
    expect(formatDeliveryOverBall(1, 6)).toBe('0.6');
    expect(formatDeliveryOverBall(2, 1)).toBe('1.1');
  });
});

describe('matchStreamReducer', () => {
  it('hydrates initial state, locks Over 1 immediately on delivery #1, and deduplicates duplicate seq', () => {
    let state = matchStreamReducer(INITIAL_MATCH_STREAM_STATE, {
      type: 'HYDRATE_STATE',
      payload: BASE_STATE_DTO,
    });
    expect(state.nextOpenPredictionOver).toBe(1);
    expect(state.lastProcessedSeq).toBe(0);

    // Ball 1 arrives -> Over 1 locks, next open over advances to Over 2
    state = matchStreamReducer(state, { type: 'APPLY_BALL', payload: makeBallEvent(1) });
    expect(state.lastProcessedSeq).toBe(1);
    expect(state.nextOpenPredictionOver).toBe(2);
    expect(state.balls).toHaveLength(1);
    expect(state.match?.scoreboard?.runs).toBe(4);
    expect(state.lastAnnouncement).toContain('Over 0.1');
    expect(state.match?.activePlayers?.striker?.id).toBe('p1');
    expect(state.match?.activePlayers?.nonStriker?.id).toBe('p2');

    // Duplicate ball 1 is ignored idempotently
    const afterDup = matchStreamReducer(state, { type: 'APPLY_BALL', payload: makeBallEvent(1) });
    expect(afterDup).toBe(state);
  });

  it('orders balls reverse-chronologically and patches commentary_update in place without reordering', () => {
    let state = matchStreamReducer(INITIAL_MATCH_STREAM_STATE, {
      type: 'HYDRATE_STATE',
      payload: BASE_STATE_DTO,
    });
    state = matchStreamReducer(state, { type: 'APPLY_BALL', payload: makeBallEvent(1) });
    state = matchStreamReducer(state, { type: 'APPLY_BALL', payload: makeBallEvent(2) });
    expect(state.balls.map((b) => b.seq)).toEqual([2, 1]);
    expect(state.balls[1]?.commentary?.status).toBe('PENDING');

    const patch: WsCommentaryUpdateEvent = {
      type: 'commentary_update',
      matchId: 'demo',
      ballId: 'b-1',
      seq: 1,
      text: 'FOUR! Rohit Sharma scores 4 runs off Mitchell Starc; score 4/0.',
      status: 'COMPLETED',
      source: 'ai',
      timestamp: new Date().toISOString(),
    };
    state = matchStreamReducer(state, { type: 'PATCH_COMMENTARY', payload: patch });

    // Order unchanged ([2, 1]) and seq 1 commentary patched in place
    expect(state.balls.map((b) => b.seq)).toEqual([2, 1]);
    expect(state.balls[1]?.commentary?.text).toContain('FOUR!');
    expect(state.balls[1]?.commentary?.status).toBe('COMPLETED');
    expect(state.balls[1]?.commentary?.source).toBe('ai');
  });

  it('merges gap-heal balls without duplicates and advances lastProcessedSeq', () => {
    let state = matchStreamReducer(INITIAL_MATCH_STREAM_STATE, {
      type: 'HYDRATE_STATE',
      payload: BASE_STATE_DTO,
    });
    state = matchStreamReducer(state, { type: 'APPLY_BALL', payload: makeBallEvent(1) });

    state = matchStreamReducer(state, {
      type: 'MERGE_BALLS',
      payload: [
        {
          id: 'b-1',
          seq: 1,
          matchId: 'demo',
          innings: 1,
          over: 1,
          ball: 1,
          batterRuns: 4,
          extras: 0,
          extraType: 'NONE',
          runs: 4,
          isLegal: true,
          wicket: false,
          wicketType: 'NONE',
          striker: { id: 'p1', name: 'Rohit Sharma' },
          bowler: { id: 'b1', name: 'Mitchell Starc' },
          commentary: null,
          timestamp: new Date().toISOString(),
        },
        {
          id: 'b-2',
          seq: 2,
          matchId: 'demo',
          innings: 1,
          over: 1,
          ball: 2,
          batterRuns: 6,
          extras: 0,
          extraType: 'NONE',
          runs: 6,
          isLegal: true,
          wicket: false,
          wicketType: 'NONE',
          striker: { id: 'p1', name: 'Rohit Sharma' },
          bowler: { id: 'b1', name: 'Mitchell Starc' },
          commentary: null,
          timestamp: new Date().toISOString(),
        },
      ],
    });

    expect(state.lastProcessedSeq).toBe(2);
    expect(state.balls.map((b) => b.seq)).toEqual([2, 1]);
  });

  it('does not overwrite crease from a ball event; server refresh supplies the post-delivery crease', () => {
    let state = matchStreamReducer(INITIAL_MATCH_STREAM_STATE, {
      type: 'HYDRATE_STATE',
      payload: BASE_STATE_DTO,
    });

    state = matchStreamReducer(state, {
      type: 'APPLY_BALL',
      payload: makeBallEvent(1, {
        runs: 1,
        batterRuns: 1,
        wicket: false,
        strikerId: 'p1',
        strikerName: 'Rohit Sharma',
      }),
    });

    expect(state.match?.activePlayers?.striker).toEqual({
      id: 'p1',
      name: 'Rohit Sharma',
      runs: 0,
      ballsFaced: 0,
    });
    expect(state.match?.activePlayers?.nonStriker).toEqual({
      id: 'p2',
      name: 'Virat Kohli',
      runs: 0,
      ballsFaced: 0,
    });
    expect(state.match?.scoreboard?.runs).toBe(4);

    state = matchStreamReducer(state, {
      type: 'REFRESH_MATCH_DETAIL',
      payload: {
        ...BASE_STATE_DTO.match,
        lastSeq: 1,
        scoreboard: {
          ...BASE_STATE_DTO.match.scoreboard!,
          runs: 1,
          legalBalls: 1,
          oversDisplay: '0.1',
          crr: 6,
        },
        activePlayers: {
          striker: { id: 'p2', name: 'Virat Kohli', runs: 0, ballsFaced: 0 },
          nonStriker: { id: 'p1', name: 'Rohit Sharma', runs: 1, ballsFaced: 1 },
          bowler: { id: 'b1', name: 'Mitchell Starc' },
        },
        partnership: { runs: 1, balls: 1 },
      },
    });

    expect(state.match?.activePlayers?.striker?.id).toBe('p2');
    expect(state.match?.activePlayers?.nonStriker?.runs).toBe(1);
    expect(state.match?.partnership).toEqual({ runs: 1, balls: 1 });
    expect(state.balls).toHaveLength(1);
  });

  it('backfills older deliveries after hydrate without rewinding lastProcessedSeq', () => {
    let state = matchStreamReducer(INITIAL_MATCH_STREAM_STATE, {
      type: 'HYDRATE_STATE',
      payload: {
        ...BASE_STATE_DTO,
        lastSeq: 5,
        match: { ...BASE_STATE_DTO.match, lastSeq: 5 },
        recentBalls: [makeFeedBall(4), makeFeedBall(5)],
      },
    });
    expect(state.lastProcessedSeq).toBe(5);
    expect(state.balls.map((b) => b.seq)).toEqual([5, 4]);

    state = matchStreamReducer(state, {
      type: 'MERGE_BALLS',
      payload: [1, 2, 3, 4, 5].map((seq) => makeFeedBall(seq)),
    });

    expect(state.lastProcessedSeq).toBe(5);
    expect(state.balls.map((b) => b.seq)).toEqual([5, 4, 3, 2, 1]);
  });

  it('keeps previously backfilled history when the same match hydrates again', () => {
    let state = matchStreamReducer(INITIAL_MATCH_STREAM_STATE, {
      type: 'HYDRATE_STATE',
      payload: {
        ...BASE_STATE_DTO,
        lastSeq: 3,
        match: { ...BASE_STATE_DTO.match, lastSeq: 3 },
        recentBalls: [makeFeedBall(2), makeFeedBall(3)],
      },
    });
    state = matchStreamReducer(state, {
      type: 'MERGE_BALLS',
      payload: [makeFeedBall(1), makeFeedBall(2), makeFeedBall(3)],
    });

    state = matchStreamReducer(state, {
      type: 'HYDRATE_STATE',
      payload: {
        ...BASE_STATE_DTO,
        lastSeq: 3,
        match: { ...BASE_STATE_DTO.match, lastSeq: 3 },
        recentBalls: [makeFeedBall(2), makeFeedBall(3)],
      },
    });

    expect(state.balls.map((b) => b.seq)).toEqual([3, 2, 1]);
    expect(state.lastProcessedSeq).toBe(3);
  });

  it('fills pending commentary from a later history merge', () => {
    let state = matchStreamReducer(INITIAL_MATCH_STREAM_STATE, {
      type: 'HYDRATE_STATE',
      payload: {
        ...BASE_STATE_DTO,
        lastSeq: 1,
        match: { ...BASE_STATE_DTO.match, lastSeq: 1 },
        recentBalls: [
          makeFeedBall(1, {
            commentary: { text: null, status: 'PENDING', source: null },
          }),
        ],
      },
    });

    state = matchStreamReducer(state, {
      type: 'MERGE_BALLS',
      payload: [
        makeFeedBall(1, {
          commentary: {
            text: 'FOUR! Rohit Sharma scores 4 runs off Mitchell Starc.',
            status: 'COMPLETED',
            source: 'ai',
          },
        }),
      ],
    });

    expect(state.balls[0]?.commentary?.text).toContain('FOUR!');
    expect(state.balls[0]?.commentary?.status).toBe('COMPLETED');
  });

  it('persists the full commentary feed in the offline snapshot', () => {
    let state = matchStreamReducer(INITIAL_MATCH_STREAM_STATE, {
      type: 'HYDRATE_STATE',
      payload: {
        ...BASE_STATE_DTO,
        lastSeq: 3,
        match: { ...BASE_STATE_DTO.match, lastSeq: 3 },
        recentBalls: [makeFeedBall(2), makeFeedBall(3)],
      },
    });
    state = matchStreamReducer(state, {
      type: 'MERGE_BALLS',
      payload: [makeFeedBall(1), makeFeedBall(2), makeFeedBall(3)],
    });

    const snapshot = buildSnapshotFromStream(state);
    expect(snapshot?.recentBalls.map((b) => b.seq)).toEqual([1, 2, 3]);
  });
});
