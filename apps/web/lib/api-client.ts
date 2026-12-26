import type {
  ApiErrorEnvelope,
  AuthResponseDto,
  AuthUserDto,
  CommentaryStatusValue,
  ExtraTypeValue,
  HealthResponse,
  LeaderboardEntryDto,
  MatchStatusValue,
  PredictionBucketValue,
  WicketTypeValue,
} from '@krikbuzz/shared-types';

const DEFAULT_API_URL = 'http://localhost:4000';

function isProductionBuild(): boolean {
  return process.env.NODE_ENV === 'production';
}

export function getApiBaseUrl(): string {
  const configured = process.env.NEXT_PUBLIC_API_URL;
  if (configured && configured.trim().length > 0) {
    return configured.replace(/\/+$/, '');
  }
  if (isProductionBuild()) {
    throw new Error('NEXT_PUBLIC_API_URL is required for production builds.');
  }
  return DEFAULT_API_URL;
}

export function getWsBaseUrl(): string {
  const explicit = process.env.NEXT_PUBLIC_WS_URL;
  if (explicit && explicit.trim().length > 0) {
    return explicit.replace(/\/+$/, '');
  }
  const api = getApiBaseUrl();
  if (api.startsWith('https://')) {
    return `wss://${api.slice('https://'.length)}/ws`;
  }
  if (api.startsWith('http://')) {
    return `ws://${api.slice('http://'.length)}/ws`;
  }
  if (isProductionBuild()) {
    throw new Error('NEXT_PUBLIC_WS_URL is required for production builds.');
  }
  return 'ws://localhost:4000/ws';
}

export class ApiError extends Error {
  readonly statusCode: number;
  readonly code: string;
  readonly retryAfterSeconds: number | null;

  constructor(
    message: string,
    statusCode: number,
    code: string,
    retryAfterSeconds: number | null = null,
  ) {
    super(message);
    this.name = 'ApiError';
    this.statusCode = statusCode;
    this.code = code;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export type PlayerRoleValue = 'BAT' | 'BOWL' | 'ALL' | 'WK';

export interface TeamLeaderDto {
  id: string;
  name: string;
  battingOrder: number;
}

export interface TeamPlayerDto {
  id: string;
  name: string;
  playerRole: PlayerRoleValue;
  battingOrder: number;
  isBowler: boolean;
  isCaptain: boolean;
  isViceCaptain: boolean;
}

export interface TeamDetailDto {
  id: string;
  code: string;
  name: string;
  createdAt: string;
  playerCount: number;
  bowlerCount: number;
  captain: TeamLeaderDto | null;
  viceCaptain: TeamLeaderDto | null;
  players: TeamPlayerDto[];
}

export interface PlayerInputDto {
  name: string;
  playerRole: PlayerRoleValue;
  battingOrder: number;
  isBowler: boolean;
}

export interface CreateTeamRequestDto {
  code: string;
  name: string;
  players: PlayerInputDto[];
  captainBattingOrder: number;
  viceCaptainBattingOrder: number;
}

export interface UpdateTeamSquadRequestDto {
  players: PlayerInputDto[];
  captainBattingOrder: number;
  viceCaptainBattingOrder: number;
}

export interface MatchSquadDto {
  matchId: string;
  homeTeam: TeamDetailDto;
  awayTeam: TeamDetailDto;
}

export interface CreateMatchRequestDto {
  slug: string;
  title: string;
  venue: string;
  format?: 'T20';
  homeTeamId: string;
  awayTeamId: string;
  simulationIntervalMs?: number;
  battingFirst?: 'home' | 'away';
}

export interface UpdateMatchRequestDto {
  title?: string;
  venue?: string;
  simulationIntervalMs?: number;
}

export interface DeleteMatchResponseDto {
  deleted: boolean;
  id: string;
  slug: string;
}

export interface TeamSummaryDto {
  id: string;
  code: string;
  name: string;
}

export interface ExtendedScoreboardDto {
  battingTeamCode: string;
  bowlingTeamCode?: string;
  runs: number;
  wickets: number;
  legalBalls: number;
  oversDisplay: string;
  crr: number;
  targetRuns?: number | null;
}

export interface MatchListItemDto {
  id: string;
  slug: string;
  title: string;
  venue: string;
  format: string;
  status: MatchStatusValue;
  currentInnings: number;
  lastSeq: number;
  simulationActive: boolean;
  simulationIntervalMs: number;
  homeTeam: TeamSummaryDto;
  awayTeam: TeamSummaryDto;
  scoreboard: ExtendedScoreboardDto | null;
  resultText: string | null;
}

export interface CreasePlayerDto {
  id: string;
  name: string;
  runs: number;
  ballsFaced: number;
}

export interface MatchDetailDto extends MatchListItemDto {
  simulationIntervalMs: number;
  activePlayers: {
    striker: CreasePlayerDto | null;
    nonStriker: CreasePlayerDto | null;
    bowler: { id: string; name: string } | null;
  } | null;
  partnership: { runs: number; balls: number } | null;
}

export interface BallFeedItemDto {
  id: string;
  seq: number;
  matchId: string;
  innings: number;
  over: number;
  ball: number;
  batterRuns: number;
  extras: number;
  extraType: ExtraTypeValue;
  runs: number;
  isLegal: boolean;
  wicket: boolean;
  wicketType: WicketTypeValue;
  striker: { id: string; name: string };
  bowler: { id: string; name: string };
  commentary: {
    text: string | null;
    status: CommentaryStatusValue;
    source: string | null;
  } | null;
  timestamp: string;
}

export interface InningsSummaryItemDto {
  innings: number;
  highlights: string[];
  battingSummary: string;
  bowlingSummary: string;
  createdAt: string;
}

export interface MatchStateDto {
  match: MatchDetailDto;
  lastSeq: number;
  currentOverNumber: number;
  currentOverDeliveries: BallFeedItemDto[];
  nextOpenPredictionOver: number | null;
  recentBalls: BallFeedItemDto[];
  summaries: InningsSummaryItemDto[];
}

export interface ScorecardBatterDto {
  playerId: string;
  name: string;
  runs: number;
  ballsFaced: number;
  fours: number;
  sixes: number;
  strikeRate: number;
  isOut: boolean;
  hasBatted: boolean;
  dismissalText: string | null;
}

export interface ScorecardBowlerDto {
  playerId: string;
  name: string;
  legalBalls: number;
  oversDisplay: string;
  maidens: number;
  runsConceded: number;
  wickets: number;
  noBalls: number;
  wides: number;
  economy: number;
}

export interface ScorecardExtrasDto {
  total: number;
  wides: number;
  noBalls: number;
  byes: number;
  legByes: number;
}

export interface MatchScorecardDto {
  matchId: string;
  innings: Array<{
    inningsNumber: number;
    battingTeam: TeamSummaryDto;
    bowlingTeam: TeamSummaryDto;
    totalRuns: number;
    wickets: number;
    legalBalls: number;
    oversDisplay: string;
    crr: number;
    targetRuns: number | null;
    isCompleted: boolean;
    batting: ScorecardBatterDto[];
    extras: ScorecardExtrasDto;
    bowling: ScorecardBowlerDto[];
  }>;
}

export interface PredictionItemDto {
  id: string;
  matchId: string;
  innings: number;
  overNumber: number;
  bucket: PredictionBucketValue;
  status: 'LOCKED_PENDING_OVER' | 'SCORED';
  createdAt: string;
  result?: {
    actualRuns: number;
    actualBucket: PredictionBucketValue;
    points: number;
    scoredAt: string;
  } | null;
}

export interface LeaderboardDto {
  matchId: string;
  updatedAt: string;
  entries: LeaderboardEntryDto[];
}

export interface ChatMessageDto {
  id: string;
  matchId?: string;
  userId: string;
  userName: string;
  text: string;
  createdAt: string;
}

export interface AskMatchResultDto {
  matchId: string;
  question: string;
  intent: string;
  grounded: boolean;
  answer: string;
  data: Record<string, unknown> | null;
  asOfSeq: number;
}

export interface SimulateControlResponseDto {
  matchId: string;
  status: MatchStatusValue;
  simulationActive: boolean;
  intervalMs: number;
  lastSeq: number;
}

async function apiFetch<T>(
  path: string,
  options: {
    method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
    token?: string | null;
    body?: unknown;
    headers?: Record<string, string>;
    signal?: AbortSignal;
  } = {},
): Promise<T> {
  const url = `${getApiBaseUrl()}${path}`;
  const headers: Record<string, string> = {
    Accept: 'application/json',
    ...options.headers,
  };

  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (options.token) {
    headers.Authorization = `Bearer ${options.token}`;
  }

  let res: Response;
  try {
    res = await fetch(url, {
      method: options.method ?? 'GET',
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      signal: options.signal,
    });
  } catch (err) {
    throw new ApiError(
      err instanceof Error ? err.message : 'Network request failed',
      0,
      'NETWORK_ERROR',
    );
  }

  const retryHeader = res.headers.get('Retry-After');
  const retryAfterSeconds =
    retryHeader && /^\d+$/.test(retryHeader.trim())
      ? Number.parseInt(retryHeader.trim(), 10)
      : null;

  let json: unknown = null;
  try {
    json = await res.json();
  } catch {
    // Non-JSON response
  }

  if (!res.ok) {
    const envelope = (json ?? {}) as Partial<ApiErrorEnvelope>;
    throw new ApiError(
      envelope.message ?? `Request failed with status ${res.status}`,
      envelope.statusCode ?? res.status,
      envelope.code ?? 'HTTP_ERROR',
      retryAfterSeconds,
    );
  }

  return json as T;
}

export const apiClient = {
  // Auth
  signup(input: { name: string; email: string; password: string }) {
    return apiFetch<AuthResponseDto>('/api/auth/signup', {
      method: 'POST',
      body: input,
    });
  },
  login(input: { email: string; password: string }) {
    return apiFetch<AuthResponseDto>('/api/auth/login', {
      method: 'POST',
      body: input,
    });
  },
  forgotPassword(input: { email: string }) {
    return apiFetch<{
      message: string;
      expiresInSeconds: number;
      devResetCode?: string;
    }>('/api/auth/forgot-password', {
      method: 'POST',
      body: input,
    });
  },
  resetPassword(input: { email: string; code: string; newPassword: string }) {
    return apiFetch<{ message: string }>('/api/auth/reset-password', {
      method: 'POST',
      body: input,
    });
  },
  me(token: string) {
    return apiFetch<{ user: AuthUserDto }>('/api/auth/me', { token });
  },

  // Teams & Squads
  listTeams() {
    return apiFetch<{ teams: TeamDetailDto[] }>('/api/teams');
  },
  createTeam(token: string, input: CreateTeamRequestDto) {
    return apiFetch<TeamDetailDto>('/api/teams', {
      method: 'POST',
      token,
      body: input,
    });
  },
  updateTeamSquad(teamId: string, token: string, input: UpdateTeamSquadRequestDto) {
    return apiFetch<TeamDetailDto>(`/api/teams/${encodeURIComponent(teamId)}/squad`, {
      method: 'PUT',
      token,
      body: input,
    });
  },

  // Matches & Balls
  listMatches() {
    return apiFetch<{ matches: MatchListItemDto[] }>('/api/matches');
  },
  createMatch(token: string, input: CreateMatchRequestDto) {
    return apiFetch<MatchDetailDto>('/api/matches', {
      method: 'POST',
      token,
      body: input,
    });
  },
  updateMatch(matchId: string, token: string, input: UpdateMatchRequestDto) {
    return apiFetch<MatchDetailDto>(`/api/matches/${encodeURIComponent(matchId)}`, {
      method: 'PATCH',
      token,
      body: input,
    });
  },
  deleteMatch(matchId: string, token: string) {
    return apiFetch<DeleteMatchResponseDto>(`/api/matches/${encodeURIComponent(matchId)}`, {
      method: 'DELETE',
      token,
    });
  },
  getMatchState(matchId: string) {
    return apiFetch<MatchStateDto>(`/api/matches/${encodeURIComponent(matchId)}/state`);
  },
  getMatchScorecard(matchId: string) {
    return apiFetch<MatchScorecardDto>(`/api/matches/${encodeURIComponent(matchId)}/scorecard`);
  },
  getMatchSquad(matchId: string) {
    return apiFetch<MatchSquadDto>(`/api/matches/${encodeURIComponent(matchId)}/squad`);
  },
  getBallsSince(matchId: string, since: number) {
    return apiFetch<{
      matchId: string;
      since: number;
      lastSeq: number;
      balls: BallFeedItemDto[];
    }>(`/api/matches/${encodeURIComponent(matchId)}/balls?since=${since}`);
  },

  // Predictions & Leaderboard
  getMyPredictions(matchId: string, token: string) {
    return apiFetch<{ matchId: string; predictions: PredictionItemDto[] }>(
      `/api/matches/${encodeURIComponent(matchId)}/predictions/me`,
      { token },
    );
  },
  submitPrediction(
    matchId: string,
    token: string,
    input: { overNumber: number; innings?: number; bucket: PredictionBucketValue },
  ) {
    return apiFetch<PredictionItemDto>(
      `/api/matches/${encodeURIComponent(matchId)}/predictions`,
      { method: 'POST', token, body: input },
    );
  },
  getLeaderboard(matchId: string) {
    return apiFetch<LeaderboardDto>(`/api/matches/${encodeURIComponent(matchId)}/leaderboard`);
  },

  // Chat
  getChatMessages(matchId: string, limit = 50) {
    return apiFetch<{
      matchId: string;
      messages: ChatMessageDto[];
      hasMore: boolean;
      nextBefore: string | null;
    }>(`/api/matches/${encodeURIComponent(matchId)}/chat?limit=${limit}`);
  },
  sendChatMessage(matchId: string, token: string, text: string, idempotencyKey: string) {
    return apiFetch<ChatMessageDto>(`/api/matches/${encodeURIComponent(matchId)}/chat`, {
      method: 'POST',
      token,
      body: { text },
      headers: { 'Idempotency-Key': idempotencyKey },
    });
  },

  // Ask the Match & Summaries
  askMatch(matchId: string, token: string, question: string) {
    return apiFetch<AskMatchResultDto>(`/api/matches/${encodeURIComponent(matchId)}/ask`, {
      method: 'POST',
      token,
      body: { question },
    });
  },
  getSummaries(matchId: string) {
    return apiFetch<{ matchId: string; summaries: InningsSummaryItemDto[] }>(
      `/api/matches/${encodeURIComponent(matchId)}/summaries`,
    );
  },

  // Admin & Health
  simulateControl(
    matchId: string,
    token: string,
    input: { action: 'start' | 'stop' | 'status' | 'reset'; intervalMs?: number },
  ) {
    return apiFetch<SimulateControlResponseDto>(
      `/api/matches/${encodeURIComponent(matchId)}/simulate`,
      { method: 'POST', token, body: input },
    );
  },
  getHealth() {
    return apiFetch<HealthResponse>('/api/health');
  },
  getMetrics(token: string) {
    return apiFetch<Record<string, unknown>>('/api/metrics', { token });
  },
};
