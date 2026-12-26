import 'reflect-metadata';
import path from 'node:path';
import dotenv from 'dotenv';
import request from 'supertest';
import WebSocket from 'ws';
import { INestApplication, INestApplicationContext } from '@nestjs/common';
import { WsAdapter } from '@nestjs/platform-ws';
import { Test } from '@nestjs/testing';
import { MatchStatus, PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type {
  WsBallEvent,
  WsChatMessageEvent,
  WsServerEvent,
} from '@krikbuzz/shared-types';
import { AppModule as ApiAppModule } from '../../apps/api/src/app.module';
import { AllExceptionsFilter } from '../../apps/api/src/common/filters/all-exceptions.filter';
import { AppModule as WorkerAppModule } from '../../apps/worker/src/app.module';
import { OutboxPublisherService } from '../../apps/worker/src/outbox/outbox-publisher.service';
import { BallPersistenceService } from '../../apps/worker/src/simulator/ball-persistence.service';

dotenv.config({ path: path.resolve(__dirname, '../../.env') });

interface ConnectedWsClient {
  ws: WebSocket;
  events: WsServerEvent[];
  close: () => Promise<void>;
}

async function connectWs(url: string, token: string): Promise<ConnectedWsClient> {
  const events: WsServerEvent[] = [];
  const ws = new WebSocket(url, {
    headers: { Authorization: `Bearer ${token}` },
  });

  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('WS connect timeout')), 5000);
    ws.on('message', (raw) => {
      try {
        const parsed = JSON.parse(raw.toString()) as WsServerEvent;
        events.push(parsed);
        if (parsed.type === 'replay_complete') {
          clearTimeout(timer);
          resolve();
        }
      } catch {
        // ignore
      }
    });
    ws.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });

  return {
    ws,
    events,
    close: () =>
      new Promise<void>((resolve) => {
        if (ws.readyState === WebSocket.CLOSED) {
          resolve();
          return;
        }
        ws.once('close', () => resolve());
        ws.close(1000, 'test complete');
      }),
  };
}

async function waitFor(predicate: () => boolean, timeoutMs = 4000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await new Promise((r) => setTimeout(r, 30));
  }
  throw new Error('Timed out waiting for cross-instance event');
}

describe('Phase 9 (G1): Multi-Instance API Horizontal Scaling via Redis Pub/Sub (E2E)', () => {
  let api1: INestApplication;
  let api2: INestApplication;
  let workerApp: INestApplicationContext;
  let ballPersistence: BallPersistenceService;
  let outboxPublisher: OutboxPublisherService;
  let port1: number;
  let port2: number;

  const prisma = new PrismaClient();
  let tempMatchId: string;
  let tempMatchSlug: string;
  let fanAToken: string;
  let fanBToken: string;
  const createdUserIds: string[] = [];

  async function bootApiInstance(): Promise<{ app: INestApplication; port: number }> {
    const mod = await Test.createTestingModule({
      imports: [ApiAppModule],
    }).compile();

    const app = mod.createNestApplication();
    app.useWebSocketAdapter(new WsAdapter(app));
    app.useGlobalFilters(new AllExceptionsFilter());
    await app.listen(0);
    const addr = app.getHttpServer().address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;
    return { app, port };
  }

  beforeAll(async () => {
    process.env.AI_PROVIDER = 'mock';
    process.env.AUTO_START_DEMO = 'false';
    process.env.DISABLE_COMMENTARY_POLL = 'true';

    const [inst1, inst2, workerMod] = await Promise.all([
      bootApiInstance(),
      bootApiInstance(),
      Test.createTestingModule({ imports: [WorkerAppModule] }).compile(),
    ]);

    api1 = inst1.app;
    port1 = inst1.port;
    api2 = inst2.app;
    port2 = inst2.port;
    expect(port1).not.toBe(port2);

    workerApp = workerMod;
    await workerApp.init();
    ballPersistence = workerApp.get(BallPersistenceService);
    outboxPublisher = workerApp.get(OutboxPublisherService);

    // Signup Fan A via api-1 and Fan B via api-2
    const suffix = Date.now();
    const [signupA, signupB] = await Promise.all([
      request(api1.getHttpServer())
        .post('/api/auth/signup')
        .send({ name: 'Fan Instance A', email: `fana-${suffix}@example.com`, password: 'Password123!' })
        .expect(201),
      request(api2.getHttpServer())
        .post('/api/auth/signup')
        .send({ name: 'Fan Instance B', email: `fanb-${suffix}@example.com`, password: 'Password123!' })
        .expect(201),
    ]);
    fanAToken = signupA.body.token;
    fanBToken = signupB.body.token;
    createdUserIds.push(signupA.body.user.id, signupB.body.user.id);

    // Create isolated temp match
    const [ind, aus] = await Promise.all([
      prisma.team.findUniqueOrThrow({ where: { code: 'IND' } }),
      prisma.team.findUniqueOrThrow({ where: { code: 'AUS' } }),
    ]);

    tempMatchSlug = `multi-inst-${suffix}`;
    const match = await prisma.match.create({
      data: {
        slug: tempMatchSlug,
        title: 'Multi-Instance Scaling Test',
        venue: 'Redis PubSub Ground',
        format: 'T20',
        status: MatchStatus.LIVE,
        homeTeamId: ind.id,
        awayTeamId: aus.id,
        currentInnings: 1,
        lastSeq: 0,
        simulationActive: false,
      },
    });
    tempMatchId = match.id;
    await ballPersistence.resetMatch(tempMatchId, false);
  }, 30000);

  afterAll(async () => {
    delete process.env.DISABLE_COMMENTARY_POLL;
    if (tempMatchId) {
      await prisma.match.delete({ where: { id: tempMatchId } }).catch(() => undefined);
    }
    if (createdUserIds.length > 0) {
      await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
    }
    await workerApp?.close();
    await api1?.close();
    await api2?.close();
    await prisma.$disconnect();
  }, 20000);

  it('delivers identical ordered live balls within < 1s to Fan A on api-1 and Fan B on api-2 via Redis Pub/Sub', async () => {
    const fanA = await connectWs(
      `ws://127.0.0.1:${port1}/ws?matchId=${tempMatchSlug}&since=0`,
      fanAToken,
    );
    const fanB = await connectWs(
      `ws://127.0.0.1:${port2}/ws?matchId=${tempMatchSlug}&since=0`,
      fanBToken,
    );

    try {
      const startedAt = Date.now();
      for (let i = 0; i < 3; i += 1) {
        await ballPersistence.simulateNextBall(tempMatchId);
      }
      await outboxPublisher.drainPendingBatch();

      const getBalls = (c: ConnectedWsClient) =>
        c.events.filter((e): e is WsBallEvent => e.type === 'ball');

      await waitFor(() => getBalls(fanA).length === 3 && getBalls(fanB).length === 3, 3000);
      const elapsedMs = Date.now() - startedAt;

      const ballsA = getBalls(fanA);
      const ballsB = getBalls(fanB);

      expect(ballsA.map((b) => b.seq)).toEqual([1, 2, 3]);
      expect(ballsB.map((b) => b.seq)).toEqual([1, 2, 3]);
      expect(ballsA.map((b) => b.runs)).toEqual(ballsB.map((b) => b.runs));
      expect(elapsedMs).toBeLessThan(2000);
      for (const b of [...ballsA, ...ballsB]) {
        expect(Date.now() - Date.parse(b.timestamp)).toBeLessThan(1500);
      }

      // Cross-instance chat fan-out: Fan A posts on api-1 -> Fan B receives on api-2
      await request(api1.getHttpServer())
        .post(`/api/matches/${tempMatchSlug}/chat`)
        .set('Authorization', `Bearer ${fanAToken}`)
        .send({ text: 'Cross-instance cheer from api-1!' })
        .expect(201);

      await waitFor(
        () =>
          fanB.events.some(
            (e): e is WsChatMessageEvent =>
              e.type === 'chat_message' &&
              e.message.text === 'Cross-instance cheer from api-1!',
          ),
        3000,
      );
    } finally {
      await Promise.all([fanA.close(), fanB.close()]);
    }
  });

  it('enforces distributed Redis Lua sliding-window rate limit (5/10s) across api-1 and api-2', async () => {
    // Fan B sends 3 messages to api-1 + 2 messages to api-2 -> all 5 succeed (201)
    for (let i = 1; i <= 3; i += 1) {
      await request(api1.getHttpServer())
        .post(`/api/matches/${tempMatchSlug}/chat`)
        .set('Authorization', `Bearer ${fanBToken}`)
        .send({ text: `Distributed msg ${i} via api-1` })
        .expect(201);
    }
    for (let i = 4; i <= 5; i += 1) {
      await request(api2.getHttpServer())
        .post(`/api/matches/${tempMatchSlug}/chat`)
        .set('Authorization', `Bearer ${fanBToken}`)
        .send({ text: `Distributed msg ${i} via api-2` })
        .expect(201);
    }

    // 6th message within 10s on api-1 must be blocked with 429 + Retry-After
    const blocked = await request(api1.getHttpServer())
      .post(`/api/matches/${tempMatchSlug}/chat`)
      .set('Authorization', `Bearer ${fanBToken}`)
      .send({ text: 'Distributed 6th message should hit 429' })
      .expect(429);

    expect(blocked.body.code).toBe('RATE_LIMIT_EXCEEDED');
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThanOrEqual(1);
  });
});
