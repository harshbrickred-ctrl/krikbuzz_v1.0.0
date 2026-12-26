import type { Player, Team } from '@prisma/client';

type LeaderSummary = Pick<Player, 'id' | 'name' | 'battingOrder'> | null;

type TeamWithSquad = Team & {
  players: Array<Pick<Player, 'id' | 'name' | 'playerRole' | 'battingOrder' | 'isBowler'>>;
  captain?: LeaderSummary;
  viceCaptain?: LeaderSummary;
};

function serializeLeader(player: LeaderSummary) {
  if (!player) return null;
  return {
    id: player.id,
    name: player.name,
    battingOrder: player.battingOrder,
  };
}

export function serializeTeam(team: TeamWithSquad) {
  return {
    id: team.id,
    code: team.code,
    name: team.name,
    createdAt: team.createdAt.toISOString(),
    playerCount: team.players.length,
    bowlerCount: team.players.filter((p) => p.isBowler).length,
    captain: serializeLeader(team.captain ?? null),
    viceCaptain: serializeLeader(team.viceCaptain ?? null),
    players: team.players.map((player) => ({
      id: player.id,
      name: player.name,
      playerRole: player.playerRole,
      battingOrder: player.battingOrder,
      isBowler: player.isBowler,
      isCaptain: player.id === team.captainId,
      isViceCaptain: player.id === team.viceCaptainId,
    })),
  };
}

export const TEAM_SQUAD_INCLUDE = {
  players: {
    orderBy: { battingOrder: 'asc' as const },
    select: {
      id: true,
      name: true,
      playerRole: true,
      battingOrder: true,
      isBowler: true,
    },
  },
  captain: { select: { id: true, name: true, battingOrder: true } },
  viceCaptain: { select: { id: true, name: true, battingOrder: true } },
};
