import 'reflect-metadata';
import path from 'node:path';
import dotenv from 'dotenv';
import request from 'supertest';
import { INestApplication, INestApplicationContext } from '@nestjs/common';
import { WsAdapter } from '@nestjs/platform-ws';
import { Test } from '@nestjs/testing';
import { ExtraType, MatchStatus, WicketType } from '@prisma/client';
import Redis from 'ioredis';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { REDIS_CHANNELS } from '@krikbuzz/api-contracts';
import type { WsLeaderboardUpdateEvent } from '@krikbuzz/shared-types';
import { AppModule as ApiAppModule } from '../../apps/api/src/app.module';
import { AllExceptionsFilter } from '../../apps/api/src/common/filters/all-exceptions.filter';
import { AppModule as WorkerAppModule } from '../../apps/worker/src/app.module';
import { PrismaService as WorkerPrismaService } from '../../apps/worker/src/database/prisma.service';
import { OutboxPublisherService } from '../../apps/worker/src/outbox/outbox-publisher.service';
import { PredictionScorerService } from '../../apps/worker/src/prediction-scorer/prediction-scorer.service';
import { BallPersistenceService } from '../../apps/worker/src/simulator/ball-persistence.service';

dotenv.config({ path: path.resolve(__dirname, '../../.env') });

interface TestFan {
  id: string;
  email: string;
  name: string;
  token: string;
}

describe('Phase 5: Predictions & Live Leaderboard (Integration)', () => {
  let apiApp: INestApplication;
  let workerApp: INestApplicationContext;
  let prisma: WorkerPrismaService;
  let ballPersistence: BallPersistenceService;
  let predictionScorer: PredictionScorerService;
  let outboxPublisher: OutboxPublisherService;
  let redisSub: Redis;

  let tempMatchId: string;
  let tempMatchSlug: string;
  let tieMatchId: string;
  let tieMatchSlug: string;
  const createdUserIds: string[] = [];

  async function signupFan(name: string, prefix: string): Promise<TestFan> {
    const email = `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@example.com`;
    const res = await request(apiApp.getHttpServer())
      .post('/api/auth/signup')
      .send({ name, email, password: 'Password123!' })
      .expect(201);
    createdUserIds.push(res.body.user.id);
    return {
      id: res.body.user.id,
      email,
      name,
      token: res.body.token,
    };
  }

  async function insertBall(params: {
    matchId: string;
    inningsId: string;
    inningsNumber: number;
    seq: number;
    overNumber: number;
    ballNumber: number;
    strikerId: string;
    nonStrikerId: string;
    bowlerId: string;
    batterRuns: number;
    extras?: number;
    extraType?: ExtraType;
    isLegal?: boolean;
  }) {
    const extras = params.extras ?? 0;
    const totalRuns = params.batterRuns + extras;
    await prisma.ball.create({
      data: {
        matchId: params.matchId,
        inningsId: params.inningsId,
        inningsNumber: params.inningsNumber,
        seq: params.seq,
        overNumber: params.overNumber,
        ballNumber: params.ballNumber,
        strikerId: params.strikerId,
        nonStrikerId: params.nonStrikerId,
        bowlerId: params.bowlerId,
        batterRuns: params.batterRuns,
        extras,
        extraType: params.extraType ?? ExtraType.NONE,
        totalRuns,
        bowlerConcededRuns: totalRuns,
        isLegal: params.isLegal ?? true,
        isWicket: false,
        wicketType: WicketType.NONE,
      },
    });
    await prisma.match.update({
      where: { id: params.matchId },
      data: { lastSeq: params.seq },
    });
  }

  beforeAll(async () => {
    process.env.AUTO_START_DEMO = 'false';

    const apiModuleRef = await Test.createTestingModule({
      imports: [ApiAppModule],
    }).compile();

    apiApp = apiModuleRef.createNestApplication();
    apiApp.useWebSocketAdapter(new WsAdapter(apiApp));
    apiApp.useGlobalFilters(new AllExceptionsFilter());
    await apiApp.init();

    const workerModuleRef = await Test.createTestingModule({
      imports: [WorkerAppModule],
    }).compile();
    workerApp = workerModuleRef;
    await workerApp.init();

    prisma = workerApp.get(WorkerPrismaService);
    ballPersistence = workerApp.get(BallPersistenceService);
    predictionScorer = workerApp.get(PredictionScorerService);
    outboxPublisher = workerApp.get(OutboxPublisherService);

    redisSub = new Redis(process.env.REDIS_URL ?? 'redis://localhost:6380');

    const [ind, aus] = await Promise.all([
      prisma.team.findUniqueOrThrow({ where: { code: 'IND' } }),
      prisma.team.findUniqueOrThrow({ where: { code: 'AUS' } }),
    ]);

    const stamp = Date.now();
    tempMatchSlug = `pred-test-${stamp}`;
    tieMatchSlug = `pred-tie-${stamp}`;

    const [m1, m2] = await Promise.all([
      prisma.match.create({
        data: {
          slug: tempMatchSlug,
          title: 'Predictions Integration Match',
          venue: 'Test Arena',
          format: 'T20',
          status: MatchStatus.LIVE,
          homeTeamId: ind.id,
          awayTeamId: aus.id,
          simulationActive: false,
          simulationIntervalMs: 2000,
        },
      }),
      prisma.match.create({
        data: {
          slug: tieMatchSlug,
          title: 'Leaderboard Tie-Breaker Match',
          venue: 'Test Arena 2',
          format: 'T20',
          status: MatchStatus.LIVE,
          homeTeamId: ind.id,
          awayTeamId: aus.id,
          simulationActive: false,
          simulationIntervalMs: 2000,
        },
      }),
    ]);

    tempMatchId = m1.id;
    tieMatchId = m2.id;
    await ballPersistence.resetMatch(tempMatchId, false);
    await ballPersistence.resetMatch(tieMatchId, false);
    await prisma.match.updateMany({
      where: { id: { in: [tempMatchId, tieMatchId] } },
      data: { status: MatchStatus.LIVE },
    });
  });

  afterAll(async () => {
    if (redisSub) {
      await redisSub.quit().catch(() => undefined);
    }
    if (prisma) {
      if (tempMatchId) {
        await prisma.match.delete({ where: { id: tempMatchId } }).catch(() => undefined);
      }
      if (tieMatchId) {
        await prisma.match.delete({ where: { id: tieMatchId } }).catch(() => undefined);
      }
      if (createdUserIds.length > 0) {
        await prisma.user
          .deleteMany({ where: { id: { in: createdUserIds } } })
          .catch(() => undefined);
      }
    }
    if (workerApp) {
      await workerApp.close();
    }
    if (apiApp) {
      await apiApp.close();
    }
  });

  it('validates auth & input, accepts overNumber and over alias, and lists user predictions via /predictions/me', async () => {
    const fan = await signupFan('Aarav Sharma', 'pred-valid');

    // Unauthenticated -> 401
    await request(apiApp.getHttpServer())
      .post(`/api/matches/${tempMatchSlug}/predictions`)
      .send({ overNumber: 1, bucket: '6-10' })
      .expect(401);

    // Invalid bucket -> 400 VALIDATION_ERROR
    const badBucket = await request(apiApp.getHttpServer())
      .post(`/api/matches/${tempMatchSlug}/predictions`)
      .set('Authorization', `Bearer ${fan.token}`)
      .send({ overNumber: 1, bucket: '99+' })
      .expect(400);
    expect(badBucket.body.code).toBe('VALIDATION_ERROR');

    // Valid with canonical overNumber -> 201
    const res1 = await request(apiApp.getHttpServer())
      .post(`/api/matches/${tempMatchSlug}/predictions`)
      .set('Authorization', `Bearer ${fan.token}`)
      .send({ overNumber: 1, bucket: '6-10' })
      .expect(201);
    expect(res1.body).toMatchObject({
      matchId: tempMatchSlug,
      innings: 1,
      overNumber: 1,
      bucket: '6-10',
      status: 'LOCKED_PENDING_OVER',
    });

    // Valid with `over` alias -> 201
    const res2 = await request(apiApp.getHttpServer())
      .post(`/api/matches/${tempMatchSlug}/predictions`)
      .set('Authorization', `Bearer ${fan.token}`)
      .send({ over: 5, bucket: '11+' })
      .expect(201);
    expect(res2.body.overNumber).toBe(5);
    expect(res2.body.bucket).toBe('11+');

    // GET /predictions/me returns both in ascending over order
    const mine = await request(apiApp.getHttpServer())
      .get(`/api/matches/${tempMatchSlug}/predictions/me`)
      .set('Authorization', `Bearer ${fan.token}`)
      .expect(200);
    expect(mine.body.matchId).toBe(tempMatchSlug);
    expect(mine.body.predictions).toHaveLength(2);
    expect(mine.body.predictions[0]).toMatchObject({
      overNumber: 1,
      bucket: '6-10',
      status: 'LOCKED_PENDING_OVER',
      result: null,
    });
    expect(mine.body.predictions[1]).toMatchObject({
      overNumber: 5,
      bucket: '11+',
      status: 'LOCKED_PENDING_OVER',
      result: null,
    });
  });

  it('allows exactly 1 success and rejects 4 duplicates with 409 under 5 concurrent submissions', async () => {
    const fan = await signupFan('Concurrent Fan', 'pred-race');

    const responses = await Promise.all(
      Array.from({ length: 5 }, () =>
        request(apiApp.getHttpServer())
          .post(`/api/matches/${tempMatchSlug}/predictions`)
          .set('Authorization', `Bearer ${fan.token}`)
          .send({ overNumber: 6, bucket: '0-5' }),
      ),
    );

    const created = responses.filter((r) => r.status === 201);
    const conflicts = responses.filter((r) => r.status === 409);

    expect(created).toHaveLength(1);
    expect(conflicts).toHaveLength(4);
    for (const c of conflicts) {
      expect(c.body.code).toBe('PREDICTION_ALREADY_EXISTS');
    }
  });

  it('locks predictions immediately after the first recorded delivery of an over (even a WIDE)', async () => {
    const fan = await signupFan('Late Fan', 'pred-wide');
    const innings1 = await prisma.matchInnings.findUniqueOrThrow({
      where: { matchId_inningsNumber: { matchId: tempMatchId, inningsNumber: 1 } },
    });

    // Record a single WIDE ball (0 legal balls!) in over 2
    await insertBall({
      matchId: tempMatchId,
      inningsId: innings1.id,
      inningsNumber: 1,
      seq: 1,
      overNumber: 2,
      ballNumber: 0,
      strikerId: innings1.strikerId!,
      nonStrikerId: innings1.nonStrikerId!,
      bowlerId: innings1.currentBowlerId!,
      batterRuns: 0,
      extras: 1,
      extraType: ExtraType.WIDE,
      isLegal: false,
    });

    const lockedRes = await request(apiApp.getHttpServer())
      .post(`/api/matches/${tempMatchSlug}/predictions`)
      .set('Authorization', `Bearer ${fan.token}`)
      .send({ overNumber: 2, bucket: '6-10' })
      .expect(409);
    expect(lockedRes.body.code).toBe('PREDICTION_OVER_LOCKED');

    // Over 3 still has 0 recorded deliveries -> must remain open (201)
    await request(apiApp.getHttpServer())
      .post(`/api/matches/${tempMatchSlug}/predictions`)
      .set('Authorization', `Bearer ${fan.token}`)
      .send({ overNumber: 3, bucket: '6-10' })
      .expect(201);
  });

  it('scores exact (10), adjacent (3), and incorrect (0) idempotently and publishes leaderboard_update via Outbox -> Redis', async () => {
    const [fanExact, fanAdj, fanZero] = await Promise.all([
      signupFan('Exact User', 'pred-exact'),
      signupFan('Adjacent User', 'pred-adj'),
      signupFan('Zero User', 'pred-zero'),
    ]);

    // All 3 predict over 4 before any delivery is bowled in over 4
    await Promise.all([
      request(apiApp.getHttpServer())
        .post(`/api/matches/${tempMatchSlug}/predictions`)
        .set('Authorization', `Bearer ${fanExact.token}`)
        .send({ overNumber: 4, bucket: '0-5' })
        .expect(201),
      request(apiApp.getHttpServer())
        .post(`/api/matches/${tempMatchSlug}/predictions`)
        .set('Authorization', `Bearer ${fanAdj.token}`)
        .send({ overNumber: 4, bucket: '6-10' })
        .expect(201),
      request(apiApp.getHttpServer())
        .post(`/api/matches/${tempMatchSlug}/predictions`)
        .set('Authorization', `Bearer ${fanZero.token}`)
        .send({ overNumber: 4, bucket: '11+' })
        .expect(201),
    ]);

    // Warm leaderboard cache before scoring (should be empty [])
    const beforeLb = await request(apiApp.getHttpServer())
      .get(`/api/matches/${tempMatchSlug}/leaderboard`)
      .expect(200);
    expect(beforeLb.body.entries).toEqual([]);

    // Insert 6 legal balls in over 4 totaling 4 runs (bucket "0-5")
    const innings1 = await prisma.matchInnings.findUniqueOrThrow({
      where: { matchId_inningsNumber: { matchId: tempMatchId, inningsNumber: 1 } },
    });
    const overRuns = [1, 0, 2, 0, 1, 0]; // total = 4 ("0-5")
    for (let i = 0; i < overRuns.length; i++) {
      await insertBall({
        matchId: tempMatchId,
        inningsId: innings1.id,
        inningsNumber: 1,
        seq: 10 + i,
        overNumber: 4,
        ballNumber: i + 1,
        strikerId: innings1.strikerId!,
        nonStrikerId: innings1.nonStrikerId!,
        bowlerId: innings1.currentBowlerId!,
        batterRuns: overRuns[i]!,
      });
    }

    // Subscribe to Redis match channel to capture LEADERBOARD_UPDATED outbox event
    const receivedUpdates: WsLeaderboardUpdateEvent[] = [];
    const channel = REDIS_CHANNELS.MATCH_EVENTS(tempMatchId);
    await redisSub.subscribe(channel);
    redisSub.on('message', (ch, raw) => {
      if (ch === channel) {
        const parsed = JSON.parse(raw) as { type?: string };
        if (parsed.type === 'leaderboard_update') {
          receivedUpdates.push(parsed as WsLeaderboardUpdateEvent);
        }
      }
    });

    // First scoreOver run -> scores all 3 predictions
    const firstScore = await predictionScorer.scoreOver(tempMatchId, 1, 4);
    expect(firstScore).toEqual({
      scoredCount: 3,
      actualRuns: 4,
      actualBucket: '0-5',
    });

    await outboxPublisher.drainPendingBatch();
    await new Promise((r) => setTimeout(r, 150));

    expect(receivedUpdates).toHaveLength(1);
    expect(receivedUpdates[0]).toMatchObject({
      type: 'leaderboard_update',
      matchId: tempMatchSlug,
      innings: 1,
      scoredOver: 4,
      actualRuns: 4,
      actualBucket: '0-5',
    });

    // Second scoreOver run -> MUST be 100% idempotent (0 newly scored, no duplicate event)
    const secondScore = await predictionScorer.scoreOver(tempMatchId, 1, 4);
    expect(secondScore.scoredCount).toBe(0);
    await outboxPublisher.drainPendingBatch();
    await new Promise((r) => setTimeout(r, 100));
    expect(receivedUpdates).toHaveLength(1);

    // Cache was invalidated -> GET /leaderboard reflects 10, 3, 0 immediately
    const afterLb = await request(apiApp.getHttpServer())
      .get(`/api/matches/${tempMatchSlug}/leaderboard`)
      .expect(200);
    expect(afterLb.body.entries).toHaveLength(3);
    expect(afterLb.body.entries[0]).toMatchObject({
      rank: 1,
      userId: fanExact.id,
      initials: 'EU',
      totalPoints: 10,
      exactPredictions: 1,
      totalPredictions: 1,
    });
    expect(afterLb.body.entries[1]).toMatchObject({
      rank: 2,
      userId: fanAdj.id,
      totalPoints: 3,
      exactPredictions: 0,
      totalPredictions: 1,
    });
    expect(afterLb.body.entries[2]).toMatchObject({
      rank: 3,
      userId: fanZero.id,
      totalPoints: 0,
      exactPredictions: 0,
      totalPredictions: 1,
    });

    // Verify /predictions/me now shows SCORED status and exact points
    const myExact = await request(apiApp.getHttpServer())
      .get(`/api/matches/${tempMatchSlug}/predictions/me`)
      .set('Authorization', `Bearer ${fanExact.token}`)
      .expect(200);
    expect(myExact.body.predictions[0]).toMatchObject({
      overNumber: 4,
      status: 'SCORED',
      result: {
        actualRuns: 4,
        actualBucket: '0-5',
        points: 10,
      },
    });

    await redisSub.unsubscribe(channel);
  });

  it('orders leaderboard strictly by totalPoints DESC, exactPredictions DESC, then earliest scoredAt ASC', async () => {
    // 4 users on isolated tieMatchId:
    // - uMoreExact: 3 exacts (30 pts, 3 exact) -> Rank 1
    // - uMoreAdj: 10 adjacents (30 pts, 0 exact) -> Rank 2 (same 30 pts, fewer exacts)
    // - uEarly: 1 exact in over 1 (10 pts, 1 exact, scored earlier) -> Rank 3
    // - uLate: 1 exact in over 2 (10 pts, 1 exact, scored later) -> Rank 4
    const [uMoreExact, uMoreAdj, uEarly, uLate] = await Promise.all([
      signupFan('Exact Champion', 'tie-ex'),
      signupFan('Adjacent Grinder', 'tie-adj'),
      signupFan('Early Bird', 'tie-early'),
      signupFan('Late Arrival', 'tie-late'),
    ]);

    // Submit predictions before balls are bowled for overs 1..10
    for (let over = 1; over <= 3; over++) {
      await request(apiApp.getHttpServer())
        .post(`/api/matches/${tieMatchSlug}/predictions`)
        .set('Authorization', `Bearer ${uMoreExact.token}`)
        .send({ overNumber: over, bucket: '0-5' })
        .expect(201);
    }
    for (let over = 1; over <= 10; over++) {
      await request(apiApp.getHttpServer())
        .post(`/api/matches/${tieMatchSlug}/predictions`)
        .set('Authorization', `Bearer ${uMoreAdj.token}`)
        .send({ overNumber: over, bucket: '6-10' })
        .expect(201);
    }
    await request(apiApp.getHttpServer())
      .post(`/api/matches/${tieMatchSlug}/predictions`)
      .set('Authorization', `Bearer ${uEarly.token}`)
      .send({ overNumber: 1, bucket: '0-5' })
      .expect(201);
    await request(apiApp.getHttpServer())
      .post(`/api/matches/${tieMatchSlug}/predictions`)
      .set('Authorization', `Bearer ${uLate.token}`)
      .send({ overNumber: 2, bucket: '0-5' })
      .expect(201);

    const innings1 = await prisma.matchInnings.findUniqueOrThrow({
      where: { matchId_inningsNumber: { matchId: tieMatchId, inningsNumber: 1 } },
    });

    // Score overs 1..10 each with 2 runs ("0-5" bucket)
    let seq = 1;
    for (let over = 1; over <= 10; over++) {
      await insertBall({
        matchId: tieMatchId,
        inningsId: innings1.id,
        inningsNumber: 1,
        seq: seq++,
        overNumber: over,
        ballNumber: 1,
        strikerId: innings1.strikerId!,
        nonStrikerId: innings1.nonStrikerId!,
        bowlerId: innings1.currentBowlerId!,
        batterRuns: 2,
      });
      await predictionScorer.scoreOver(tieMatchId, 1, over);
      if (over === 1) {
        // Ensure distinct scored_at timestamp between over 1 (uEarly) and over 2 (uLate)
        await new Promise((r) => setTimeout(r, 30));
      }
    }

    const lb = await request(apiApp.getHttpServer())
      .get(`/api/matches/${tieMatchSlug}/leaderboard`)
      .expect(200);

    expect(lb.body.entries.map((e: { userId: string }) => e.userId)).toEqual([
      uMoreExact.id,
      uMoreAdj.id,
      uEarly.id,
      uLate.id,
    ]);
    expect(lb.body.entries.map((e: { totalPoints: number }) => e.totalPoints)).toEqual([
      30, 30, 10, 10,
    ]);
    expect(
      lb.body.entries.map((e: { exactPredictions: number }) => e.exactPredictions),
    ).toEqual([3, 0, 1, 1]);
  });
});
