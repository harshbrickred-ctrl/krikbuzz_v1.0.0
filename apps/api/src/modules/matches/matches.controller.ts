import {
  Body,
  ConflictException,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { Match, MatchStatus, Role } from '@prisma/client';
import { REDIS_CHANNELS, REDIS_KEYS } from '@krikbuzz/api-contracts';
import {
  CreateMatchSchema,
  SimulateControlSchema,
  UpdateMatchSchema,
  type CreateMatchInput,
  type UpdateMatchInput,
} from '@krikbuzz/validation';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { PrismaService } from '../../database/prisma.service';
import { RedisService } from '../../database/redis.service';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { MatchLookupService } from './match-lookup.service';
import { MatchesService } from './matches.service';

interface SimulateControlInput {
  action: 'start' | 'stop' | 'status' | 'reset';
  intervalMs?: number;
}

@Controller('api/matches')
export class MatchesController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly matchLookup: MatchLookupService,
    private readonly matchesService: MatchesService,
  ) {}

  @Get()
  listMatches() {
    return this.matchesService.listMatches();
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN)
  createMatch(
    @Body(new ZodValidationPipe(CreateMatchSchema)) body: CreateMatchInput,
  ) {
    return this.matchesService.createMatch(body);
  }

  @Get(':id')
  getMatchDetail(@Param('id') idOrSlug: string) {
    return this.matchesService.getMatchDetail(idOrSlug);
  }

  @Patch(':id')
  @HttpCode(HttpStatus.OK)
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN)
  updateMatch(
    @Param('id') idOrSlug: string,
    @Body(new ZodValidationPipe(UpdateMatchSchema)) body: UpdateMatchInput,
  ) {
    return this.matchesService.updateMatch(idOrSlug, body);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.OK)
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN)
  async deleteMatch(@Param('id') idOrSlug: string) {
    const result = await this.matchesService.deleteMatch(idOrSlug);
    await this.redis
      .getClient()
      .del(REDIS_KEYS.LEADERBOARD_CACHE(result.id))
      .catch(() => undefined);
    return result;
  }

  @Get(':id/state')
  getMatchState(@Param('id') idOrSlug: string) {
    return this.matchesService.getMatchState(idOrSlug);
  }

  @Get(':id/scorecard')
  getMatchScorecard(@Param('id') idOrSlug: string) {
    return this.matchesService.getMatchScorecard(idOrSlug);
  }

  @Get(':id/squad')
  getMatchSquad(@Param('id') idOrSlug: string) {
    return this.matchesService.getMatchSquad(idOrSlug);
  }

  @Post(':id/simulate')
  @HttpCode(HttpStatus.OK)
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN)
  async simulate(
    @Param('id') idOrSlug: string,
    @Body(new ZodValidationPipe(SimulateControlSchema)) body: SimulateControlInput,
  ) {
    const match = await this.matchLookup.findByIdOrSlug(idOrSlug);

    if (body.action === 'status') {
      return {
        matchId: match.slug,
        status: match.status,
        simulationActive: match.simulationActive,
        intervalMs: match.simulationIntervalMs,
        lastSeq: match.lastSeq,
      };
    }

    if (body.action === 'reset') {
      const updated = await this.resetMatchState(
        match,
        false,
        body.intervalMs ?? match.simulationIntervalMs,
      );

      await this.redis.publish(REDIS_CHANNELS.SIMULATOR_CONTROL, {
        matchId: updated.id,
        action: 'stop',
      });

      return {
        matchId: updated.slug,
        status: updated.status,
        simulationActive: updated.simulationActive,
        intervalMs: updated.simulationIntervalMs,
        lastSeq: updated.lastSeq,
      };
    }

    const nextInterval = body.intervalMs ?? match.simulationIntervalMs;

    if (body.action === 'start' && !match.simulationActive) {
      const parsedMax = Number(process.env.MAX_ACTIVE_SIMULATIONS ?? 5);
      const maxActive = Number.isFinite(parsedMax) && parsedMax >= 1 ? Math.floor(parsedMax) : 5;
      const activeCount = await this.prisma.match.count({
        where: { simulationActive: true },
      });

      if (activeCount >= maxActive) {
        throw new ConflictException({
          code: 'SIMULATION_LIMIT_REACHED',
          message: `Maximum concurrent simulations (${maxActive}) reached. Stop another match before starting "${match.slug}".`,
        });
      }
    }

    if (body.action === 'start' && match.status === MatchStatus.COMPLETED) {
      const updated = await this.resetMatchState(match, true, nextInterval);

      await this.redis.publish(REDIS_CHANNELS.SIMULATOR_CONTROL, {
        matchId: updated.id,
        action: 'start',
        intervalMs: updated.simulationIntervalMs,
      });

      return {
        matchId: updated.slug,
        status: updated.status,
        simulationActive: updated.simulationActive,
        intervalMs: updated.simulationIntervalMs,
        lastSeq: updated.lastSeq,
      };
    }

    const nextActive = body.action === 'start';
    const nextStatus =
      body.action === 'start' && match.status === MatchStatus.SCHEDULED
        ? MatchStatus.LIVE
        : match.status;

    const updated = await this.prisma.match.update({
      where: { id: match.id },
      data: {
        simulationActive: nextActive,
        simulationIntervalMs: nextInterval,
        status: nextStatus,
      },
    });

    await this.redis.publish(REDIS_CHANNELS.SIMULATOR_CONTROL, {
      matchId: updated.id,
      action: body.action,
      intervalMs: updated.simulationIntervalMs,
    });

    return {
      matchId: updated.slug,
      status: updated.status,
      simulationActive: updated.simulationActive,
      intervalMs: updated.simulationIntervalMs,
      lastSeq: updated.lastSeq,
    };
  }

  private async resetMatchState(
    match: Match,
    autoStart: boolean,
    intervalMs: number,
  ): Promise<Match> {
    const updated = await this.prisma.$transaction(async (tx) => {
      await tx.outboxEvent.deleteMany({ where: { matchId: match.id } });
      await tx.ball.deleteMany({ where: { matchId: match.id } });
      await tx.prediction.deleteMany({ where: { matchId: match.id } });
      await tx.inningsSummary.deleteMany({ where: { matchId: match.id } });
      await tx.matchInnings.deleteMany({ where: { matchId: match.id } });

      const [homePlayers, awayBowlers] = await Promise.all([
        tx.player.findMany({
          where: { teamId: match.homeTeamId },
          orderBy: { battingOrder: 'asc' },
          select: { id: true },
        }),
        tx.player.findMany({
          where: { teamId: match.awayTeamId, isBowler: true },
          orderBy: { battingOrder: 'asc' },
          select: { id: true, name: true },
        }),
      ]);

      const openingBowler =
        awayBowlers.find((b) => b.name === 'Mitchell Starc') ?? awayBowlers[0];

      await tx.matchInnings.create({
        data: {
          matchId: match.id,
          inningsNumber: 1,
          battingTeamId: match.homeTeamId,
          bowlingTeamId: match.awayTeamId,
          totalRuns: 0,
          wickets: 0,
          legalBalls: 0,
          targetRuns: null,
          strikerId: homePlayers[0]?.id ?? null,
          nonStrikerId: homePlayers[1]?.id ?? null,
          currentBowlerId: openingBowler?.id ?? null,
          lastOverBowlerId: null,
          nextBatterIndex: 2,
          isCompleted: false,
        },
      });

      return tx.match.update({
        where: { id: match.id },
        data: {
          status: autoStart ? MatchStatus.LIVE : MatchStatus.SCHEDULED,
          currentInnings: 1,
          lastSeq: 0,
          simulationActive: autoStart,
          simulationIntervalMs: intervalMs,
          resultText: null,
        },
      });
    });

    await this.redis
      .getClient()
      .del(REDIS_KEYS.LEADERBOARD_CACHE(updated.id))
      .catch(() => undefined);

    return updated;
  }
}
