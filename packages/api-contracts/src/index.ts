export const API_ROUTES = {
  HEALTH: '/api/health',
  METRICS: '/api/metrics',
  AUTH_SIGNUP: '/api/auth/signup',
  AUTH_LOGIN: '/api/auth/login',
  AUTH_FORGOT_PASSWORD: '/api/auth/forgot-password',
  AUTH_RESET_PASSWORD: '/api/auth/reset-password',
  MATCHES: '/api/matches',
  MATCH_BY_ID: (id: string) => `/api/matches/${id}`,
  MATCH_STATE: (id: string) => `/api/matches/${id}/state`,
  MATCH_SCORECARD: (id: string) => `/api/matches/${id}/scorecard`,
  MATCH_BALLS: (id: string) => `/api/matches/${id}/balls`,
  MATCH_PREDICTIONS: (id: string) => `/api/matches/${id}/predictions`,
  MATCH_MY_PREDICTIONS: (id: string) => `/api/matches/${id}/predictions/me`,
  MATCH_LEADERBOARD: (id: string) => `/api/matches/${id}/leaderboard`,
  MATCH_CHAT: (id: string) => `/api/matches/${id}/chat`,
  MATCH_ASK: (id: string) => `/api/matches/${id}/ask`,
  MATCH_COMMENTARY: (id: string) => `/api/matches/${id}/commentary`,
  MATCH_SUMMARIES: (id: string) => `/api/matches/${id}/summaries`,
  MATCH_SIMULATE: (id: string) => `/api/matches/${id}/simulate`,
  WS: '/ws',
} as const;

export const ERROR_CODES = {
  VALIDATION_ERROR: 'VALIDATION_ERROR',
  UNAUTHORIZED: 'UNAUTHORIZED',
  FORBIDDEN: 'FORBIDDEN',
  NOT_FOUND: 'NOT_FOUND',
  MATCH_NOT_FOUND: 'MATCH_NOT_FOUND',
  EMAIL_ALREADY_EXISTS: 'EMAIL_ALREADY_EXISTS',
  INVALID_CREDENTIALS: 'INVALID_CREDENTIALS',
  INVALID_RESET_TOKEN: 'INVALID_RESET_TOKEN',
  PREDICTION_OVER_LOCKED: 'PREDICTION_OVER_LOCKED',
  PREDICTION_ALREADY_EXISTS: 'PREDICTION_ALREADY_EXISTS',
  RATE_LIMIT_EXCEEDED: 'RATE_LIMIT_EXCEEDED',
  MODERATION_REJECTED: 'MODERATION_REJECTED',
  MODERATION_UNAVAILABLE: 'MODERATION_UNAVAILABLE',
  INVALID_SINCE: 'INVALID_SINCE',
  SERVICE_UNAVAILABLE: 'SERVICE_UNAVAILABLE',
  INTERNAL_SERVER_ERROR: 'INTERNAL_SERVER_ERROR',
} as const;

export type ErrorCode = (typeof ERROR_CODES)[keyof typeof ERROR_CODES];

export const REDIS_CHANNELS = {
  MATCH_EVENTS: (matchId: string) => `match:${matchId}:events`,
  SIMULATOR_CONTROL: 'control:simulator',
} as const;

export const REDIS_KEYS = {
  LEADERBOARD_CACHE: (matchId: string) => `leaderboard:match:${matchId}`,
  CHAT_RATE_LIMIT: (userId: string) => `ratelimit:chat:${userId}`,
  CHAT_IDEMPOTENCY: (userId: string, key: string) => `idempotency:chat:${userId}:${key}`,
  PASSWORD_RESET: (tokenHash: string) => `auth:password-reset:${tokenHash}`,
} as const;

export const INSUFFICIENT_DATA_REFUSAL =
  "I don't have enough match data to answer that question accurately.";
