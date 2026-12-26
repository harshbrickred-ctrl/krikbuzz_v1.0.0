import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { MatchStatus } from '@prisma/client';
import type Redis from 'ioredis';
import { Client as PgClient } from 'pg';
import pino from 'pino';
import { REDIS_CHANNELS, REDIS_KEYS } from '@krikbuzz/api-contracts';
import { PrismaService } from '../database/prisma.service';
import { RedisService } from '../database/redis.service';
import { PredictionScorerService } from '../prediction-scorer/prediction-scorer.service';
import { InningsSummaryWorkerService } from '../summary/innings-summary.worker';
import { BallPersistenceService } from './ball-persistence.service';

export interface SimulatorControlMessage {
  matchId: string;
  action: 'start' | 'stop' | 'reset';
  intervalMs?: number;
}

interface ActiveLoop {
  matchId: string;
  intervalMs: number;
  timer: NodeJS.Timeout | null;
  stopped: boolean;
}

@Injectable()
export class SimulatorCoordinatorService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = pino({ name: 'simulator-coordinator' });
  private readonly loops = new Map<string, ActiveLoop>();
  private lockClient: PgClient | null = null;
  private controlSub: Redis | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly ballPersistence: BallPersistenceService,
    private readonly predictionScorer: PredictionScorerService,
    private readonly inningsSummaryWorker: InningsSummaryWorkerService,
  ) {}

  async onModuleInit(): Promise<void> {
    this.lockClient = new PgClient({ connectionString: process.env.DATABASE_URL });
    await this.lockClient.connect();

    this.controlSub = await this.redis.createSubClient();
    await this.controlSub.subscribe(REDIS_CHANNELS.SIMULATOR_CONTROL);
    this.controlSub.on('message', (_channel, rawMessage) => {
      void this.handleControlMessage(rawMessage);
    });

    await this.resumeActiveMatches();
  }

  async onModuleDestroy(): Promise<void> {
    for (const matchId of Array.from(this.loops.keys())) {
      await this.stopMatch(matchId);
    }

    if (this.controlSub) {
      await this.controlSub.unsubscribe(REDIS_CHANNELS.SIMULATOR_CONTROL).catch(() => undefined);
    }

    if (this.lockClient) {
      await this.lockClient.end().catch(() => undefined);
      this.lockClient = null;
    }
  }

  private async resumeActiveMatches(): Promise<void> {
    if (process.env.AUTO_START_DEMO === 'true') {
      const demo = await this.prisma.match.findUnique({ where: { slug: 'demo' } });
      if (demo && demo.status !== MatchStatus.COMPLETED) {
        await this.prisma.match.update({
          where: { id: demo.id },
          data: {
            simulationActive: true,
            status: demo.status === MatchStatus.SCHEDULED ? MatchStatus.LIVE : demo.status,
          },
        });
      }
    }

    const activeMatches = await this.prisma.match.findMany({
      where: { simulationActive: true },
      select: { id: true, simulationIntervalMs: true },
    });

    for (const m of activeMatches) {
      await this.startMatch(m.id, m.simulationIntervalMs);
    }
  }

  private async handleControlMessage(raw: string): Promise<void> {
    try {
      const msg = JSON.parse(raw) as SimulatorControlMessage;
      if (!msg?.matchId) return;

      if (msg.action === 'stop') {
        await this.stopMatch(msg.matchId);
      } else if (msg.action === 'reset') {
        await this.stopMatch(msg.matchId);
        await this.ballPersistence.resetMatch(msg.matchId, false);
        await this.redis
          .getPubClient()
          .del(REDIS_KEYS.LEADERBOARD_CACHE(msg.matchId))
          .catch(() => undefined);
      } else if (msg.action === 'start') {
        const match = await this.prisma.match.findUnique({
          where: { id: msg.matchId },
          select: { id: true, status: true, simulationIntervalMs: true },
        });
        if (!match) return;

        if (match.status === MatchStatus.COMPLETED) {
          await this.ballPersistence.resetMatch(match.id, true);
        }
        await this.startMatch(match.id, msg.intervalMs ?? match.simulationIntervalMs);
      }
    } catch (err: unknown) {
      this.logger.error({ err, raw }, 'Failed to process simulator control message');
    }
  }

  async startMatch(matchId: string, intervalMs = 2500): Promise<boolean> {
    const safeInterval = Math.min(3000, Math.max(500, intervalMs));
    const existing = this.loops.get(matchId);
    if (existing && !existing.stopped) {
      existing.intervalMs = safeInterval;
      return true;
    }

    const acquired = await this.tryAcquireAdvisoryLock(matchId);
    if (!acquired) {
      this.logger.info({ matchId }, 'Simulator advisory lock held by another worker');
      return false;
    }

    const loop: ActiveLoop = {
      matchId,
      intervalMs: safeInterval,
      timer: null,
      stopped: false,
    };
    this.loops.set(matchId, loop);
    this.logger.info({ matchId, intervalMs: safeInterval }, 'Started ball simulator loop');

    this.scheduleNextTick(loop, 50);
    return true;
  }

  async stopMatch(matchId: string): Promise<void> {
    const loop = this.loops.get(matchId);
    if (loop) {
      loop.stopped = true;
      if (loop.timer) {
        clearTimeout(loop.timer);
        loop.timer = null;
      }
      this.loops.delete(matchId);
    }
    await this.releaseAdvisoryLock(matchId);
  }

  private scheduleNextTick(loop: ActiveLoop, delayMs: number): void {
    if (loop.stopped) return;
    loop.timer = setTimeout(() => {
      void this.runTick(loop);
    }, delayMs);
  }

  private async runTick(loop: ActiveLoop): Promise<void> {
    if (loop.stopped) return;

    try {
      const match = await this.prisma.match.findUnique({
        where: { id: loop.matchId },
        select: { status: true, simulationActive: true, simulationIntervalMs: true },
      });

      if (!match || !match.simulationActive) {
        await this.stopMatch(loop.matchId);
        return;
      }

      loop.intervalMs = Math.min(3000, Math.max(500, match.simulationIntervalMs));

      if (match.status === MatchStatus.INNINGS_BREAK) {
        await this.ballPersistence.startSecondInnings(loop.matchId);
        this.scheduleNextTick(loop, loop.intervalMs);
        return;
      }

      if (match.status === MatchStatus.COMPLETED) {
        await this.stopMatch(loop.matchId);
        return;
      }

      const outcome = await this.ballPersistence.simulateNextBall(loop.matchId);
      if (!outcome) {
        await this.stopMatch(loop.matchId);
        return;
      }

      if (outcome.overCompleted || outcome.inningsCompleted) {
        await this.predictionScorer
          .scoreOver(outcome.matchId, outcome.inningsNumber, outcome.overNumber)
          .catch((err: unknown) => {
            this.logger.error(
              { err, matchId: outcome.matchId, overNumber: outcome.overNumber },
              'Prediction scoring failed after over completion',
            );
          });
      }

      if (outcome.inningsCompleted) {
        // Non-blocking fire-and-forget G2 innings summary generation
        void this.inningsSummaryWorker
          .generateInningsSummary(outcome.matchId, outcome.inningsNumber)
          .catch((err: unknown) => {
            this.logger.error(
              { err, matchId: outcome.matchId, inningsNumber: outcome.inningsNumber },
              'Async innings summary generation failed',
            );
          });
      }

      if (outcome.matchStatus === MatchStatus.COMPLETED) {
        this.logger.info({ matchId: loop.matchId, seq: outcome.seq }, 'Match simulation completed');
        await this.stopMatch(loop.matchId);
        return;
      }

      if (outcome.matchStatus === MatchStatus.INNINGS_BREAK) {
        const breakMs = Number(process.env.INNINGS_BREAK_MS ?? 5000);
        this.logger.info(
          { matchId: loop.matchId, seq: outcome.seq, breakMs },
          'Innings 1 completed; pausing for innings break',
        );
        this.scheduleNextTick(loop, breakMs);
        return;
      }

      this.scheduleNextTick(loop, loop.intervalMs);
    } catch (err: unknown) {
      this.logger.error({ err, matchId: loop.matchId }, 'Error during simulator tick');
      this.scheduleNextTick(loop, loop.intervalMs);
    }
  }

  private async tryAcquireAdvisoryLock(matchId: string): Promise<boolean> {
    if (!this.lockClient) return false;
    const res = await this.lockClient.query<{ locked: boolean }>(
      "SELECT pg_try_advisory_lock(hashtext('sim:' || $1)) AS locked",
      [matchId],
    );
    return res.rows[0]?.locked === true;
  }

  private async releaseAdvisoryLock(matchId: string): Promise<void> {
    if (!this.lockClient) return;
    await this.lockClient
      .query("SELECT pg_advisory_unlock(hashtext('sim:' || $1))", [matchId])
      .catch(() => undefined);
  }
}
