import { BadRequestException, Injectable } from '@nestjs/common';
import { ERROR_CODES } from '@krikbuzz/api-contracts';
import { PrismaService } from '../../database/prisma.service';
import { MatchLookupService } from '../matches/match-lookup.service';

@Injectable()
export class BallsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly matchLookup: MatchLookupService,
  ) {}

  parseSince(rawSince?: string): number {
    if (rawSince === undefined || rawSince === '') {
      return 0;
    }
    if (!/^\d+$/.test(rawSince)) {
      throw new BadRequestException({
        code: ERROR_CODES.VALIDATION_ERROR,
        message: 'Query parameter "since" must be a non-negative integer',
      });
    }
    const parsed = Number.parseInt(rawSince, 10);
    if (!Number.isSafeInteger(parsed) || parsed < 0) {
      throw new BadRequestException({
        code: ERROR_CODES.VALIDATION_ERROR,
        message: 'Query parameter "since" must be a non-negative integer',
      });
    }
    return parsed;
  }

  async getBallsSince(idOrSlug: string, rawSince?: string) {
    const since = this.parseSince(rawSince);
    const match = await this.matchLookup.findByIdOrSlug(idOrSlug);

    // Contract guarantee (docs/05-api-and-ws-contract.md 2.5):
    // Return EVERY ball with seq > since ordered ascending without silent truncation.
    const balls = await this.prisma.ball.findMany({
      where: {
        matchId: match.id,
        seq: { gt: since },
      },
      orderBy: { seq: 'asc' },
      include: {
        striker: { select: { id: true, name: true } },
        bowler: { select: { id: true, name: true } },
        commentary: { select: { content: true, status: true, source: true } },
      },
    });

    return {
      matchId: match.slug,
      since,
      lastSeq: match.lastSeq,
      balls: balls.map((b) => ({
        id: b.id,
        seq: b.seq,
        matchId: match.slug,
        innings: b.inningsNumber,
        over: b.overNumber,
        ball: b.ballNumber,
        batterRuns: b.batterRuns,
        extras: b.extras,
        extraType: b.extraType,
        runs: b.totalRuns,
        isLegal: b.isLegal,
        wicket: b.isWicket,
        wicketType: b.wicketType,
        striker: b.striker,
        bowler: b.bowler,
        commentary: b.commentary
          ? {
              text: b.commentary.content,
              status: b.commentary.status,
              source: b.commentary.source,
            }
          : null,
        timestamp: b.createdAt.toISOString(),
      })),
    };
  }
}
