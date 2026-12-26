import 'reflect-metadata';
import path from 'node:path';
import dotenv from 'dotenv';
import { INestApplication, INestApplicationContext } from '@nestjs/common';
import { WsAdapter } from '@nestjs/platform-ws';
import { Test } from '@nestjs/testing';
import { CommentaryStatus, MatchStatus } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import type { WsBallEvent, WsErrorEvent, WsReplayCompleteEvent, WsServerEvent } from '@krikbuzz/shared-types';
import { AppModule as ApiAppModule } from '../../apps/api/src/app.module';
import { AllExceptionsFilter } from '../../apps/api/src/common/filters/all-exceptions.filter';
import { JwtTokenService } from '../../apps/api/src/modules/auth/jwt-token.service';
import { MatchHubService } from '../../apps/api/src/modules/realtime/match-hub.service';
import { AppModule as WorkerAppModule } from '../../apps/worker/src/app.module';
import { PrismaService as WorkerPrismaService } from '../../apps/worker/src/database/prisma.service';
import { OutboxPublisherService } from '../../apps/worker/src/outbox/outbox-publisher.service';
import { BallPersistenceService } from '../../apps/worker/src/simulator/ball-persistence.service';

dotenv.config({ path: path.resolve(__dirname, '../../.env') });

interface WsCollector {
  ws: WebSocket;
  events: WsServerEvent[];
  closed: Promise<{ code: number; reason: string }>;
  waitForCount: (count: number, timeoutMs?: number) => Promise<void>;
  waitForEvent: (
    predicate: (e: WsServerEvent) => boolean,
    timeoutMs?: number,
  ) => Promise<WsServerEvent>;
  closeAndWait: () => Promise<void>;
}

function connectWs(url: string, headers?: Record<string, string>): WsCollector {
  const ws = new WebSocket(url, { headers });
  const events: WsServerEvent[] = [];
  const waiters: Array<() => void> = [];

  ws.on('message', (data) => {
    const text = typeof data === 'string' ? data : data.toString('utf8');
    events.push(JSON.parse(text) as WsServerEvent);
    for (const notify of waiters.splice(0, waiters.length)) {
      notify();
    }
  });

  const closed = new Promise<{ code: number; reason: string }>((resolve) => {
    ws.on('close', (code, reasonBuf) => {
      resolve({ code, reason: reasonBuf.toString('utf8') });
      for (const notify of waiters.splice(0, waiters.length)) {
        notify();
      }
    });
  });

  const waitForCondition = async (
    check: () => boolean,
    timeoutMs = 6000,
  ): Promise<void> => {
    const deadline = Date.now() + timeoutMs;
    while (!check()) {
      const remaining = deadline - Date.now();
      if (remaining <= 0) {
        throw new Error(`Timed out after ${timeoutMs}ms waiting for WS condition`);
      }
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, Math.min(remaining, 100));
        waiters.push(() => {
          clearTimeout(timer);
          resolve();
        });
      });
    }
  };

  return {
    ws,
    events,
    closed,
    waitForCount: (count, timeoutMs = 6000) =>
      waitForCondition(() => events.length >= count, timeoutMs),
    waitForEvent: async (predicate, timeoutMs = 6000) => {
      await waitForCondition(() => events.some(predicate), timeoutMs);
      return events.find(predicate)!;
    },
    closeAndWait: async () => {
      if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
        ws.close(1000, 'test done');
      }
      await closed;
    },
  };
}

describe('Phase 4: Native WebSocket Gateway & Zero-Gap Replay (E2E)', () => {
  let apiApp: INestApplication;
  let workerApp: INestApplicationContext;
  let prisma: WorkerPrismaService;
  let ballPersistence: BallPersistenceService;
  let outboxPublisher: OutboxPublisherService;
  let hub: MatchHubService;
  let jwtService: JwtTokenService;

  let wsBaseUrl: string;
  let fanToken: string;
  let matchAId: string;
  let matchASlug: string;
  let matchBId: string;
  let matchBSlug: string;

  beforeAll(async () => {
    process.env.AUTO_START_DEMO = 'false';
    process.env.DISABLE_COMMENTARY_POLL = 'true';

    const apiModuleRef = await Test.createTestingModule({
      imports: [ApiAppModule],
    }).compile();

    apiApp = apiModuleRef.createNestApplication();
    apiApp.useWebSocketAdapter(new WsAdapter(apiApp));
    apiApp.useGlobalFilters(new AllExceptionsFilter());
    await apiApp.init();
    await apiApp.listen(0);

    const addr = apiApp.getHttpServer().address() as { port: number };
    wsBaseUrl = `ws://127.0.0.1:${addr.port}/ws`;

    hub = apiApp.get(MatchHubService);
    jwtService = apiApp.get(JwtTokenService);

    const workerModuleRef = await Test.createTestingModule({
      imports: [WorkerAppModule],
    }).compile();
    workerApp = workerModuleRef;
    await workerApp.init();

    prisma = workerApp.get(WorkerPrismaService);
    ballPersistence = workerApp.get(BallPersistenceService);
    outboxPublisher = workerApp.get(OutboxPublisherService);

    const fanUser = await prisma.user.findUniqueOrThrow({
      where: { email: 'fan@krikbuzz.live' },
    });
    fanToken = jwtService.sign({
      id: fanUser.id,
      email: fanUser.email,
      name: fanUser.name,
      role: fanUser.role,
    });

    const [ind, aus] = await Promise.all([
      prisma.team.findUniqueOrThrow({ where: { code: 'IND' } }),
      prisma.team.findUniqueOrThrow({ where: { code: 'AUS' } }),
    ]);

    const stamp = Date.now();
    matchASlug = `ws-e2e-a-${stamp}`;
    matchBSlug = `ws-e2e-b-${stamp}`;

    const [mA, mB] = await Promise.all([
      prisma.match.create({
        data: {
          slug: matchASlug,
          title: 'WS E2E Match A',
          venue: 'Test Ground A',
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
          slug: matchBSlug,
          title: 'WS E2E Match B',
          venue: 'Test Ground B',
          format: 'T20',
          status: MatchStatus.LIVE,
          homeTeamId: ind.id,
          awayTeamId: aus.id,
          simulationActive: false,
          simulationIntervalMs: 2000,
        },
      }),
    ]);

    matchAId = mA.id;
    matchBId = mB.id;
    await ballPersistence.resetMatch(matchAId, false);
    await ballPersistence.resetMatch(matchBId, false);
    await prisma.match.updateMany({
      where: { id: { in: [matchAId, matchBId] } },
      data: { status: MatchStatus.LIVE },
    });
  });

  afterAll(async () => {
    delete process.env.DISABLE_COMMENTARY_POLL;
    if (hub) {
      hub.beforeReplayQueryHook = null;
    }
    if (prisma) {
      if (matchAId) {
        await prisma.match.delete({ where: { id: matchAId } }).catch(() => undefined);
      }
      if (matchBId) {
        await prisma.match.delete({ where: { id: matchBId } }).catch(() => undefined);
      }
    }
    if (workerApp) {
      await workerApp.close();
    }
    if (apiApp) {
      await apiApp.close();
    }
  });

  it('rejects missing, invalid, and bad-param handshakes with error frame and close code 1008', async () => {
    // 1. Missing token
    const noAuth = connectWs(`${wsBaseUrl}?matchId=${matchASlug}&since=0`);
    const noAuthClosed = await noAuth.closed;
    expect(noAuthClosed.code).toBe(1008);
    expect((noAuth.events[0] as WsErrorEvent | undefined)?.code).toBe('UNAUTHORIZED');

    // 2. Invalid token
    const badAuth = connectWs(
      `${wsBaseUrl}?matchId=${matchASlug}&since=0&token=invalid.jwt.token`,
    );
    const badAuthClosed = await badAuth.closed;
    expect(badAuthClosed.code).toBe(1008);
    expect((badAuth.events[0] as WsErrorEvent | undefined)?.code).toBe('UNAUTHORIZED');

    // 3. Invalid since
    const badSince = connectWs(`${wsBaseUrl}?matchId=${matchASlug}&since=-5`, {
      Authorization: `Bearer ${fanToken}`,
    });
    const badSinceClosed = await badSince.closed;
    expect(badSinceClosed.code).toBe(1008);
    expect((badSince.events[0] as WsErrorEvent | undefined)?.code).toBe('INVALID_SINCE');

    // 4. Unknown matchId
    const unknownMatch = connectWs(`${wsBaseUrl}?matchId=does-not-exist&since=0`, {
      Authorization: `Bearer ${fanToken}`,
    });
    const unknownClosed = await unknownMatch.closed;
    expect(unknownClosed.code).toBe(1008);
    expect((unknownMatch.events[0] as WsErrorEvent | undefined)?.code).toBe('MATCH_NOT_FOUND');
  });

  it('supports both Authorization header and ?token= auth, plus JSON ping/pong', async () => {
    const headerClient = connectWs(`${wsBaseUrl}?matchId=${matchASlug}&since=0`, {
      Authorization: `Bearer ${fanToken}`,
    });
    const rc1 = (await headerClient.waitForEvent(
      (e) => e.type === 'replay_complete',
    )) as WsReplayCompleteEvent;
    expect(rc1.matchId).toBe(matchASlug);
    expect(rc1.replayedCount).toBe(0);

    headerClient.ws.send(JSON.stringify({ type: 'ping' }));
    const pong = await headerClient.waitForEvent((e) => e.type === 'pong');
    expect(pong.type).toBe('pong');
    await headerClient.closeAndWait();

    const queryClient = connectWs(
      `${wsBaseUrl}?matchId=${matchAId}&since=0&token=${encodeURIComponent(fanToken)}`,
    );
    const rc2 = (await queryClient.waitForEvent(
      (e) => e.type === 'replay_complete',
    )) as WsReplayCompleteEvent;
    expect(rc2.matchId).toBe(matchASlug);
    await queryClient.closeAndWait();
  });

  it('replays all missed balls for since=0 and since=mid with accurate cumulative scoreboards and completed commentary', async () => {
    // Persist 6 deterministic balls on Match A
    for (let i = 0; i < 6; i++) {
      await ballPersistence.simulateNextBall(matchAId, () => 0.3);
    }
    await outboxPublisher.drainPendingBatch();

    // Mark ball #2's commentary as COMPLETED to verify inline commentary hydration during replay
    const ball2 = await prisma.ball.findUniqueOrThrow({
      where: { matchId_seq: { matchId: matchAId, seq: 2 } },
    });
    await prisma.commentary.update({
      where: { ballId: ball2.id },
      data: {
        status: CommentaryStatus.COMPLETED,
        content: 'Crisp drive into the gap for a quick run.',
        source: 'ai',
      },
    });

    // Full replay from since=0
    const fullClient = connectWs(`${wsBaseUrl}?matchId=${matchASlug}&since=0`, {
      Authorization: `Bearer ${fanToken}`,
    });
    const fullComplete = (await fullClient.waitForEvent(
      (e) => e.type === 'replay_complete',
    )) as WsReplayCompleteEvent;

    expect(fullComplete.lastReplayedSeq).toBe(6);
    expect(fullComplete.replayedCount).toBe(6);

    const fullBalls = fullClient.events.filter((e): e is WsBallEvent => e.type === 'ball');
    expect(fullBalls.map((b) => b.seq)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(fullBalls[1]!.commentary).toEqual({
      text: 'Crisp drive into the gap for a quick run.',
      source: 'ai',
    });
    expect(fullBalls[0]!.commentary).toBeNull();
    // Monotonically non-decreasing scoreboard runs across replayed balls
    for (let i = 1; i < fullBalls.length; i++) {
      expect(fullBalls[i]!.scoreboard.runs).toBeGreaterThanOrEqual(
        fullBalls[i - 1]!.scoreboard.runs,
      );
    }
    await fullClient.closeAndWait();

    // Mid-match replay from since=3 -> must receive balls 4, 5, 6 ONLY
    const midClient = connectWs(`${wsBaseUrl}?matchId=${matchASlug}&since=3`, {
      Authorization: `Bearer ${fanToken}`,
    });
    const midComplete = (await midClient.waitForEvent(
      (e) => e.type === 'replay_complete',
    )) as WsReplayCompleteEvent;

    expect(midComplete.lastReplayedSeq).toBe(6);
    expect(midComplete.replayedCount).toBe(3);

    const midBalls = midClient.events.filter((e): e is WsBallEvent => e.type === 'ball');
    expect(midBalls.map((b) => b.seq)).toEqual([4, 5, 6]);
    // Verify prefix aggregate totals match ball 6 from fullClient
    expect(midBalls[2]!.scoreboard.runs).toBe(fullBalls[5]!.scoreboard.runs);
    expect(midBalls[2]!.scoreboard.legalBalls).toBe(fullBalls[5]!.scoreboard.legalBalls);
    await midClient.closeAndWait();
  });

  it('handles mid-replay live-ball race condition with zero gaps and zero duplicates', async () => {
    // Match A currently has seq 1..6.
    // While client connects with since=3 and is in REPLAYING state (before PG query completes),
    // trigger live balls 7 and 8 to be persisted and published over Redis Pub/Sub!
    let hookTriggered = false;
    hub.beforeReplayQueryHook = async (mId: string) => {
      if (mId !== matchAId || hookTriggered) return;
      hookTriggered = true;
      await ballPersistence.simulateNextBall(matchAId, () => 0.3); // seq 7
      await ballPersistence.simulateNextBall(matchAId, () => 0.3); // seq 8
      await outboxPublisher.drainPendingBatch();
      // Give Redis Pub/Sub time to deliver seq 7 & 8 into client.liveBuffer before PG query runs
      await new Promise((r) => setTimeout(r, 150));
    };

    const raceClient = connectWs(`${wsBaseUrl}?matchId=${matchASlug}&since=3`, {
      Authorization: `Bearer ${fanToken}`,
    });

    await raceClient.waitForEvent((e) => e.type === 'replay_complete');
    hub.beforeReplayQueryHook = null;

    // Now persist & publish live ball 9 after client transitioned to LIVE
    await ballPersistence.simulateNextBall(matchAId, () => 0.3); // seq 9
    await outboxPublisher.drainPendingBatch();

    await raceClient.waitForEvent((e) => e.type === 'ball' && e.seq === 9);
    // Allow any duplicate frame (if bug existed) to arrive
    await new Promise((r) => setTimeout(r, 150));

    const receivedSeqs = raceClient.events
      .filter((e): e is WsBallEvent => e.type === 'ball')
      .map((b) => b.seq);

    // Strictly ascending 4..9 with ZERO gaps and ZERO duplicates!
    expect(receivedSeqs).toEqual([4, 5, 6, 7, 8, 9]);
    await raceClient.closeAndWait();
  });

  it('enforces match isolation: Match A clients receive zero events from Match B', async () => {
    const clientA = connectWs(`${wsBaseUrl}?matchId=${matchASlug}&since=9`, {
      Authorization: `Bearer ${fanToken}`,
    });
    const clientB = connectWs(`${wsBaseUrl}?matchId=${matchBSlug}&since=0`, {
      Authorization: `Bearer ${fanToken}`,
    });

    await Promise.all([
      clientA.waitForEvent((e) => e.type === 'replay_complete'),
      clientB.waitForEvent((e) => e.type === 'replay_complete'),
    ]);

    await ballPersistence.simulateNextBall(matchBId, () => 0.3);
    await ballPersistence.simulateNextBall(matchBId, () => 0.3);
    await outboxPublisher.drainPendingBatch();

    await clientB.waitForEvent((e) => e.type === 'ball' && e.seq === 2);
    await new Promise((r) => setTimeout(r, 150));

    const aBalls = clientA.events.filter((e): e is WsBallEvent => e.type === 'ball');
    const bBalls = clientB.events.filter((e): e is WsBallEvent => e.type === 'ball');

    expect(aBalls).toHaveLength(0);
    expect(bBalls.map((b) => b.seq)).toEqual([1, 2]);

    await Promise.all([clientA.closeAndWait(), clientB.closeAndWait()]);
  });
});
