import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { MatchStatus, PlayerRole, Prisma } from '@prisma/client';
import type { CreateTeamInput, UpdateTeamSquadInput } from '@krikbuzz/validation';
import { PrismaService } from '../../database/prisma.service';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@Injectable()
export class TeamsService {
  constructor(private readonly prisma: PrismaService) {}

  async listTeams() {
    const teams = await this.prisma.team.findMany({
      orderBy: { createdAt: 'asc' },
      include: {
        players: {
          orderBy: { battingOrder: 'asc' },
          select: {
            id: true,
            name: true,
            playerRole: true,
            battingOrder: true,
            isBowler: true,
          },
        },
      },
    });

    return {
      teams: teams.map((team) => ({
        id: team.id,
        code: team.code,
        name: team.name,
        createdAt: team.createdAt.toISOString(),
        playerCount: team.players.length,
        bowlerCount: team.players.filter((p) => p.isBowler).length,
        players: team.players,
      })),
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
              orderBy: { battingOrder: 'asc' },
              select: {
                id: true,
                name: true,
                playerRole: true,
                battingOrder: true,
                isBowler: true,
              },
            },
          },
        });
        return team;
      });

      return {
        id: created.id,
        code: created.code,
        name: created.name,
        createdAt: created.createdAt.toISOString(),
        playerCount: created.players.length,
        bowlerCount: created.players.filter((p) => p.isBowler).length,
        players: created.players,
      };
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
      select: { id: true, code: true, name: true, createdAt: true },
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

    const players = await this.prisma.$transaction(async (tx) => {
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

      return tx.player.findMany({
        where: { teamId: team.id },
        orderBy: { battingOrder: 'asc' },
        select: {
          id: true,
          name: true,
          playerRole: true,
          battingOrder: true,
          isBowler: true,
        },
      });
    });

    return {
      id: team.id,
      code: team.code,
      name: team.name,
      createdAt: team.createdAt.toISOString(),
      playerCount: players.length,
      bowlerCount: players.filter((p) => p.isBowler).length,
      players,
    };
  }
}
