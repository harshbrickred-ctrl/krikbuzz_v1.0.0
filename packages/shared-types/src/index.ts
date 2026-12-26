export type UserRole = 'fan' | 'admin';

export type PredictionBucketValue = '0-5' | '6-10' | '11+';

export type ExtraTypeValue = 'NONE' | 'WIDE' | 'NO_BALL' | 'BYE' | 'LEG_BYE';

export type WicketTypeValue = 'NONE' | 'BOWLED' | 'CAUGHT' | 'LBW' | 'RUN_OUT' | 'STUMPED';

export type MatchStatusValue = 'SCHEDULED' | 'LIVE' | 'INNINGS_BREAK' | 'COMPLETED';

export type CommentaryStatusValue = 'PENDING' | 'PROCESSING' | 'COMPLETED' | 'FAILED';

export interface ApiErrorEnvelope {
  statusCode: number;
  code: string;
  message: string;
  timestamp: string;
  path: string;
}

export interface HealthResponse {
  status: 'ok' | 'degraded';
  timestamp: string;
  services: {
    database: 'up' | 'down';
    redis: 'up' | 'down';
  };
}

export interface AuthUserDto {
  id: string;
  name: string;
  email: string;
  role: UserRole;
}

export interface AuthResponseDto {
  token: string;
  user: AuthUserDto;
}

export interface ScoreboardSnapshot {
  battingTeamCode: string;
  bowlingTeamCode?: string;
  runs: number;
  wickets: number;
  legalBalls: number;
  oversDisplay: string;
  crr: number;
}

export interface LeaderboardEntryDto {
  rank: number;
  userId: string;
  name: string;
  initials: string;
  totalPoints: number;
  exactPredictions: number;
  totalPredictions: number;
}

export interface WsBallEvent {
  type: 'ball';
  seq: number;
  matchId: string;
  innings: number;
  over: number;
  ball: number;
  runs: number;
  batterRuns: number;
  extras: number;
  extraType: ExtraTypeValue;
  isLegal: boolean;
  wicket: boolean;
  wicketType: WicketTypeValue;
  strikerId: string;
  strikerName: string;
  bowlerId: string;
  bowlerName: string;
  commentary: { text: string; source: 'ai' | 'fallback' } | null;
  scoreboard: ScoreboardSnapshot;
  timestamp: string;
}

export interface WsReplayCompleteEvent {
  type: 'replay_complete';
  matchId: string;
  lastReplayedSeq: number;
  replayedCount: number;
  timestamp: string;
}

export interface WsCommentaryUpdateEvent {
  type: 'commentary_update';
  matchId: string;
  ballId: string;
  seq: number;
  text: string;
  status: CommentaryStatusValue;
  source: 'ai' | 'fallback';
  timestamp: string;
}

export interface WsChatMessageEvent {
  type: 'chat_message';
  matchId: string;
  message: {
    id: string;
    userId: string;
    userName: string;
    text: string;
    createdAt: string;
  };
}

export interface WsLeaderboardUpdateEvent {
  type: 'leaderboard_update';
  matchId: string;
  innings: number;
  scoredOver: number;
  actualRuns: number;
  actualBucket: PredictionBucketValue;
  topEntries: LeaderboardEntryDto[];
  timestamp: string;
}

export interface WsInningsSummaryEvent {
  type: 'innings_summary';
  matchId: string;
  innings: number;
  highlights: string[];
  battingSummary: string;
  bowlingSummary: string;
  timestamp: string;
}

export interface WsErrorEvent {
  type: 'error';
  code: string;
  message: string;
}

export interface WsPongEvent {
  type: 'pong';
  timestamp: string;
}

export type WsServerEvent =
  | WsBallEvent
  | WsReplayCompleteEvent
  | WsCommentaryUpdateEvent
  | WsChatMessageEvent
  | WsLeaderboardUpdateEvent
  | WsInningsSummaryEvent
  | WsErrorEvent
  | WsPongEvent;
