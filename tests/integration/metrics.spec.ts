import 'reflect-metadata';
import path from 'node:path';
import dotenv from 'dotenv';
import request from 'supertest';
import { INestApplication } from '@nestjs/common';
import { WsAdapter } from '@nestjs/platform-ws';
import { Test } from '@nestjs/testing';
import { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../../apps/api/src/app.module';
import { AllExceptionsFilter } from '../../apps/api/src/common/filters/all-exceptions.filter';

dotenv.config({ path: path.resolve(__dirname, '../../.env') });

describe('Phase 9: Admin Observability Metrics (GET /api/metrics)', () => {
  let app: INestApplication;
  const prisma = new PrismaClient();
  let adminToken: string;
  let fanToken: string;
  let fanUserId: string;

  beforeAll(async () => {
    process.env.AI_PROVIDER = 'mock';

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication();
    app.useWebSocketAdapter(new WsAdapter(app));
    app.useGlobalFilters(new AllExceptionsFilter());
    await app.init();

    const adminLogin = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({
        email: process.env.SEED_ADMIN_EMAIL ?? 'admin@krikbuzz.live',
        password: process.env.SEED_ADMIN_PASSWORD ?? 'Admin@12345',
      })
      .expect(200);
    adminToken = adminLogin.body.token;

    const fanEmail = `metrics-fan-${Date.now()}@example.com`;
    const fanSignup = await request(app.getHttpServer())
      .post('/api/auth/signup')
      .send({ name: 'Metrics Fan', email: fanEmail, password: 'Password123!' })
      .expect(201);
    fanToken = fanSignup.body.token;
    fanUserId = fanSignup.body.user.id;
  }, 20000);

  afterAll(async () => {
    if (fanUserId) {
      await prisma.user.delete({ where: { id: fanUserId } }).catch(() => undefined);
    }
    await app?.close();
    await prisma.$disconnect();
  });

  it('rejects unauthenticated requests with 401 and fan tokens with 403', async () => {
    await request(app.getHttpServer()).get('/api/metrics').expect(401);
    await request(app.getHttpServer())
      .get('/api/metrics')
      .set('Authorization', `Bearer ${fanToken}`)
      .expect(403);
  });

  it('returns structured realtime and pipeline observability metrics for admin JWT', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/metrics')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);

    expect(typeof res.body.instanceId).toBe('string');
    expect(typeof res.body.uptimeSeconds).toBe('number');
    expect(res.body.realtime).toMatchObject({
      wsActiveConnections: expect.any(Number),
      wsReplayRequestsTotal: expect.any(Number),
      wsReplayedEventsTotal: expect.any(Number),
      sequenceGapsDetectedTotal: expect.any(Number),
      redisPublishFailuresTotal: expect.any(Number),
      ballBroadcastLatencyMs: {
        count: expect.any(Number),
        p50: expect.any(Number),
        p95: expect.any(Number),
        p99: expect.any(Number),
        max: expect.any(Number),
      },
      chatModerationTotal: {
        approved: expect.any(Number),
        rejected: expect.any(Number),
        unavailable: expect.any(Number),
      },
    });
    expect(res.body.pipeline).toMatchObject({
      ballGenerationTotal: expect.any(Number),
      commentaryQueueBacklog: expect.any(Number),
      outboxPendingCount: expect.any(Number),
    });
  });
});
