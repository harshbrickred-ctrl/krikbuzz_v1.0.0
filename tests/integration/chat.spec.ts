import 'reflect-metadata';
import path from 'node:path';
import dotenv from 'dotenv';
import request from 'supertest';
import { INestApplication } from '@nestjs/common';
import { WsAdapter } from '@nestjs/platform-ws';
import { Test } from '@nestjs/testing';
import { MatchStatus, PrismaClient } from '@prisma/client';
import Redis from 'ioredis';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AiProviderError, MockAiProvider } from '@krikbuzz/ai-provider';
import { REDIS_CHANNELS } from '@krikbuzz/api-contracts';
import type { WsChatMessageEvent } from '@krikbuzz/shared-types';
import { AppModule } from '../../apps/api/src/app.module';
import { AllExceptionsFilter } from '../../apps/api/src/common/filters/all-exceptions.filter';
import { AI_PROVIDER_TOKEN } from '../../apps/api/src/modules/ai/ai.tokens';

dotenv.config({ path: path.resolve(__dirname, '../../.env') });

interface TestFan {
  id: string;
  name: string;
  token: string;
}

describe('Phase 6: Fan Chat, Sliding-Window Rate Limit & Fail-Closed AI Moderation (Integration)', () => {
  let app: INestApplication;
  let mockAi: MockAiProvider;
  let redisSub: Redis;
  const prisma = new PrismaClient();

  let tempMatchId: string;
  let tempMatchSlug: string;
  const createdUserIds: string[] = [];
  const receivedChatEvents: WsChatMessageEvent[] = [];

  async function signupFan(name: string, prefix: string): Promise<TestFan> {
    const email = `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@example.com`;
    const res = await request(app.getHttpServer())
      .post('/api/auth/signup')
      .send({ name, email, password: 'Password123!' })
      .expect(201);
    createdUserIds.push(res.body.user.id);
    return {
      id: res.body.user.id,
      name,
      token: res.body.token,
    };
  }

  beforeAll(async () => {
    process.env.AI_PROVIDER = 'mock';

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication();
    app.useWebSocketAdapter(new WsAdapter(app));
    app.useGlobalFilters(new AllExceptionsFilter());
    await app.init();

    mockAi = app.get<MockAiProvider>(AI_PROVIDER_TOKEN);
    expect(mockAi).toBeInstanceOf(MockAiProvider);

    const [ind, aus] = await Promise.all([
      prisma.team.findUniqueOrThrow({ where: { code: 'IND' } }),
      prisma.team.findUniqueOrThrow({ where: { code: 'AUS' } }),
    ]);

    tempMatchSlug = `chat-test-${Date.now()}`;
    const match = await prisma.match.create({
      data: {
        slug: tempMatchSlug,
        title: 'Fan Chat Integration Match',
        venue: 'Chat Arena',
        format: 'T20',
        status: MatchStatus.LIVE,
        homeTeamId: ind.id,
        awayTeamId: aus.id,
        simulationActive: false,
        simulationIntervalMs: 2500,
      },
    });
    tempMatchId = match.id;

    redisSub = new Redis(process.env.REDIS_URL ?? 'redis://localhost:6380');
    const channel = REDIS_CHANNELS.MATCH_EVENTS(tempMatchId);
    await redisSub.subscribe(channel);
    redisSub.on('message', (ch, raw) => {
      if (ch === channel) {
        const parsed = JSON.parse(raw) as { type?: string };
        if (parsed.type === 'chat_message') {
          receivedChatEvents.push(parsed as WsChatMessageEvent);
        }
      }
    });
  });

  afterAll(async () => {
    if (redisSub) {
      await redisSub.quit().catch(() => undefined);
    }
    if (tempMatchId) {
      await prisma.match.delete({ where: { id: tempMatchId } }).catch(() => undefined);
    }
    if (createdUserIds.length > 0) {
      await prisma.user
        .deleteMany({ where: { id: { in: createdUserIds } } })
        .catch(() => undefined);
    }
    await prisma.$disconnect();
    if (app) {
      await app.close();
    }
  });

  it('persists valid chat message (201), broadcasts chat_message via Redis, supports Idempotency-Key, and paginates GET /chat', async () => {
    const fan = await signupFan('Priya Nair', 'chat-ok');
    const eventsBefore = receivedChatEvents.length;

    // 1. Valid message with Idempotency-Key
    const post1 = await request(app.getHttpServer())
      .post(`/api/matches/${tempMatchSlug}/chat`)
      .set('Authorization', `Bearer ${fan.token}`)
      .set('Idempotency-Key', 'idem-msg-1')
      .send({ text: '  What a brilliant six!  ' })
      .expect(201);

    expect(post1.body).toMatchObject({
      matchId: tempMatchSlug,
      userId: fan.id,
      userName: 'Priya Nair',
      text: 'What a brilliant six!',
    });

    // Duplicate retry with same Idempotency-Key returns same message ID and does NOT double-persist
    const post1Retry = await request(app.getHttpServer())
      .post(`/api/matches/${tempMatchSlug}/chat`)
      .set('Authorization', `Bearer ${fan.token}`)
      .set('Idempotency-Key', 'idem-msg-1')
      .send({ text: '  What a brilliant six!  ' })
      .expect(201);
    expect(post1Retry.body.id).toBe(post1.body.id);

    // Second distinct message for pagination check
    await new Promise((r) => setTimeout(r, 20));
    const post2 = await request(app.getHttpServer())
      .post(`/api/matches/${tempMatchSlug}/chat`)
      .set('Authorization', `Bearer ${fan.token}`)
      .send({ text: 'Come on India!' })
      .expect(201);

    await new Promise((r) => setTimeout(r, 150));

    // Verify exactly 2 live WS chat_message events broadcast on Redis
    const newEvents = receivedChatEvents.slice(eventsBefore);
    expect(newEvents).toHaveLength(2);
    expect(newEvents[0]!.message.id).toBe(post1.body.id);
    expect(newEvents[1]!.message.id).toBe(post2.body.id);

    // Paginated GET /chat?limit=1 returns newest first + nextCursor
    const page1 = await request(app.getHttpServer())
      .get(`/api/matches/${tempMatchSlug}/chat?limit=1`)
      .expect(200);
    expect(page1.body.messages).toHaveLength(1);
    expect(page1.body.messages[0].id).toBe(post2.body.id);
    expect(page1.body.hasMore).toBe(true);
    expect(page1.body.nextCursor).toBeTruthy();

    const page2 = await request(app.getHttpServer())
      .get(
        `/api/matches/${tempMatchSlug}/chat?limit=1&before=${encodeURIComponent(
          page1.body.nextCursor,
        )}`,
      )
      .expect(200);
    expect(page2.body.messages).toHaveLength(1);
    expect(page2.body.messages[0].id).toBe(post1.body.id);
    expect(page2.body.hasMore).toBe(false);
  });

  it('rejects unauthenticated (401), empty/whitespace (400), and >500-char (400) messages', async () => {
    const fan = await signupFan('Val Tester', 'chat-val');

    await request(app.getHttpServer())
      .post(`/api/matches/${tempMatchSlug}/chat`)
      .send({ text: 'Hello' })
      .expect(401);

    const emptyRes = await request(app.getHttpServer())
      .post(`/api/matches/${tempMatchSlug}/chat`)
      .set('Authorization', `Bearer ${fan.token}`)
      .send({ text: '     ' })
      .expect(400);
    expect(emptyRes.body.code).toBe('VALIDATION_ERROR');

    const longRes = await request(app.getHttpServer())
      .post(`/api/matches/${tempMatchSlug}/chat`)
      .set('Authorization', `Bearer ${fan.token}`)
      .send({ text: 'a'.repeat(501) })
      .expect(400);
    expect(longRes.body.code).toBe('VALIDATION_ERROR');
  });

  it('rejects abusive message with HTTP 422 without persisting to DB or broadcasting to WS', async () => {
    const fan = await signupFan('Abusive Tester', 'chat-mod422');
    const dbCountBefore = await prisma.chatMessage.count({
      where: { matchId: tempMatchId },
    });
    const eventsBefore = receivedChatEvents.length;

    const res = await request(app.getHttpServer())
      .post(`/api/matches/${tempMatchSlug}/chat`)
      .set('Authorization', `Bearer ${fan.token}`)
      .send({ text: 'You are a stupid idiot!' })
      .expect(422);

    expect(res.body.code).toBe('MODERATION_REJECTED');
    expect(res.body.message).toBe('Message violates community guidelines');

    await new Promise((r) => setTimeout(r, 150));

    const dbCountAfter = await prisma.chatMessage.count({
      where: { matchId: tempMatchId },
    });
    expect(dbCountAfter).toBe(dbCountBefore);
    expect(receivedChatEvents.length).toBe(eventsBefore);
  });

  it('fails closed with HTTP 503 on moderation provider timeout or invalid JSON without persisting or broadcasting', async () => {
    const fan = await signupFan('FailClosed Tester', 'chat-mod503');
    const dbCountBefore = await prisma.chatMessage.count({
      where: { matchId: tempMatchId },
    });
    const eventsBefore = receivedChatEvents.length;

    // 1. Simulated provider timeout -> 503 MODERATION_UNAVAILABLE
    mockAi.setNextError(new AiProviderError('Groq API request timed out', 'mock', true));
    const timeoutRes = await request(app.getHttpServer())
      .post(`/api/matches/${tempMatchSlug}/chat`)
      .set('Authorization', `Bearer ${fan.token}`)
      .send({ text: 'Great shot!' })
      .expect(503);
    expect(timeoutRes.body.code).toBe('MODERATION_UNAVAILABLE');

    // 2. Simulated malformed non-JSON LLM output -> 503 MODERATION_UNAVAILABLE
    mockAi.setNextRawResponse('Sure, this looks fine!');
    const malformedRes = await request(app.getHttpServer())
      .post(`/api/matches/${tempMatchSlug}/chat`)
      .set('Authorization', `Bearer ${fan.token}`)
      .send({ text: 'Nice bowling!' })
      .expect(503);
    expect(malformedRes.body.code).toBe('MODERATION_UNAVAILABLE');

    await new Promise((r) => setTimeout(r, 150));

    const dbCountAfter = await prisma.chatMessage.count({
      where: { matchId: tempMatchId },
    });
    expect(dbCountAfter).toBe(dbCountBefore);
    expect(receivedChatEvents.length).toBe(eventsBefore);
  });

  it('enforces Redis sliding-window rate limit: 5 messages / 10s succeed, 6th returns 429 + Retry-After, recovers after window', async () => {
    const fan = await signupFan('RateLimit Tester', 'chat-rl');

    for (let i = 1; i <= 5; i++) {
      await request(app.getHttpServer())
        .post(`/api/matches/${tempMatchSlug}/chat`)
        .set('Authorization', `Bearer ${fan.token}`)
        .send({ text: `Cheer number ${i}!` })
        .expect(201);
    }

    // 6th message within 10s -> 429 RATE_LIMIT_EXCEEDED with Retry-After header
    const sixth = await request(app.getHttpServer())
      .post(`/api/matches/${tempMatchSlug}/chat`)
      .set('Authorization', `Bearer ${fan.token}`)
      .send({ text: 'Cheer number 6 too fast!' })
      .expect(429);

    expect(sixth.body.code).toBe('RATE_LIMIT_EXCEEDED');
    const retryAfter = Number(sixth.headers['retry-after']);
    expect(Number.isFinite(retryAfter) && retryAfter >= 1).toBe(true);

    // Wait for the 10-second sliding window to expire, then verify recovery
    await new Promise((r) => setTimeout(r, 10_200));

    const afterWindow = await request(app.getHttpServer())
      .post(`/api/matches/${tempMatchSlug}/chat`)
      .set('Authorization', `Bearer ${fan.token}`)
      .send({ text: 'Back after cooldown!' })
      .expect(201);
    expect(afterWindow.body.text).toBe('Back after cooldown!');
  });
});
