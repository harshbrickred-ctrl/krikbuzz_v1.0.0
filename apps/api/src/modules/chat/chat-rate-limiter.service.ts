import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { REDIS_KEYS } from '@krikbuzz/api-contracts';
import { RedisService } from '../../database/redis.service';

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterMs: number;
}

const SLIDING_WINDOW_LUA = `
local key = KEYS[1]
local now = tonumber(ARGV[1])
local windowMs = tonumber(ARGV[2])
local limit = tonumber(ARGV[3])
local member = ARGV[4]

redis.call('ZREMRANGEBYSCORE', key, 0, now - windowMs)
local current = redis.call('ZCARD', key)

if current >= limit then
  local oldest = redis.call('ZRANGE', key, 0, 0, 'WITHSCORES')
  local retryAfterMs = windowMs
  if oldest and #oldest >= 2 then
    local oldestTs = tonumber(oldest[2])
    retryAfterMs = math.max(1, (oldestTs + windowMs) - now)
  end
  return {0, 0, retryAfterMs}
end

redis.call('ZADD', key, now, member)
redis.call('PEXPIRE', key, windowMs)
return {1, limit - current - 1, 0}
`;

export const CHAT_RATE_LIMIT_MAX = 5;
export const CHAT_RATE_LIMIT_WINDOW_MS = 10_000;

@Injectable()
export class ChatRateLimiterService {
  constructor(private readonly redis: RedisService) {}

  async consume(
    userId: string,
    limit = CHAT_RATE_LIMIT_MAX,
    windowMs = CHAT_RATE_LIMIT_WINDOW_MS,
  ): Promise<RateLimitResult> {
    const key = REDIS_KEYS.CHAT_RATE_LIMIT(userId);
    const now = Date.now();
    const member = `${now}:${randomUUID()}`;

    const raw = (await this.redis
      .getClient()
      .eval(
        SLIDING_WINDOW_LUA,
        1,
        key,
        String(now),
        String(windowMs),
        String(limit),
        member,
      )) as [number, number, number];

    return {
      allowed: Number(raw[0]) === 1,
      remaining: Number(raw[1] ?? 0),
      retryAfterMs: Number(raw[2] ?? 0),
    };
  }
}
