import type { WsServerEvent } from '@krikbuzz/shared-types';

export interface DrainBufferResult {
  eventsToSend: WsServerEvent[];
  lastSentSeq: number;
  droppedDuplicates: number;
  gapsDetected: number;
}

/**
 * Pure deduplication & ordering drain for events buffered during historical WS replay.
 * - Drops `ball` events whose `seq <= lastSentSeq` (already covered by PostgreSQL replay).
 * - Preserves non-ball events (`commentary_update`, `chat_message`, `leaderboard_update`, `innings_summary`)
 *   in arrival order.
 * - Counts unexpected sequence gaps (`seq > lastSentSeq + 1` once a baseline seq is known).
 */
export function drainReplayBuffer(
  liveBuffer: readonly WsServerEvent[],
  initialLastSentSeq: number,
): DrainBufferResult {
  const eventsToSend: WsServerEvent[] = [];
  let lastSentSeq = initialLastSentSeq;
  let droppedDuplicates = 0;
  let gapsDetected = 0;

  for (const event of liveBuffer) {
    if (event.type === 'ball') {
      if (event.seq <= lastSentSeq) {
        droppedDuplicates += 1;
        continue;
      }
      if (event.seq > lastSentSeq + 1) {
        gapsDetected += 1;
      }
      lastSentSeq = event.seq;
      eventsToSend.push(event);
    } else {
      eventsToSend.push(event);
    }
  }

  return {
    eventsToSend,
    lastSentSeq,
    droppedDuplicates,
    gapsDetected,
  };
}
