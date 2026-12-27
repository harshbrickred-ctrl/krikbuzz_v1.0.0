import type {
  LeaderboardEntryDto,
  WsBallEvent,
  WsChatMessageEvent,
  WsCommentaryUpdateEvent,
  WsInningsSummaryEvent,
  WsLeaderboardUpdateEvent,
} from '@krikbuzz/shared-types';
import type {
  BallFeedItemDto,
  ChatMessageDto,
  InningsSummaryItemDto,
  MatchDetailDto,
  MatchStateDto,
} from '../lib/api-client';
import { formatDeliveryOverBall } from '../lib/format-delivery';

const MAX_FEED_BALLS = 300;
const MAX_OVERS_T20 = 20;

export interface MatchStreamState {
  match: MatchDetailDto | null;
  lastProcessedSeq: number;
  currentOverNumber: number;
  currentOverDeliveries: BallFeedItemDto[];
  nextOpenPredictionOver: number | null;
  /** Reverse-chronological (newest seq first) for commentary feed display */
  balls: BallFeedItemDto[];
  summaries: InningsSummaryItemDto[];
  chatMessages: ChatMessageDto[];
  leaderboard: LeaderboardEntryDto[];
  leaderboardUpdatedAt: string | null;
  lastScoredOver: {
    innings: number;
    over: number;
    actualRuns: number;
    actualBucket: string;
  } | null;
  lastAnnouncement: string;
}

export const INITIAL_MATCH_STREAM_STATE: MatchStreamState = {
  match: null,
  lastProcessedSeq: 0,
  currentOverNumber: 1,
  currentOverDeliveries: [],
  nextOpenPredictionOver: 1,
  balls: [],
  summaries: [],
  chatMessages: [],
  leaderboard: [],
  leaderboardUpdatedAt: null,
  lastScoredOver: null,
  lastAnnouncement: '',
};

export type MatchStreamAction =
  | { type: 'HYDRATE_STATE'; payload: MatchStateDto }
  | { type: 'REFRESH_MATCH_DETAIL'; payload: MatchDetailDto }
  | { type: 'APPLY_BALL'; payload: WsBallEvent }
  | { type: 'MERGE_BALLS'; payload: BallFeedItemDto[] }
  | { type: 'PATCH_COMMENTARY'; payload: WsCommentaryUpdateEvent }
  | { type: 'SET_CHAT'; payload: ChatMessageDto[] }
  | { type: 'APPEND_CHAT'; payload: WsChatMessageEvent['message'] }
  | { type: 'SET_LEADERBOARD'; payload: { entries: LeaderboardEntryDto[]; updatedAt: string } }
  | { type: 'APPLY_LEADERBOARD_UPDATE'; payload: WsLeaderboardUpdateEvent }
  | { type: 'APPEND_SUMMARY'; payload: WsInningsSummaryEvent };

function wsBallToFeedItem(evt: WsBallEvent): BallFeedItemDto {
  return {
    id: `seq-${evt.seq}`,
    seq: evt.seq,
    matchId: evt.matchId,
    innings: evt.innings,
    over: evt.over,
    ball: evt.ball,
    batterRuns: evt.batterRuns,
    extras: evt.extras,
    extraType: evt.extraType,
    runs: evt.runs,
    isLegal: evt.isLegal,
    wicket: evt.wicket,
    wicketType: evt.wicketType,
    striker: { id: evt.strikerId, name: evt.strikerName },
    bowler: { id: evt.bowlerId, name: evt.bowlerName },
    commentary: evt.commentary
      ? {
          text: evt.commentary.text,
          status: 'COMPLETED',
          source: evt.commentary.source,
        }
      : {
          text: null,
          status: 'PENDING',
          source: null,
        },
    timestamp: evt.timestamp,
  };
}

function buildAnnouncement(evt: WsBallEvent): string {
  const outcome = evt.wicket
    ? `Wicket, ${evt.wicketType.toLowerCase().replace('_', ' ')}`
    : evt.extraType !== 'NONE'
      ? `${evt.extraType.toLowerCase().replace('_', ' ')}, ${evt.runs} run${evt.runs === 1 ? '' : 's'}`
      : evt.batterRuns === 0
        ? 'dot ball'
        : `${evt.batterRuns} run${evt.batterRuns === 1 ? '' : 's'}`;
  return `Over ${formatDeliveryOverBall(evt.over, evt.ball)}, ${outcome}. ${evt.scoreboard.battingTeamCode} ${evt.scoreboard.runs} for ${evt.scoreboard.wickets}.`;
}

function hasCompletedCommentary(ball: BallFeedItemDto): boolean {
  return Boolean(ball.commentary?.text) && ball.commentary?.status !== 'PENDING';
}

function mergeBallRecord(
  existing: BallFeedItemDto,
  incoming: BallFeedItemDto,
): BallFeedItemDto {
  if (hasCompletedCommentary(existing) || !hasCompletedCommentary(incoming)) {
    return existing;
  }
  return {
    ...existing,
    id: existing.id.startsWith('seq-') ? incoming.id : existing.id,
    commentary: incoming.commentary,
  };
}

function computeNextOpenOver(
  status: MatchDetailDto['status'],
  currentOverNumber: number,
  currentOverDeliveriesCount: number,
): number | null {
  if (status === 'COMPLETED') return null;
  if (currentOverDeliveriesCount === 0) return currentOverNumber;
  return currentOverNumber < MAX_OVERS_T20 ? currentOverNumber + 1 : null;
}

export function matchStreamReducer(
  state: MatchStreamState,
  action: MatchStreamAction,
): MatchStreamState {
  switch (action.type) {
    case 'HYDRATE_STATE': {
      const dto = action.payload;
      // recentBalls comes seq ASC from API; reverse to seq DESC for newest-first feed
      const incomingDesc = [...dto.recentBalls].sort((a, b) => b.seq - a.seq);
      const sameMatch =
        state.match !== null &&
        (state.match.id === dto.match.id || state.match.slug === dto.match.slug);

      let balls = incomingDesc;
      if (sameMatch && state.balls.length > 0) {
        const bySeq = new Map<number, BallFeedItemDto>();
        for (const ball of state.balls) bySeq.set(ball.seq, ball);
        for (const incoming of incomingDesc) {
          const existing = bySeq.get(incoming.seq);
          bySeq.set(incoming.seq, existing ? mergeBallRecord(existing, incoming) : incoming);
        }
        balls = Array.from(bySeq.values()).sort((a, b) => b.seq - a.seq);
      }

      return {
        ...state,
        match: dto.match,
        lastProcessedSeq: sameMatch
          ? Math.max(state.lastProcessedSeq, dto.lastSeq)
          : dto.lastSeq,
        currentOverNumber: dto.currentOverNumber,
        currentOverDeliveries: dto.currentOverDeliveries,
        nextOpenPredictionOver: dto.nextOpenPredictionOver,
        balls: balls.slice(0, MAX_FEED_BALLS),
        summaries: dto.summaries,
      };
    }

    case 'REFRESH_MATCH_DETAIL': {
      return {
        ...state,
        match: action.payload,
      };
    }

    case 'APPLY_BALL': {
      const evt = action.payload;
      // Idempotent deduplication: never re-apply already processed sequence numbers
      if (evt.seq <= state.lastProcessedSeq) {
        return state;
      }

      const feedItem = wsBallToFeedItem(evt);
      const nextBalls = [feedItem, ...state.balls.filter((b) => b.seq !== evt.seq)].slice(
        0,
        MAX_FEED_BALLS,
      );

      const nextOverNumber = Math.min(
        MAX_OVERS_T20,
        Math.floor(evt.scoreboard.legalBalls / 6) + 1,
      );

      // Deliveries in the active over (chronological ASC for CurrentOverStrip)
      const currentOverDeliveries = nextBalls
        .filter((b) => b.innings === evt.innings && b.over === nextOverNumber)
        .sort((a, b) => a.seq - b.seq);

      const prevMatch = state.match;
      const nextStatus =
        prevMatch?.status === 'SCHEDULED' || prevMatch?.status === 'INNINGS_BREAK'
          ? 'LIVE'
          : (prevMatch?.status ?? 'LIVE');

      const nextMatch: MatchDetailDto | null = prevMatch
        ? {
            ...prevMatch,
            status: nextStatus,
            currentInnings: evt.innings,
            lastSeq: evt.seq,
            scoreboard: {
              ...(prevMatch.scoreboard ?? {}),
              battingTeamCode: evt.scoreboard.battingTeamCode,
              bowlingTeamCode:
                evt.scoreboard.bowlingTeamCode ?? prevMatch.scoreboard?.bowlingTeamCode,
              runs: evt.scoreboard.runs,
              wickets: evt.scoreboard.wickets,
              legalBalls: evt.scoreboard.legalBalls,
              oversDisplay: evt.scoreboard.oversDisplay,
              crr: evt.scoreboard.crr,
              targetRuns: prevMatch.scoreboard?.targetRuns ?? null,
            },
            // Crease, batter figures, and partnership come from GET /state after persist.
            activePlayers: prevMatch.activePlayers,
            partnership: prevMatch.partnership,
          }
        : null;

      return {
        ...state,
        match: nextMatch,
        lastProcessedSeq: evt.seq,
        currentOverNumber: nextOverNumber,
        currentOverDeliveries,
        nextOpenPredictionOver: computeNextOpenOver(
          nextStatus,
          nextOverNumber,
          currentOverDeliveries.length,
        ),
        balls: nextBalls,
        lastAnnouncement: buildAnnouncement(evt),
      };
    }

    case 'MERGE_BALLS': {
      if (action.payload.length === 0) return state;
      const bySeq = new Map<number, BallFeedItemDto>();
      for (const b of state.balls) bySeq.set(b.seq, b);
      let maxSeq = state.lastProcessedSeq;
      for (const incoming of action.payload) {
        const existing = bySeq.get(incoming.seq);
        bySeq.set(incoming.seq, existing ? mergeBallRecord(existing, incoming) : incoming);
        if (incoming.seq > maxSeq) {
          maxSeq = incoming.seq;
        }
      }
      const mergedDesc = Array.from(bySeq.values())
        .sort((a, b) => b.seq - a.seq)
        .slice(0, MAX_FEED_BALLS);

      const activeInnings = state.match?.currentInnings ?? mergedDesc[0]?.innings ?? 1;
      const currentOverDeliveries = mergedDesc
        .filter((b) => b.innings === activeInnings && b.over === state.currentOverNumber)
        .sort((a, b) => a.seq - b.seq);

      return {
        ...state,
        lastProcessedSeq: maxSeq,
        balls: mergedDesc,
        currentOverDeliveries,
      };
    }

    case 'PATCH_COMMENTARY': {
      const evt = action.payload;
      let changed = false;
      const updated = state.balls.map((ball) => {
        if (ball.seq !== evt.seq) return ball;
        changed = true;
        return {
          ...ball,
          commentary: {
            text: evt.text,
            status: evt.status,
            source: evt.source,
          },
        };
      });
      return changed ? { ...state, balls: updated } : state;
    }

    case 'SET_CHAT': {
      // Backend GET /chat returns newest-first; store chronological ASC for chat stream
      const chronological = [...action.payload].reverse();
      return { ...state, chatMessages: chronological };
    }

    case 'APPEND_CHAT': {
      const msg = action.payload;
      if (state.chatMessages.some((m) => m.id === msg.id)) {
        return state;
      }
      return {
        ...state,
        chatMessages: [...state.chatMessages, msg].slice(-100),
      };
    }

    case 'SET_LEADERBOARD': {
      return {
        ...state,
        leaderboard: action.payload.entries,
        leaderboardUpdatedAt: action.payload.updatedAt,
      };
    }

    case 'APPLY_LEADERBOARD_UPDATE': {
      const evt = action.payload;
      return {
        ...state,
        leaderboard: evt.topEntries,
        leaderboardUpdatedAt: evt.timestamp,
        lastScoredOver: {
          innings: evt.innings,
          over: evt.scoredOver,
          actualRuns: evt.actualRuns,
          actualBucket: evt.actualBucket,
        },
      };
    }

    case 'APPEND_SUMMARY': {
      const evt = action.payload;
      const exists = state.summaries.some((s) => s.innings === evt.innings);
      if (exists) return state;
      const next: InningsSummaryItemDto = {
        innings: evt.innings,
        highlights: evt.highlights,
        battingSummary: evt.battingSummary,
        bowlingSummary: evt.bowlingSummary,
        createdAt: evt.timestamp,
      };
      return {
        ...state,
        summaries: [...state.summaries, next].sort((a, b) => a.innings - b.innings),
      };
    }

    default:
      return state;
  }
}

export function buildSnapshotFromStream(state: MatchStreamState): MatchStateDto | null {
  if (!state.match) return null;
  return {
    match: state.match,
    lastSeq: state.lastProcessedSeq,
    currentOverNumber: state.currentOverNumber,
    currentOverDeliveries: state.currentOverDeliveries,
    nextOpenPredictionOver: state.nextOpenPredictionOver,
    recentBalls: [...state.balls].sort((a, b) => a.seq - b.seq).slice(-MAX_FEED_BALLS),
    summaries: state.summaries,
  };
}
