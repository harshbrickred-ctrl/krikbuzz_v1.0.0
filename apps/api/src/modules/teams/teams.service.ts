import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { MatchStatus, PlayerRole, Prisma } from '@prisma/client';
import type { CreateTeamInput, UpdateTeamSquadInput } from '@krikbuzz/validation';
import { PrismaService } from '../../database/prisma.service';
import { serializeTeam, TEAM_SQUAD_INCLUDE } from './team-serialize';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function resolveLeaders(
  players: Array<{ id: string; battingOrder: number }>,
  captainBattingOrder: number,
  viceCaptainBattingOrder: number,
) {
  const captain = players.find((p) => p.battingOrder === captainBattingOrder);
  const viceCaptain = players.find((p) => p.battingOrder === viceCaptainBattingOrder);

  if (!captain || !viceCaptain) {
    throw new BadRequestException({
      code: 'VALIDATION_ERROR',
      message: 'Captain and vice-captain must be players in the squad.',
    });
  }

  if (captain.id === viceCaptain.id) {
    throw new BadRequestException({
      code: 'VALIDATION_ERROR',
      message: 'Captain and vice-captain must be different players.',
    });
  }

  return { captainId: captain.id, viceCaptainId: viceCaptain.id };
}

@Injectable()
export class TeamsService {
  constructor(private readonly prisma: PrismaService) {}

  async listTeams() {
    const teams = await this.prisma.team.findMany({
      orderBy: { createdAt: 'asc' },
      include: TEAM_SQUAD_INCLUDE,
    });

    return {
      teams: teams.map((team) => serializeTeam(team)),
    };
  }

  async createTeam(input: CreateTeamInput) {
    const existing = await this.prisma.team.findUnique({
      where: { code: input.code },
      select: { id: true },
    });

    if (existing) {
      throw new ConflictException({
        code: 'TEAM_CODE_EXISTS',
        message: `A team with code "${input.code}" already exists.`,
      });
    }

    try {
      const created = await this.prisma.$transaction(async (tx) => {
        const team = await tx.team.create({
          data: {
            code: input.code,
            name: input.name,
            players: {
              create: input.players.map((p) => ({
                name: p.name,
                playerRole: p.playerRole as PlayerRole,
                battingOrder: p.battingOrder,
                isBowler: p.isBowler,
              })),
            },
          },
          include: {
            players: {
              select: { id: true, battingOrder: true },
            },
          },
        });

        const leaders = resolveLeaders(
          team.players,
          input.captainBattingOrder,
          input.viceCaptainBattingOrder,
        );

        return tx.team.update({
          where: { id: team.id },
          data: leaders,
          include: TEAM_SQUAD_INCLUDE,
        });
      });

      return serializeTeam(created);
    } catch (err: unknown) {
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === 'P2002'
      ) {
        throw new ConflictException({
          code: 'TEAM_CODE_EXISTS',
          message: `A team with code "${input.code}" already exists.`,
        });
      }
      throw err;
    }
  }

  async updateTeamSquad(teamId: string, input: UpdateTeamSquadInput) {
    if (!UUID_REGEX.test(teamId)) {
      throw new NotFoundException({
        code: 'TEAM_NOT_FOUND',
        message: `Team "${teamId}" was not found.`,
      });
    }

    const team = await this.prisma.team.findUnique({
      where: { id: teamId },
      select: { id: true, code: true },
    });

    if (!team) {
      throw new NotFoundException({
        code: 'TEAM_NOT_FOUND',
        message: `Team "${teamId}" was not found.`,
      });
    }

    const activeMatch = await this.prisma.match.findFirst({
      where: {
        OR: [{ homeTeamId: team.id }, { awayTeamId: team.id }],
        AND: [
          {
            OR: [
              { simulationActive: true },
              { status: { in: [MatchStatus.LIVE, MatchStatus.INNINGS_BREAK] } },
            ],
          },
        ],
      },
      select: { slug: true },
    });

    if (activeMatch) {
      throw new ConflictException({
        code: 'TEAM_IN_LIVE_MATCH',
        message: `Cannot update squad while team "${team.code}" is participating in live match "${activeMatch.slug}".`,
      });
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      for (const p of input.players) {
        await tx.player.upsert({
          where: {
            teamId_battingOrder: {
              teamId: team.id,
              battingOrder: p.battingOrder,
            },
          },
          update: {
            name: p.name,
            playerRole: p.playerRole as PlayerRole,
            isBowler: p.isBowler,
          },
          create: {
            teamId: team.id,
            name: p.name,
            playerRole: p.playerRole as PlayerRole,
            battingOrder: p.battingOrder,
            isBowler: p.isBowler,
          },
        });
      }

      const players = await tx.player.findMany({
        where: { teamId: team.id },
        select: { id: true, battingOrder: true },
      });
      const leaders = resolveLeaders(
        players,
        input.captainBattingOrder,
        input.viceCaptainBattingOrder,
      );

      return tx.team.update({
        where: { id: team.id },
        data: leaders,
        include: TEAM_SQUAD_INCLUDE,
      });
    });

    return serializeTeam(updated);
  }
}
