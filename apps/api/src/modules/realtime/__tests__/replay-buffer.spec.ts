import { describe, expect, it } from 'vitest';
import type { WsBallEvent, WsChatMessageEvent, WsCommentaryUpdateEvent } from '@krikbuzz/shared-types';
import { drainReplayBuffer } from '../replay-buffer';

function makeBall(seq: number): WsBallEvent {
  return {
    type: 'ball',
    seq,
    matchId: 'demo',
    innings: 1,
    over: 1,
    ball: ((seq - 1) % 6) + 1,
    runs: 1,
    batterRuns: 1,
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
      runs: seq,
      wickets: 0,
      legalBalls: seq,
      oversDisplay: `0.${seq % 6}`,
      crr: 6,
    },
    timestamp: new Date().toISOString(),
  };
}

describe('drainReplayBuffer', () => {
  it('deduplicates overlapping replayed balls and forwards strictly newer balls in order', () => {
    const buffer = [makeBall(4), makeBall(5), makeBall(6), makeBall(7)];
    const result = drainReplayBuffer(buffer, 5);

    expect(result.droppedDuplicates).toBe(2);
    expect(result.gapsDetected).toBe(0);
    expect(result.lastSentSeq).toBe(7);
    expect(result.eventsToSend.map((e) => (e.type === 'ball' ? e.seq : -1))).toEqual([6, 7]);
  });

  it('preserves non-ball events (chat_message, commentary_update) in arrival order', () => {
    const chat: WsChatMessageEvent = {
      type: 'chat_message',
      matchId: 'demo',
      message: {
        id: 'm1',
        userId: 'u1',
        userName: 'Fan',
        text: 'Six!',
        createdAt: new Date().toISOString(),
      },
    };
    const comm: WsCommentaryUpdateEvent = {
      type: 'commentary_update',
      matchId: 'demo',
      ballId: 'ball-5',
      seq: 5,
      text: 'Driven through covers.',
      status: 'COMPLETED',
      source: 'ai',
      timestamp: new Date().toISOString(),
    };

    const result = drainReplayBuffer([makeBall(5), comm, makeBall(6), chat], 5);
    expect(result.droppedDuplicates).toBe(1);
    expect(result.gapsDetected).toBe(0);
    expect(result.lastSentSeq).toBe(6);
    expect(result.eventsToSend.map((e) => e.type)).toEqual([
      'commentary_update',
      'ball',
      'chat_message',
    ]);
  });

  it('detects sequence gaps when a buffered ball skips ahead of lastSentSeq + 1', () => {
    const result = drainReplayBuffer([makeBall(8)], 5);
    expect(result.gapsDetected).toBe(1);
    expect(result.lastSentSeq).toBe(8);
    expect(result.eventsToSend).toHaveLength(1);
  });

  it('handles empty buffer cleanly', () => {
    const result = drainReplayBuffer([], 10);
    expect(result.eventsToSend).toEqual([]);
    expect(result.lastSentSeq).toBe(10);
    expect(result.droppedDuplicates).toBe(0);
    expect(result.gapsDetected).toBe(0);
  });
});
