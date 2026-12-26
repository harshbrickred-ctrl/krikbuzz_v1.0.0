import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { OutboxEventType, OutboxStatus, PredictionBucket, Prisma } from '@prisma/client';
import pino from 'pino';
import { REDIS_KEYS } from '@krikbuzz/api-contracts';
import { calculatePredictionPoints, getRunsBucket } from '@krikbuzz/cricket-engine';
import type {
  LeaderboardEntryDto,
  PredictionBucketValue,
  WsLeaderboardUpdateEvent,
} from '@krikbuzz/shared-types';
import { PrismaService } from '../database/prisma.service';
import { RedisService } from '../database/redis.service';

interface OverRunsRow {
  actual_runs: number;
}

interface InsertedResultRow {
  prediction_id: string;
}

interface RawLeaderboardRow {
  user_id: string;
  name: string;
  total_points: number;
  exact_predictions: number;
  total_predictions: number;
  first_scored_at: Date;
}

export interface ScoreOverOutcome {
  scoredCount: number;
  actualRuns: number;
  actualBucket: PredictionBucketValue;
}

function toPrismaBucket(bucket: PredictionBucketValue): PredictionBucket {
  switch (bucket) {
    case '0-5':
      return PredictionBucket.LOW_0_5;
    case '6-10':
      return PredictionBucket.MID_6_10;
    case '11+':
      return PredictionBucket.HIGH_11_PLUS;
  }
}

function fromPrismaBucket(bucket: PredictionBucket): PredictionBucketValue {
  switch (bucket) {
    case PredictionBucket.LOW_0_5:
      return '0-5';
    case PredictionBucket.MID_6_10:
      return '6-10';
    case PredictionBucket.HIGH_11_PLUS:
      return '11+';
  }
}

function computeInitials(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return '??';
  if (parts.length === 1) {
    return parts[0]!.slice(0, 2).toUpperCase();
  }
  return `${parts[0]![0] ?? ''}${parts[parts.length - 1]![0] ?? ''}`.toUpperCase();
}

@Injectable()
export class PredictionScorerService {
  private readonly logger = pino({ name: 'prediction-scorer' });

  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
  ) {}

  async scoreOver(
    matchId: string,
    innings: number,
    overNumber: number,
  ): Promise<ScoreOverOutcome> {
    const outcome = await this.prisma.$transaction(async (tx) => {
      const match = await tx.match.findUnique({
        where: { id: matchId },
        select: { id: true, slug: true },
      });
      if (!match) {
        return {
          scoredCount: 0,
          actualRuns: 0,
          actualBucket: '0-5' as PredictionBucketValue,
        };
      }

      const sumRows = await tx.$queryRaw<OverRunsRow[]>`
        SELECT COALESCE(SUM(total_runs), 0)::int AS actual_runs
        FROM balls
        WHERE match_id = ${match.id}::uuid
          AND innings_number = ${innings}
          AND over_number = ${overNumber}
      `;
      const actualRuns = Number(sumRows[0]?.actual_runs ?? 0);
      const actualBucket = getRunsBucket(actualRuns);
      const prismaActualBucket = toPrismaBucket(actualBucket);

      const predictions = await tx.prediction.findMany({
        where: {
          matchId: match.id,
          innings,
          overNumber,
        },
        select: {
          id: true,
          bucket: true,
        },
      });

      if (predictions.length === 0) {
        return { scoredCount: 0, actualRuns, actualBucket };
      }

      let newlyScoredCount = 0;

      for (const pred of predictions) {
        const predictedBucket = fromPrismaBucket(pred.bucket);
        const { points } = calculatePredictionPoints(predictedBucket, actualRuns);
        const resultId = randomUUID();

        // Idempotent insert guaranteed by UNIQUE (prediction_id) + ON CONFLICT DO NOTHING
        const inserted = await tx.$queryRaw<InsertedResultRow[]>`
          INSERT INTO prediction_results (
            id,
            prediction_id,
            actual_runs,
            actual_bucket,
            points,
            scored_at
          )
          VALUES (
            ${resultId}::uuid,
            ${pred.id}::uuid,
            ${actualRuns},
            ${prismaActualBucket}::"PredictionBucket",
            ${points},
            NOW()
          )
          ON CONFLICT (prediction_id) DO NOTHING
          RETURNING prediction_id
        `;

        if (inserted.length > 0) {
          newlyScoredCount += 1;
        }
      }

      if (newlyScoredCount === 0) {
        return { scoredCount: 0, actualRuns, actualBucket };
      }

      const leaderboardRows = await tx.$queryRaw<RawLeaderboardRow[]>`
        SELECT
          u.id AS user_id,
          u.name AS name,
          COALESCE(SUM(pr.points), 0)::int AS total_points,
          COUNT(*) FILTER (WHERE pr.points = 10)::int AS exact_predictions,
          COUNT(pr.id)::int AS total_predictions,
          MIN(pr.scored_at) AS first_scored_at
        FROM prediction_results pr
        JOIN predictions p ON p.id = pr.prediction_id
        JOIN users u ON u.id = p.user_id
        WHERE p.match_id = ${match.id}::uuid
        GROUP BY u.id, u.name
        ORDER BY total_points DESC, exact_predictions DESC, first_scored_at ASC
        LIMIT 20
      `;

      const topEntries: LeaderboardEntryDto[] = leaderboardRows.map((row, idx) => ({
        rank: idx + 1,
        userId: row.user_id,
        name: row.name,
        initials: computeInitials(row.name),
        totalPoints: Number(row.total_points),
        exactPredictions: Number(row.exact_predictions),
        totalPredictions: Number(row.total_predictions),
      }));

      const wsEvent: WsLeaderboardUpdateEvent = {
        type: 'leaderboard_update',
        matchId: match.slug,
        innings,
        scoredOver: overNumber,
        actualRuns,
        actualBucket,
        topEntries,
        timestamp: new Date().toISOString(),
      };

      await tx.outboxEvent.create({
        data: {
          matchId: match.id,
          eventType: OutboxEventType.LEADERBOARD_UPDATED,
          seq: null,
          payload: wsEvent as unknown as Prisma.InputJsonValue,
          status: OutboxStatus.PENDING,
        },
      });

      await tx.$executeRaw`SELECT pg_notify('krikbuzz_outbox', ${match.id})`;

      return { scoredCount: newlyScoredCount, actualRuns, actualBucket };
    });

    if (outcome.scoredCount > 0) {
      await this.redis
        .getPubClient()
        .del(REDIS_KEYS.LEADERBOARD_CACHE(matchId))
        .catch(() => undefined);

      this.logger.info(
        {
          matchId,
          innings,
          overNumber,
          actualRuns: outcome.actualRuns,
          actualBucket: outcome.actualBucket,
          scoredCount: outcome.scoredCount,
        },
        'Scored over predictions and queued LEADERBOARD_UPDATED outbox event',
      );
    }

    return outcome;
  }
}
