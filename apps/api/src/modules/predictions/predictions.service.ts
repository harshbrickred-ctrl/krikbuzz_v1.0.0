import { ConflictException, Injectable } from '@nestjs/common';
import { MatchStatus, Prisma } from '@prisma/client';
import { ERROR_CODES } from '@krikbuzz/api-contracts';
import { isPredictionOpenForOver } from '@krikbuzz/cricket-engine';
import type { PredictionBucketValue } from '@krikbuzz/shared-types';
import { PrismaService } from '../../database/prisma.service';
import { MatchLookupService } from '../matches/match-lookup.service';
import { fromPrismaBucket, toPrismaBucket } from './prediction-bucket.util';

interface LockedMatchShareRow {
  id: string;
  slug: string;
  current_innings: number;
  status: MatchStatus;
}

export interface CreatePredictionInput {
  overNumber: number;
  innings?: number;
  bucket: PredictionBucketValue;
}

@Injectable()
export class PredictionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly matchLookup: MatchLookupService,
  ) {}

  async createPrediction(
    idOrSlug: string,
    userId: string,
    input: CreatePredictionInput,
  ) {
    const resolved = await this.matchLookup.findByIdOrSlug(idOrSlug);

    try {
      return await this.prisma.$transaction(async (tx) => {
        // Acquire FOR SHARE on matches row to serialize against BallPersistenceService FOR UPDATE
        const rows = await tx.$queryRaw<LockedMatchShareRow[]>`
          SELECT id, slug, current_innings, status
          FROM matches
          WHERE id = ${resolved.id}::uuid
          FOR SHARE
        `;

        const match = rows[0];
        if (!match || match.status === MatchStatus.COMPLETED) {
          throw new ConflictException({
            code: ERROR_CODES.PREDICTION_OVER_LOCKED,
            message: 'Predictions are locked because this match has completed',
          });
        }

        const targetInnings = input.innings ?? match.current_innings;

        const [inningsRow, recordedDeliveriesInTargetOver] = await Promise.all([
          tx.matchInnings.findUnique({
            where: {
              matchId_inningsNumber: {
                matchId: match.id,
                inningsNumber: targetInnings,
              },
            },
            select: { isCompleted: true },
          }),
          // Count ALL recorded deliveries (including WIDE and NO_BALL)
          tx.ball.count({
            where: {
              matchId: match.id,
              inningsNumber: targetInnings,
              overNumber: input.overNumber,
            },
          }),
        ]);

        const isOpen = isPredictionOpenForOver({
          targetInnings,
          targetOver: input.overNumber,
          currentInnings: match.current_innings,
          recordedDeliveriesInTargetOver,
          inningsCompleted: inningsRow ? inningsRow.isCompleted : true,
        });

        if (!isOpen) {
          throw new ConflictException({
            code: ERROR_CODES.PREDICTION_OVER_LOCKED,
            message: `Predictions are locked for innings ${targetInnings}, over ${input.overNumber}`,
          });
        }

        const created = await tx.prediction.create({
          data: {
            userId,
            matchId: match.id,
            innings: targetInnings,
            overNumber: input.overNumber,
            bucket: toPrismaBucket(input.bucket),
          },
        });

        return {
          id: created.id,
          matchId: match.slug,
          innings: created.innings,
          overNumber: created.overNumber,
          bucket: fromPrismaBucket(created.bucket),
          status: 'LOCKED_PENDING_OVER' as const,
          createdAt: created.createdAt.toISOString(),
        };
      });
    } catch (err: unknown) {
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === 'P2002'
      ) {
        throw new ConflictException({
          code: ERROR_CODES.PREDICTION_ALREADY_EXISTS,
          message: 'You have already submitted a prediction for this over',
        });
      }
      throw err;
    }
  }

  async getMyPredictions(idOrSlug: string, userId: string) {
    const match = await this.matchLookup.findByIdOrSlug(idOrSlug);

    const rows = await this.prisma.prediction.findMany({
      where: {
        matchId: match.id,
        userId,
      },
      include: {
        result: true,
      },
      orderBy: [{ innings: 'asc' }, { overNumber: 'asc' }],
    });

    return {
      matchId: match.slug,
      predictions: rows.map((p) => ({
        id: p.id,
        matchId: match.slug,
        innings: p.innings,
        overNumber: p.overNumber,
        bucket: fromPrismaBucket(p.bucket),
        status: p.result ? ('SCORED' as const) : ('LOCKED_PENDING_OVER' as const),
        createdAt: p.createdAt.toISOString(),
        result: p.result
          ? {
              actualRuns: p.result.actualRuns,
              actualBucket: fromPrismaBucket(p.result.actualBucket),
              points: p.result.points,
              scoredAt: p.result.scoredAt.toISOString(),
            }
          : null,
      })),
    };
  }
}
