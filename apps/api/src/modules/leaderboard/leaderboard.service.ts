import { Injectable } from '@nestjs/common';
import { REDIS_KEYS } from '@krikbuzz/api-contracts';
import type { LeaderboardEntryDto } from '@krikbuzz/shared-types';
import { PrismaService } from '../../database/prisma.service';
import { RedisService } from '../../database/redis.service';
import { MatchLookupService } from '../matches/match-lookup.service';
import { computeInitials } from '../predictions/prediction-bucket.util';

interface RawLeaderboardRow {
  user_id: string;
  name: string;
  total_points: number;
  exact_predictions: number;
  total_predictions: number;
  first_scored_at: Date;
}

export interface LeaderboardResponseDto {
  matchId: string;
  updatedAt: string;
  entries: LeaderboardEntryDto[];
}

const LEADERBOARD_CACHE_TTL_SECONDS = 15;

@Injectable()
export class LeaderboardService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly matchLookup: MatchLookupService,
  ) {}

  async getLeaderboard(idOrSlug: string): Promise<LeaderboardResponseDto> {
    const match = await this.matchLookup.findByIdOrSlug(idOrSlug);
    const cacheKey = REDIS_KEYS.LEADERBOARD_CACHE(match.id);

    try {
      const cached = await this.redis.getClient().get(cacheKey);
      if (cached) {
        return JSON.parse(cached) as LeaderboardResponseDto;
      }
    } catch {
      // Cache failure should never break leaderboard reads; fall through to PostgreSQL
    }

    const rows = await this.prisma.$queryRaw<RawLeaderboardRow[]>`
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
    `;

    const response: LeaderboardResponseDto = {
      matchId: match.slug,
      updatedAt: new Date().toISOString(),
      entries: rows.map((row, idx) => ({
        rank: idx + 1,
        userId: row.user_id,
        name: row.name,
        initials: computeInitials(row.name),
        totalPoints: Number(row.total_points),
        exactPredictions: Number(row.exact_predictions),
        totalPredictions: Number(row.total_predictions),
      })),
    };

    try {
      await this.redis
        .getClient()
        .set(cacheKey, JSON.stringify(response), 'EX', LEADERBOARD_CACHE_TTL_SECONDS);
    } catch {
      // Non-fatal cache write error
    }

    return response;
  }

  async invalidateCache(matchId: string): Promise<void> {
    await this.redis
      .getClient()
      .del(REDIS_KEYS.LEADERBOARD_CACHE(matchId))
      .catch(() => undefined);
  }
}
