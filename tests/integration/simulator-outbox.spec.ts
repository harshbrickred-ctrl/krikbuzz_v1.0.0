import 'reflect-metadata';
import { INestApplicationContext } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { CommentaryStatus, MatchStatus, OutboxStatus } from '@prisma/client';
import Redis from 'ioredis';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { REDIS_CHANNELS } from '@krikbuzz/api-contracts';
import type { WsBallEvent } from '@krikbuzz/shared-types';
import { AppModule as WorkerAppModule } from '../../apps/worker/src/app.module';
import { PrismaService } from '../../apps/worker/src/database/prisma.service';
import { RedisService } from '../../apps/worker/src/database/redis.service';
import { OutboxPublisherService } from '../../apps/worker/src/outbox/outbox-publisher.service';
import { BallPersistenceService } from '../../apps/worker/src/simulator/ball-persistence.service';

async function waitFor(
  predicate: () => boolean | Promise<boolean>,
  timeoutMs = 6000,
  stepMs = 50,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await predicate()) return;
    await new Promise((r) => setTimeout(r, stepMs));
  }
  throw new Error(`Timed out after ${timeoutMs}ms waiting for condition`);
}

describe('Phase 3: Ball Simulator Worker & Transactional Outbox', () => {
  let workerApp: INestApplicationContext;
  let prisma: PrismaService;
  let redisService: RedisService;
  let ballPersistence: BallPersistenceService;
  let outboxPublisher: OutboxPublisherService;
  let testSub: Redis;
  let tempMatchId: string;

  beforeAll(async () => {
    process.env.AUTO_START_DEMO = 'false';
    process.env.DISABLE_COMMENTARY_POLL = 'true';

    const moduleRef = await Test.createTestingModule({
      imports: [WorkerAppModule],
    }).compile();

    workerApp = moduleRef;
    await workerApp.init();

    prisma = workerApp.get(PrismaService);
    redisService = workerApp.get(RedisService);
    ballPersistence = workerApp.get(BallPersistenceService);
    outboxPublisher = workerApp.get(OutboxPublisherService);

    const [ind, aus] = await Promise.all([
      prisma.team.findUniqueOrThrow({ where: { code: 'IND' } }),
      prisma.team.findUniqueOrThrow({ where: { code: 'AUS' } }),
    ]);

    const match = await prisma.match.create({
      data: {
        slug: `sim-test-${Date.now()}`,
        title: 'IND vs AUS Simulator Integration Test',
        venue: 'Test Oval',
        format: 'T20',
        status: MatchStatus.SCHEDULED,
        homeTeamId: ind.id,
        awayTeamId: aus.id,
        simulationActive: false,
        simulationIntervalMs: 500,
      },
    });
    tempMatchId = match.id;
    await ballPersistence.resetMatch(tempMatchId, false);

    testSub = new Redis(process.env.REDIS_URL ?? 'redis://localhost:6380');
  });

  afterAll(async () => {
    delete process.env.DISABLE_COMMENTARY_POLL;
    if (tempMatchId) {
      await redisService.publish(REDIS_CHANNELS.SIMULATOR_CONTROL, {
        matchId: tempMatchId,
        action: 'stop',
      });
      await new Promise((r) => setTimeout(r, 150));
      await prisma.match.delete({ where: { id: tempMatchId } }).catch(() => undefined);
    }
    if (testSub) {
      await testSub.quit().catch(() => undefined);
    }
    if (workerApp) {
      await workerApp.close();
    }
  });

  it('generates continuous deliveries via Redis control, creates PENDING commentary, and publishes outbox events to Redis Pub/Sub', async () => {
    const receivedEvents: WsBallEvent[] = [];
    const channel = REDIS_CHANNELS.MATCH_EVENTS(tempMatchId);
    await testSub.subscribe(channel);
    testSub.on('message', (ch, msg) => {
      if (ch === channel) {
        receivedEvents.push(JSON.parse(msg) as WsBallEvent);
      }
    });

    await prisma.match.update({
      where: { id: tempMatchId },
      data: {
        status: MatchStatus.LIVE,
        simulationActive: true,
        simulationIntervalMs: 500,
      },
    });

    await redisService.publish(REDIS_CHANNELS.SIMULATOR_CONTROL, {
      matchId: tempMatchId,
      action: 'start',
      intervalMs: 500,
    });

    await waitFor(() => receivedEvents.length >= 3, 6000);

    await prisma.match.update({
      where: { id: tempMatchId },
      data: { simulationActive: false },
    });
    await redisService.publish(REDIS_CHANNELS.SIMULATOR_CONTROL, {
      matchId: tempMatchId,
      action: 'stop',
    });

    // Wait briefly for any in-flight tick + outbox flush to finish
    await new Promise((r) => setTimeout(r, 250));
    await outboxPublisher.drainPendingBatch();

    expect(receivedEvents.length).toBeGreaterThanOrEqual(3);
    for (let i = 0; i < receivedEvents.length; i++) {
      const evt = receivedEvents[i]!;
      expect(evt.type).toBe('ball');
      expect(evt.seq).toBe(i + 1);
      expect(evt.innings).toBe(1);
      expect(evt.commentary).toBeNull();
      expect(evt.scoreboard).toBeDefined();
      expect(typeof evt.scoreboard.oversDisplay).toBe('string');
    }

    const [matchRow, balls, commentaries, outboxRows] = await Promise.all([
      prisma.match.findUniqueOrThrow({ where: { id: tempMatchId } }),
      prisma.ball.findMany({
        where: { matchId: tempMatchId },
        orderBy: { seq: 'asc' },
      }),
      prisma.commentary.findMany({
        where: { ball: { matchId: tempMatchId } },
      }),
      prisma.outboxEvent.findMany({
        where: { matchId: tempMatchId },
        orderBy: { id: 'asc' },
      }),
    ]);

    expect(balls.length).toBe(matchRow.lastSeq);
    expect(balls.length).toBeGreaterThanOrEqual(3);
    expect(balls.map((b) => b.seq)).toEqual(balls.map((_, idx) => idx + 1));

    expect(commentaries.length).toBe(balls.length);
    for (const c of commentaries) {
      expect(c.status).toBe(CommentaryStatus.PENDING);
    }

    expect(outboxRows.length).toBe(balls.length);
    for (const row of outboxRows) {
      expect(row.status).toBe(OutboxStatus.PUBLISHED);
      expect(row.publishedAt).not.toBeNull();
    }

    await testSub.unsubscribe(channel);
  });

  it('preserves monotonic seq across Innings 1 -> Innings 2 transition without resetting', async () => {
    // Fast-forward Innings 1 to 1 legal ball left (19.5 overs, 9 wickets down)
    await prisma.matchInnings.update({
      where: {
        matchId_inningsNumber: { matchId: tempMatchId, inningsNumber: 1 },
      },
      data: {
        legalBalls: 119,
        wickets: 9,
        totalRuns: 164,
        isCompleted: false,
      },
    });
    await prisma.match.update({
      where: { id: tempMatchId },
      data: { status: MatchStatus.LIVE, currentInnings: 1 },
    });

    // Simulate until a legal delivery completes Innings 1 (max a few tries if wide/noball happens)
    let completedStatus: MatchStatus = MatchStatus.LIVE;
    let lastSeqInInnings1 = 0;
    for (let attempt = 0; attempt < 10; attempt++) {
      // Deterministic rng=0.3 produces a legal non-extra delivery
      const res = await ballPersistence.simulateNextBall(tempMatchId, () => 0.3);
      expect(res).not.toBeNull();
      lastSeqInInnings1 = res!.seq;
      completedStatus = res!.matchStatus;
      if (completedStatus === MatchStatus.INNINGS_BREAK) break;
    }

    expect(completedStatus).toBe(MatchStatus.INNINGS_BREAK);

    const matchAtBreak = await prisma.match.findUniqueOrThrow({
      where: { id: tempMatchId },
    });
    expect(matchAtBreak.lastSeq).toBe(lastSeqInInnings1);

    // Transition to Innings 2
    const started = await ballPersistence.startSecondInnings(tempMatchId);
    expect(started).toBe(true);

    const matchInInnings2 = await prisma.match.findUniqueOrThrow({
      where: { id: tempMatchId },
    });
    expect(matchInInnings2.currentInnings).toBe(2);
    expect(matchInInnings2.status).toBe(MatchStatus.LIVE);
    expect(matchInInnings2.lastSeq).toBe(lastSeqInInnings1);

    const innings2Row = await prisma.matchInnings.findUniqueOrThrow({
      where: {
        matchId_inningsNumber: { matchId: tempMatchId, inningsNumber: 2 },
      },
    });
    const innings1Row = await prisma.matchInnings.findUniqueOrThrow({
      where: {
        matchId_inningsNumber: { matchId: tempMatchId, inningsNumber: 1 },
      },
    });
    expect(innings2Row.targetRuns).toBe(innings1Row.totalRuns + 1);

    // First ball of Innings 2 MUST allocate lastSeqInInnings1 + 1 (never 1!)
    const firstBallInnings2 = await ballPersistence.simulateNextBall(
      tempMatchId,
      () => 0.3,
    );
    expect(firstBallInnings2).not.toBeNull();
    expect(firstBallInnings2!.seq).toBe(lastSeqInInnings1 + 1);
    expect(firstBallInnings2!.inningsNumber).toBe(2);
    expect(firstBallInnings2!.event.innings).toBe(2);
    expect(firstBallInnings2!.event.seq).toBe(lastSeqInInnings1 + 1);
  });

  it('resets match state cleanly to seq 0 and fresh Innings 1', async () => {
    await ballPersistence.resetMatch(tempMatchId, false);

    const [matchRow, ballCount, outboxCount, inningsRows] = await Promise.all([
      prisma.match.findUniqueOrThrow({ where: { id: tempMatchId } }),
      prisma.ball.count({ where: { matchId: tempMatchId } }),
      prisma.outboxEvent.count({ where: { matchId: tempMatchId } }),
      prisma.matchInnings.findMany({ where: { matchId: tempMatchId } }),
    ]);

    expect(matchRow.lastSeq).toBe(0);
    expect(matchRow.currentInnings).toBe(1);
    expect(matchRow.status).toBe(MatchStatus.SCHEDULED);
    expect(matchRow.simulationActive).toBe(false);
    expect(ballCount).toBe(0);
    expect(outboxCount).toBe(0);
    expect(inningsRows).toHaveLength(1);
    expect(inningsRows[0]!.inningsNumber).toBe(1);
    expect(inningsRows[0]!.strikerId).not.toBeNull();
    expect(inningsRows[0]!.nonStrikerId).not.toBeNull();
    expect(inningsRows[0]!.currentBowlerId).not.toBeNull();
  });
});
