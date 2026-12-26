import {
  BadRequestException,
  HttpException,
  HttpStatus,
  Injectable,
} from '@nestjs/common';
import {
  ERROR_CODES,
  REDIS_CHANNELS,
  REDIS_KEYS,
} from '@krikbuzz/api-contracts';
import type { WsChatMessageEvent } from '@krikbuzz/shared-types';
import { PrismaService } from '../../database/prisma.service';
import { RedisService } from '../../database/redis.service';
import type { AuthenticatedUser } from '../auth/auth.types';
import { MatchLookupService } from '../matches/match-lookup.service';
import { ChatModerationService } from './chat-moderation.service';
import { ChatRateLimiterService } from './chat-rate-limiter.service';

export class RateLimitExceededException extends HttpException {
  constructor(public readonly retryAfterSeconds: number) {
    super(
      {
        code: ERROR_CODES.RATE_LIMIT_EXCEEDED,
        message: 'Rate limit exceeded. Maximum 5 messages per 10 seconds.',
      },
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }
}

export interface ChatMessageDto {
  id: string;
  matchId: string;
  userId: string;
  userName: string;
  text: string;
  createdAt: string;
}

const IDEMPOTENCY_TTL_SECONDS = 30;

@Injectable()
export class ChatService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly matchLookup: MatchLookupService,
    private readonly rateLimiter: ChatRateLimiterService,
    private readonly moderation: ChatModerationService,
  ) {}

  async postMessage(
    idOrSlug: string,
    user: AuthenticatedUser,
    text: string,
    idempotencyKey?: string,
  ): Promise<ChatMessageDto> {
    const match = await this.matchLookup.findByIdOrSlug(idOrSlug);
    const trimmedKey = idempotencyKey?.trim();
    const idempRedisKey =
      trimmedKey && trimmedKey.length > 0
        ? REDIS_KEYS.CHAT_IDEMPOTENCY(user.id, `${match.id}:${trimmedKey}`)
        : null;

    // 1. Optional Idempotency-Key deduplication (30s Redis TTL)
    if (idempRedisKey) {
      const cached = await this.redis
        .getClient()
        .get(idempRedisKey)
        .catch(() => null);
      if (cached) {
        return JSON.parse(cached) as ChatMessageDto;
      }
    }

    // 2. Distributed Redis Lua sliding-window rate limit (5 msgs / 10s per user)
    const rl = await this.rateLimiter.consume(user.id);
    if (!rl.allowed) {
      const retryAfterSeconds = Math.max(1, Math.ceil(rl.retryAfterMs / 1000));
      throw new RateLimitExceededException(retryAfterSeconds);
    }

    // 3. Synchronous fail-closed AI moderation (422 rejected / 503 unavailable -> NO DB write, NO WS broadcast)
    await this.moderation.assertAllowed(text);

    // 4. Persist to PostgreSQL
    const saved = await this.prisma.chatMessage.create({
      data: {
        matchId: match.id,
        userId: user.id,
        content: text,
      },
    });

    const createdAt = saved.createdAt.toISOString();
    const dto: ChatMessageDto = {
      id: saved.id,
      matchId: match.slug,
      userId: user.id,
      userName: user.name,
      text: saved.content,
      createdAt,
    };

    // 5. Publish chat_message to Redis Pub/Sub -> broadcasts to all local & remote WS rooms
    const wsEvent: WsChatMessageEvent = {
      type: 'chat_message',
      matchId: match.slug,
      message: {
        id: dto.id,
        userId: dto.userId,
        userName: dto.userName,
        text: dto.text,
        createdAt: dto.createdAt,
      },
    };
    await this.redis.publish(REDIS_CHANNELS.MATCH_EVENTS(match.id), wsEvent);

    // 6. Store idempotency result if requested
    if (idempRedisKey) {
      await this.redis
        .getClient()
        .set(idempRedisKey, JSON.stringify(dto), 'EX', IDEMPOTENCY_TTL_SECONDS)
        .catch(() => undefined);
    }

    return dto;
  }

  async listMessages(idOrSlug: string, rawLimit?: string, rawBefore?: string) {
    const match = await this.matchLookup.findByIdOrSlug(idOrSlug);

    let limit = 50;
    if (rawLimit !== undefined && rawLimit !== '') {
      if (!/^\d+$/.test(rawLimit)) {
        throw new BadRequestException({
          code: ERROR_CODES.VALIDATION_ERROR,
          message: 'Query parameter "limit" must be an integer between 1 and 100',
        });
      }
      const parsed = Number.parseInt(rawLimit, 10);
      if (parsed < 1 || parsed > 100) {
        throw new BadRequestException({
          code: ERROR_CODES.VALIDATION_ERROR,
          message: 'Query parameter "limit" must be an integer between 1 and 100',
        });
      }
      limit = parsed;
    }

    let beforeDate: Date | undefined;
    if (rawBefore !== undefined && rawBefore !== '') {
      const parsedTime = Date.parse(rawBefore);
      if (Number.isNaN(parsedTime)) {
        throw new BadRequestException({
          code: ERROR_CODES.VALIDATION_ERROR,
          message: 'Query parameter "before" must be a valid ISO-8601 timestamp',
        });
      }
      beforeDate = new Date(parsedTime);
    }

    const rows = await this.prisma.chatMessage.findMany({
      where: {
        matchId: match.id,
        ...(beforeDate ? { createdAt: { lt: beforeDate } } : {}),
      },
      include: {
        user: { select: { id: true, name: true } },
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
    });

    const hasMore = rows.length > limit;
    const page = hasMore ? rows.slice(0, limit) : rows;
    const lastItem = page[page.length - 1];

    return {
      matchId: match.slug,
      messages: page.map((m) => ({
        id: m.id,
        matchId: match.slug,
        userId: m.user.id,
        userName: m.user.name,
        text: m.content,
        createdAt: m.createdAt.toISOString(),
      })),
      hasMore,
      nextCursor: hasMore && lastItem ? lastItem.createdAt.toISOString() : null,
    };
  }
}
