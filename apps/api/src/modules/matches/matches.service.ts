import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ExtraType, MatchFormat, MatchStatus, Prisma, WicketType } from '@prisma/client';
import {
  calculateRunRate,
  formatOvers,
  T20_CONSTANTS,
  type BatterScorecardRow,
  type BowlerScorecardRow,
} from '@krikbuzz/cricket-engine';
import type { CreateMatchInput, UpdateMatchInput } from '@krikbuzz/validation';
import { PrismaService } from '../../database/prisma.service';
import { serializeTeam, TEAM_SQUAD_INCLUDE } from '../teams/team-serialize';
import { MatchLookupService } from './match-lookup.service';

@Injectable()
export class MatchesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly matchLookup: MatchLookupService,
  ) {}

  async listMatches() {
    const matches = await this.prisma.match.findMany({
      orderBy: { createdAt: 'asc' },
      include: {
        homeTeam: { select: { id: true, code: true, name: true } },
        awayTeam: { select: { id: true, code: true, name: true } },
        innings: {
          orderBy: { inningsNumber: 'asc' },
          include: {
            battingTeam: { select: { code: true } },
            bowlingTeam: { select: { code: true } },
          },
        },
      },
    });

    return {
      matches: matches.map((m) => {
        const activeInnings =
          m.innings.find((inn) => inn.inningsNumber === m.currentInnings) ?? m.innings[0];

        return {
          id: m.id,
          slug: m.slug,
          title: m.title,
          venue: m.venue,
          format: m.format,
          status: m.status,
          currentInnings: m.currentInnings,
          lastSeq: m.lastSeq,
          simulationActive: m.simulationActive,
          simulationIntervalMs: m.simulationIntervalMs,
          homeTeam: m.homeTeam,
          awayTeam: m.awayTeam,
          scoreboard: activeInnings
            ? {
                battingTeamCode: activeInnings.battingTeam.code,
                bowlingTeamCode: activeInnings.bowlingTeam.code,
                runs: activeInnings.totalRuns,
                wickets: activeInnings.wickets,
                legalBalls: activeInnings.legalBalls,
                oversDisplay: formatOvers(activeInnings.legalBalls),
                crr: calculateRunRate(activeInnings.totalRuns, activeInnings.legalBalls),
                targetRuns: activeInnings.targetRuns,
              }
            : null,
          resultText: m.resultText,
        };
      }),
    };
  }

  async createMatch(input: CreateMatchInput) {
    const existing = await this.prisma.match.findUnique({
      where: { slug: input.slug },
      select: { id: true },
    });

    if (existing) {
      throw new ConflictException({
        code: 'MATCH_SLUG_EXISTS',
        message: `A match with slug "${input.slug}" already exists.`,
      });
    }

    const [homeTeam, awayTeam] = await Promise.all([
      this.prisma.team.findUnique({
        where: { id: input.homeTeamId },
        include: {
          players: {
            orderBy: { battingOrder: 'asc' },
            select: { id: true, isBowler: true, battingOrder: true },
          },
        },
      }),
      this.prisma.team.findUnique({
        where: { id: input.awayTeamId },
        include: {
          players: {
            orderBy: { battingOrder: 'asc' },
            select: { id: true, isBowler: true, battingOrder: true },
          },
        },
      }),
    ]);

    if (!homeTeam) {
      throw new NotFoundException({
        code: 'TEAM_NOT_FOUND',
        message: `Home team "${input.homeTeamId}" was not found.`,
      });
    }
    if (!awayTeam) {
      throw new NotFoundException({
        code: 'TEAM_NOT_FOUND',
        message: `Away team "${input.awayTeamId}" was not found.`,
      });
    }

    for (const team of [homeTeam, awayTeam]) {
      const bowlers = team.players.filter((p) => p.isBowler);
      if (team.players.length < 11) {
        throw new BadRequestException({
          code: 'INVALID_SQUAD',
          message: `Team "${team.code}" must have 11 players before scheduling a match (found ${team.players.length}).`,
        });
      }
      if (bowlers.length < 2) {
        throw new BadRequestException({
          code: 'INVALID_SQUAD',
          message: `Team "${team.code}" must have at least 2 bowlers before scheduling a match.`,
        });
      }
    }

    const battingTeam = input.battingFirst === 'away' ? awayTeam : homeTeam;
    const bowlingTeam = input.battingFirst === 'away' ? homeTeam : awayTeam;
    const openingBowler = bowlingTeam.players.find((p) => p.isBowler)!;

    try {
      const created = await this.prisma.$transaction(async (tx) => {
        const match = await tx.match.create({
          data: {
            slug: input.slug,
            title: input.title,
            venue: input.venue,
            format: input.format as MatchFormat,
            homeTeamId: homeTeam.id,
            awayTeamId: awayTeam.id,
            status: MatchStatus.SCHEDULED,
            currentInnings: 1,
            lastSeq: 0,
            simulationActive: false,
            simulationIntervalMs: input.simulationIntervalMs ?? 2500,
          },
        });

        await tx.matchInnings.create({
          data: {
            matchId: match.id,
            inningsNumber: 1,
            battingTeamId: battingTeam.id,
            bowlingTeamId: bowlingTeam.id,
            totalRuns: 0,
            wickets: 0,
            legalBalls: 0,
            targetRuns: null,
            strikerId: battingTeam.players[0]?.id ?? null,
            nonStrikerId: battingTeam.players[1]?.id ?? null,
            currentBowlerId: openingBowler.id,
            lastOverBowlerId: null,
            nextBatterIndex: 2,
            isCompleted: false,
          },
        });

        return match;
      });

      return this.getMatchDetail(created.id);
    } catch (err: unknown) {
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === 'P2002'
      ) {
        throw new ConflictException({
          code: 'MATCH_SLUG_EXISTS',
          message: `A match with slug "${input.slug}" already exists.`,
        });
      }
      throw err;
    }
  }

  async updateMatch(idOrSlug: string, input: UpdateMatchInput) {
    const match = await this.matchLookup.findByIdOrSlug(idOrSlug);

    if (match.status !== MatchStatus.SCHEDULED) {
      throw new ConflictException({
        code: 'MATCH_NOT_EDITABLE',
        message: `Match "${match.slug}" can only be edited while SCHEDULED (current status: ${match.status}).`,
      });
    }

    await this.prisma.match.update({
      where: { id: match.id },
      data: {
        ...(input.title !== undefined ? { title: input.title } : {}),
        ...(input.venue !== undefined ? { venue: input.venue } : {}),
        ...(input.simulationIntervalMs !== undefined
          ? { simulationIntervalMs: input.simulationIntervalMs }
          : {}),
      },
    });

    return this.getMatchDetail(match.id);
  }

  async deleteMatch(idOrSlug: string) {
    const match = await this.matchLookup.findByIdOrSlug(idOrSlug);

    if (
      match.simulationActive ||
      match.status === MatchStatus.LIVE ||
      match.status === MatchStatus.INNINGS_BREAK
    ) {
      throw new ConflictException({
        code: 'MATCH_ACTIVE',
        message: `Stop simulation or reset match "${match.slug}" before deleting it.`,
      });
    }

    await this.prisma.match.delete({ where: { id: match.id } });

    return {
      deleted: true,
      id: match.id,
      slug: match.slug,
    };
  }

  async getMatchDetail(idOrSlug: string) {
    const found = await this.matchLookup.findByIdOrSlug(idOrSlug);
    const match = await this.prisma.match.findUniqueOrThrow({
      where: { id: found.id },
      include: {
        homeTeam: { select: { id: true, code: true, name: true } },
        awayTeam: { select: { id: true, code: true, name: true } },
        innings: {
          orderBy: { inningsNumber: 'asc' },
          include: {
            battingTeam: { select: { id: true, code: true, name: true } },
            bowlingTeam: { select: { id: true, code: true, name: true } },
          },
        },
      },
    });

    const activeInnings =
      match.innings.find((inn) => inn.inningsNumber === match.currentInnings) ?? match.innings[0];

    const playerIds = [
      activeInnings?.strikerId,
      activeInnings?.nonStrikerId,
      activeInnings?.currentBowlerId,
    ].filter((id): id is string => Boolean(id));

    const [players, inningsBalls] = await Promise.all([
      playerIds.length > 0
        ? this.prisma.player.findMany({
            where: { id: { in: playerIds } },
            select: { id: true, name: true },
          })
        : Promise.resolve([]),
      activeInnings
        ? this.prisma.ball.findMany({
            where: { inningsId: activeInnings.id },
            orderBy: { seq: 'asc' },
            select: {
              strikerId: true,
              batterRuns: true,
              extraType: true,
              totalRuns: true,
              isWicket: true,
            },
          })
        : Promise.resolve([]),
    ]);
    const playerMap = new Map(players.map((p) => [p.id, p]));
    const batterFigures = computeBatterFigures(inningsBalls);
    const partnership = activeInnings ? computePartnership(inningsBalls) : null;

    const creasePlayer = (playerId: string | null) => {
      if (!playerId) return null;
      const player = playerMap.get(playerId);
      if (!player) return null;
      const figures = batterFigures.get(playerId) ?? { runs: 0, ballsFaced: 0 };
      return { id: player.id, name: player.name, runs: figures.runs, ballsFaced: figures.ballsFaced };
    };

    return {
      id: match.id,
      slug: match.slug,
      title: match.title,
      venue: match.venue,
      format: match.format,
      status: match.status,
      currentInnings: match.currentInnings,
      lastSeq: match.lastSeq,
      simulationActive: match.simulationActive,
      simulationIntervalMs: match.simulationIntervalMs,
      homeTeam: match.homeTeam,
      awayTeam: match.awayTeam,
      resultText: match.resultText,
      scoreboard: activeInnings
        ? {
            battingTeamCode: activeInnings.battingTeam.code,
            bowlingTeamCode: activeInnings.bowlingTeam.code,
            runs: activeInnings.totalRuns,
            wickets: activeInnings.wickets,
            legalBalls: activeInnings.legalBalls,
            oversDisplay: formatOvers(activeInnings.legalBalls),
            crr: calculateRunRate(activeInnings.totalRuns, activeInnings.legalBalls),
            targetRuns: activeInnings.targetRuns,
          }
        : null,
      activePlayers: activeInnings
        ? {
            striker: creasePlayer(activeInnings.strikerId),
            nonStriker: creasePlayer(activeInnings.nonStrikerId),
            bowler: activeInnings.currentBowlerId
              ? (playerMap.get(activeInnings.currentBowlerId) ?? null)
              : null,
          }
        : null,
      partnership,
    };
  }

  async getMatchSquad(idOrSlug: string) {
    const found = await this.matchLookup.findByIdOrSlug(idOrSlug);
    const match = await this.prisma.match.findUniqueOrThrow({
      where: { id: found.id },
      include: {
        homeTeam: { include: TEAM_SQUAD_INCLUDE },
        awayTeam: { include: TEAM_SQUAD_INCLUDE },
      },
    });

    return {
      matchId: match.slug,
      homeTeam: serializeTeam(match.homeTeam),
      awayTeam: serializeTeam(match.awayTeam),
    };
  }

  async getMatchState(idOrSlug: string) {
    const detail = await this.getMatchDetail(idOrSlug);
    const matchId = detail.id;

    const [recentBallsDesc, summaries] = await Promise.all([
      this.prisma.ball.findMany({
        where: { matchId },
        orderBy: { seq: 'desc' },
        take: 20,
        include: {
          striker: { select: { id: true, name: true } },
          bowler: { select: { id: true, name: true } },
          commentary: { select: { content: true, status: true, source: true } },
        },
      }),
      this.prisma.inningsSummary.findMany({
        where: { matchId },
        orderBy: { innings: 'asc' },
      }),
    ]);

    const recentBalls = recentBallsDesc.reverse().map((b) => ({
      id: b.id,
      seq: b.seq,
      matchId: detail.slug,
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
    }));

    const currentOverNumber = detail.scoreboard
      ? Math.min(
          T20_CONSTANTS.maxOversPerInnings,
          Math.floor(detail.scoreboard.legalBalls / 6) + 1,
        )
      : 1;

    const currentOverDeliveries = recentBalls.filter(
      (b) => b.innings === detail.currentInnings && b.over === currentOverNumber,
    );

    const nextOpenPredictionOver =
      detail.status === 'COMPLETED'
        ? null
        : currentOverDeliveries.length === 0
          ? currentOverNumber
          : currentOverNumber < T20_CONSTANTS.maxOversPerInnings
            ? currentOverNumber + 1
            : null;

    return {
      match: detail,
      lastSeq: detail.lastSeq,
      currentOverNumber,
      currentOverDeliveries,
      nextOpenPredictionOver,
      recentBalls,
      summaries: summaries.map((s) => ({
        innings: s.innings,
        highlights: s.highlights,
        battingSummary: s.battingSummary,
        bowlingSummary: s.bowlingSummary,
        createdAt: s.createdAt.toISOString(),
      })),
    };
  }

  async getMatchScorecard(idOrSlug: string) {
    const found = await this.matchLookup.findByIdOrSlug(idOrSlug);
    const inningsList = await this.prisma.matchInnings.findMany({
      where: { matchId: found.id },
      orderBy: { inningsNumber: 'asc' },
      include: {
        battingTeam: { select: { id: true, code: true, name: true } },
        bowlingTeam: { select: { id: true, code: true, name: true } },
        balls: {
          orderBy: { seq: 'asc' },
          include: {
            striker: { select: { id: true, name: true } },
            nonStriker: { select: { id: true, name: true } },
            bowler: { select: { id: true, name: true } },
            dismissedPlayer: { select: { id: true, name: true } },
          },
        },
      },
    });

    const battingTeamIds = [...new Set(inningsList.map((inn) => inn.battingTeam.id))];
    const battingSquads =
      battingTeamIds.length > 0
        ? await this.prisma.player.findMany({
            where: { teamId: { in: battingTeamIds } },
            orderBy: { battingOrder: 'asc' },
            select: { id: true, name: true, teamId: true, battingOrder: true },
          })
        : [];
    const squadByTeam = new Map<string, typeof battingSquads>();
    for (const player of battingSquads) {
      const squad = squadByTeam.get(player.teamId) ?? [];
      squad.push(player);
      squadByTeam.set(player.teamId, squad);
    }

    const innings = inningsList.map((inn) => {
      type BatterRow = BatterScorecardRow & { hasBatted: boolean };
      type BowlerRow = BowlerScorecardRow & { maidens: number; noBalls: number; wides: number };

      const batters = new Map<string, BatterRow>();
      const bowlers = new Map<string, BowlerRow>();
      const extras = { total: 0, wides: 0, noBalls: 0, byes: 0, legByes: 0 };
      const bowlerOvers = new Map<string, Map<number, { legalBalls: number; conceded: number }>>();

      const ensureBatter = (id: string, name: string, hasBatted: boolean): BatterRow => {
        let row = batters.get(id);
        if (!row) {
          row = {
            playerId: id,
            name,
            runs: 0,
            ballsFaced: 0,
            fours: 0,
            sixes: 0,
            strikeRate: 0,
            isOut: false,
            hasBatted,
            dismissalText: hasBatted ? null : 'yet to bat',
          };
          batters.set(id, row);
        } else if (hasBatted && !row.hasBatted) {
          row.hasBatted = true;
          row.dismissalText = null;
        }
        return row;
      };

      const ensureBowler = (id: string, name: string): BowlerRow => {
        let row = bowlers.get(id);
        if (!row) {
          row = {
            playerId: id,
            name,
            legalBalls: 0,
            oversDisplay: '0.0',
            maidens: 0,
            runsConceded: 0,
            wickets: 0,
            noBalls: 0,
            wides: 0,
            economy: 0,
          };
          bowlers.set(id, row);
        }
        return row;
      };

      for (const player of squadByTeam.get(inn.battingTeam.id) ?? []) {
        ensureBatter(player.id, player.name, false);
      }

      for (const ball of inn.balls) {
        extras.total += ball.extras;
        if (ball.extraType === ExtraType.WIDE) extras.wides += ball.extras;
        if (ball.extraType === ExtraType.NO_BALL) extras.noBalls += ball.extras;
        if (ball.extraType === ExtraType.BYE) extras.byes += ball.extras;
        if (ball.extraType === ExtraType.LEG_BYE) extras.legByes += ball.extras;

        const striker = ensureBatter(ball.striker.id, ball.striker.name, true);
        ensureBatter(ball.nonStriker.id, ball.nonStriker.name, true);
        const bowler = ensureBowler(ball.bowler.id, ball.bowler.name);

        striker.runs += ball.batterRuns;
        if (ball.extraType !== ExtraType.WIDE) {
          striker.ballsFaced += 1;
        }
        if (ball.batterRuns === 4) striker.fours += 1;
        if (ball.batterRuns === 6) striker.sixes += 1;

        if (ball.isLegal) {
          bowler.legalBalls += 1;
        }
        bowler.runsConceded += ball.bowlerConcededRuns;
        if (ball.extraType === ExtraType.NO_BALL) bowler.noBalls += 1;
        if (ball.extraType === ExtraType.WIDE) bowler.wides += 1;

        let overs = bowlerOvers.get(ball.bowler.id);
        if (!overs) {
          overs = new Map();
          bowlerOvers.set(ball.bowler.id, overs);
        }
        const overStats = overs.get(ball.overNumber) ?? { legalBalls: 0, conceded: 0 };
        if (ball.isLegal) overStats.legalBalls += 1;
        overStats.conceded += ball.bowlerConcededRuns;
        overs.set(ball.overNumber, overStats);

        if (ball.isWicket && ball.dismissedPlayer) {
          const outBatter = ensureBatter(ball.dismissedPlayer.id, ball.dismissedPlayer.name, true);
          outBatter.isOut = true;
          outBatter.dismissalText =
            ball.wicketType === WicketType.RUN_OUT
              ? 'run out'
              : `${ball.wicketType.toLowerCase()} b ${ball.bowler.name}`;

          if (ball.wicketType !== WicketType.RUN_OUT) {
            bowler.wickets += 1;
          }
        }
      }

      for (const [bowlerId, overs] of bowlerOvers) {
        const bowler = bowlers.get(bowlerId);
        if (!bowler) continue;
        bowler.maidens = Array.from(overs.values()).filter(
          (over) => over.legalBalls === 6 && over.conceded === 0,
        ).length;
      }

      const squadOrder = squadByTeam.get(inn.battingTeam.id) ?? [];
      const battingRows = (
        squadOrder.length > 0
          ? squadOrder.map((player) => batters.get(player.id)).filter((row): row is BatterRow => Boolean(row))
          : Array.from(batters.values())
      ).map((row) => ({
        ...row,
        strikeRate:
          row.ballsFaced > 0 ? Number(((row.runs * 100) / row.ballsFaced).toFixed(2)) : 0,
      }));

      const bowlingRows = Array.from(bowlers.values()).map((row) => ({
        ...row,
        oversDisplay: formatOvers(row.legalBalls),
        economy: calculateRunRate(row.runsConceded, row.legalBalls),
      }));

      return {
        inningsNumber: inn.inningsNumber,
        battingTeam: inn.battingTeam,
        bowlingTeam: inn.bowlingTeam,
        totalRuns: inn.totalRuns,
        wickets: inn.wickets,
        legalBalls: inn.legalBalls,
        oversDisplay: formatOvers(inn.legalBalls),
        crr: calculateRunRate(inn.totalRuns, inn.legalBalls),
        targetRuns: inn.targetRuns,
        isCompleted: inn.isCompleted,
        batting: battingRows,
        extras,
        bowling: bowlingRows,
      };
    });

    return {
      matchId: found.slug,
      innings,
    };
  }
}

function computeBatterFigures(
  balls: Array<{ strikerId: string; batterRuns: number; extraType: ExtraType }>,
): Map<string, { runs: number; ballsFaced: number }> {
  const figures = new Map<string, { runs: number; ballsFaced: number }>();
  for (const ball of balls) {
    const row = figures.get(ball.strikerId) ?? { runs: 0, ballsFaced: 0 };
    row.runs += ball.batterRuns;
    if (ball.extraType !== ExtraType.WIDE) {
      row.ballsFaced += 1;
    }
    figures.set(ball.strikerId, row);
  }
  return figures;
}

function computePartnership(
  balls: Array<{ totalRuns: number; isWicket: boolean }>,
): { runs: number; balls: number } {
  let start = 0;
  for (let i = 0; i < balls.length; i += 1) {
    if (balls[i]?.isWicket) {
      start = i + 1;
    }
  }
  const current = balls.slice(start);
  return {
    runs: current.reduce((sum, ball) => sum + ball.totalRuns, 0),
    balls: current.length,
  };
}
