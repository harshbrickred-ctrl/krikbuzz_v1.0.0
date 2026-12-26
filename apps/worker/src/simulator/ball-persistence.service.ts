import { Injectable } from '@nestjs/common';
import {
  CommentaryStatus,
  ExtraType,
  MatchStatus,
  OutboxEventType,
  OutboxStatus,
  Prisma,
  WicketType,
} from '@prisma/client';
import {
  applyDelivery,
  formatMatchResult,
  generateSimulatedDelivery,
  type BowlingCandidate,
  type InningsState,
  type RandomGenerator,
} from '@krikbuzz/cricket-engine';
import type { WsBallEvent } from '@krikbuzz/shared-types';
import { PrismaService } from '../database/prisma.service';

interface LockedMatchRow {
  id: string;
  slug: string;
  last_seq: number;
  current_innings: number;
  status: MatchStatus;
  home_team_id: string;
  away_team_id: string;
}

export interface SimulatedBallOutcome {
  matchId: string;
  matchSlug: string;
  seq: number;
  inningsNumber: number;
  overNumber: number;
  overCompleted: boolean;
  inningsCompleted: boolean;
  matchStatus: MatchStatus;
  event: WsBallEvent;
}

@Injectable()
export class BallPersistenceService {
  constructor(private readonly prisma: PrismaService) {}

  async simulateNextBall(
    matchId: string,
    rng: RandomGenerator = Math.random,
  ): Promise<SimulatedBallOutcome | null> {
    return this.prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<LockedMatchRow[]>`
        SELECT id, slug, last_seq, current_innings, status, home_team_id, away_team_id
        FROM matches
        WHERE id = ${matchId}::uuid
        FOR UPDATE
      `;

      const match = rows[0];
      if (!match) {
        return null;
      }

      if (match.status === MatchStatus.COMPLETED || match.status === MatchStatus.INNINGS_BREAK) {
        return null;
      }

      const activeInnings = await tx.matchInnings.findUnique({
        where: {
          matchId_inningsNumber: {
            matchId: match.id,
            inningsNumber: match.current_innings,
          },
        },
        include: {
          battingTeam: { select: { id: true, code: true, name: true } },
          bowlingTeam: { select: { id: true, code: true, name: true } },
        },
      });

      if (!activeInnings || activeInnings.isCompleted) {
        return null;
      }

      const [battingPlayers, bowlingPlayers, bowlerBallCounts] = await Promise.all([
        tx.player.findMany({
          where: { teamId: activeInnings.battingTeamId },
          orderBy: { battingOrder: 'asc' },
          select: { id: true, name: true, battingOrder: true },
        }),
        tx.player.findMany({
          where: { teamId: activeInnings.bowlingTeamId, isBowler: true },
          orderBy: { battingOrder: 'asc' },
          select: { id: true, name: true },
        }),
        tx.ball.groupBy({
          by: ['bowlerId'],
          where: {
            matchId: match.id,
            inningsId: activeInnings.id,
            isLegal: true,
          },
          _count: { _all: true },
        }),
      ]);

      const battingXI = battingPlayers.map((p) => p.id);
      const strikerId = activeInnings.strikerId ?? battingXI[0];
      const nonStrikerId = activeInnings.nonStrikerId ?? battingXI[1];
      const currentBowlerId = activeInnings.currentBowlerId ?? bowlingPlayers[0]?.id;

      if (!strikerId || !nonStrikerId || !currentBowlerId) {
        throw new Error(`Match ${match.slug} is missing active player assignments`);
      }

      const bowlerCountMap = new Map(bowlerBallCounts.map((b) => [b.bowlerId, b._count._all]));
      const bowlingCandidates: BowlingCandidate[] = bowlingPlayers.map((p) => ({
        playerId: p.id,
        legalBallsBowled: bowlerCountMap.get(p.id) ?? 0,
      }));

      const state: InningsState = {
        inningsNumber: activeInnings.inningsNumber as 1 | 2,
        battingTeamId: activeInnings.battingTeamId,
        bowlingTeamId: activeInnings.bowlingTeamId,
        totalRuns: activeInnings.totalRuns,
        wickets: activeInnings.wickets,
        legalBalls: activeInnings.legalBalls,
        strikerId,
        nonStrikerId,
        currentBowlerId,
        lastOverBowlerId: activeInnings.lastOverBowlerId,
        nextBatterIndex: activeInnings.nextBatterIndex,
        targetRuns: activeInnings.targetRuns,
        isCompleted: activeInnings.isCompleted,
      };

      const delivery = generateSimulatedDelivery(state, rng);
      const applied = applyDelivery(state, delivery, battingXI, bowlingCandidates);

      const nextSeq = match.last_seq + 1;
      const now = new Date();
      const timestamp = now.toISOString();

      const strikerName =
        battingPlayers.find((p) => p.id === delivery.strikerId)?.name ?? 'Batter';
      const bowlerName =
        bowlingPlayers.find((p) => p.id === delivery.bowlerId)?.name ?? 'Bowler';

      const createdBall = await tx.ball.create({
        data: {
          matchId: match.id,
          inningsId: activeInnings.id,
          inningsNumber: activeInnings.inningsNumber,
          seq: nextSeq,
          overNumber: applied.overNumber,
          ballNumber: applied.ballNumber,
          strikerId: delivery.strikerId,
          nonStrikerId: delivery.nonStrikerId,
          bowlerId: delivery.bowlerId,
          dismissedPlayerId: delivery.dismissedPlayerId ?? null,
          batterRuns: delivery.batterRuns,
          extras: delivery.extras,
          extraType: delivery.extraType as ExtraType,
          totalRuns: applied.totalRuns,
          bowlerConcededRuns: applied.bowlerConcededRuns,
          isLegal: applied.isLegal,
          isWicket: delivery.isWicket,
          wicketType: delivery.wicketType as WicketType,
          createdAt: now,
        },
      });

      await tx.matchInnings.update({
        where: { id: activeInnings.id },
        data: {
          totalRuns: applied.nextInningsState.totalRuns,
          wickets: applied.nextInningsState.wickets,
          legalBalls: applied.nextInningsState.legalBalls,
          strikerId: applied.nextInningsState.strikerId,
          nonStrikerId: applied.nextInningsState.nonStrikerId,
          currentBowlerId: applied.nextInningsState.currentBowlerId,
          lastOverBowlerId: applied.nextInningsState.lastOverBowlerId,
          nextBatterIndex: applied.nextInningsState.nextBatterIndex,
          isCompleted: applied.inningsCompleted,
        },
      });

      await tx.commentary.create({
        data: {
          ballId: createdBall.id,
          status: CommentaryStatus.PENDING,
        },
      });

      let nextMatchStatus: MatchStatus = MatchStatus.LIVE;
      let resultText: string | null = null;
      let simulationActiveUpdate: boolean | undefined;

      if (applied.inningsCompleted) {
        if (activeInnings.inningsNumber === 1) {
          nextMatchStatus = MatchStatus.INNINGS_BREAK;
        } else {
          const innings1 = await tx.matchInnings.findUnique({
            where: {
              matchId_inningsNumber: {
                matchId: match.id,
                inningsNumber: 1,
              },
            },
            include: {
              battingTeam: { select: { name: true } },
            },
          });

          nextMatchStatus = MatchStatus.COMPLETED;
          simulationActiveUpdate = false;
          resultText = formatMatchResult({
            innings1Runs: innings1?.totalRuns ?? 0,
            innings2Runs: applied.nextInningsState.totalRuns,
            innings2Wickets: applied.nextInningsState.wickets,
            battingFirstTeamName: innings1?.battingTeam.name ?? activeInnings.bowlingTeam.name,
            chasingTeamName: activeInnings.battingTeam.name,
          });
        }
      }

      await tx.match.update({
        where: { id: match.id },
        data: {
          lastSeq: nextSeq,
          status: nextMatchStatus,
          ...(resultText !== null ? { resultText } : {}),
          ...(simulationActiveUpdate !== undefined
            ? { simulationActive: simulationActiveUpdate }
            : {}),
        },
      });

      const wsBallEvent: WsBallEvent = {
        type: 'ball',
        seq: nextSeq,
        matchId: match.slug,
        innings: activeInnings.inningsNumber,
        over: applied.overNumber,
        ball: applied.ballNumber,
        runs: applied.totalRuns,
        batterRuns: delivery.batterRuns,
        extras: delivery.extras,
        extraType: delivery.extraType,
        isLegal: applied.isLegal,
        wicket: delivery.isWicket,
        wicketType: delivery.wicketType,
        strikerId: delivery.strikerId,
        strikerName,
        bowlerId: delivery.bowlerId,
        bowlerName,
        commentary: null,
        scoreboard: {
          battingTeamCode: activeInnings.battingTeam.code,
          bowlingTeamCode: activeInnings.bowlingTeam.code,
          runs: applied.scoreboard.runs,
          wickets: applied.scoreboard.wickets,
          legalBalls: applied.scoreboard.legalBalls,
          oversDisplay: applied.scoreboard.oversDisplay,
          crr: applied.scoreboard.crr,
        },
        timestamp,
      };

      await tx.outboxEvent.create({
        data: {
          matchId: match.id,
          eventType: OutboxEventType.BALL_CREATED,
          seq: nextSeq,
          payload: wsBallEvent as unknown as Prisma.InputJsonValue,
          status: OutboxStatus.PENDING,
        },
      });

      await tx.$executeRaw`SELECT pg_notify('krikbuzz_outbox', ${match.id})`;

      return {
        matchId: match.id,
        matchSlug: match.slug,
        seq: nextSeq,
        inningsNumber: activeInnings.inningsNumber,
        overNumber: applied.overNumber,
        overCompleted: applied.overCompleted,
        inningsCompleted: applied.inningsCompleted,
        matchStatus: nextMatchStatus,
        event: wsBallEvent,
      };
    });
  }

  async startSecondInnings(matchId: string): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<LockedMatchRow[]>`
        SELECT id, slug, last_seq, current_innings, status, home_team_id, away_team_id
        FROM matches
        WHERE id = ${matchId}::uuid
        FOR UPDATE
      `;

      const match = rows[0];
      if (!match || match.status !== MatchStatus.INNINGS_BREAK) {
        return false;
      }

      const innings1 = await tx.matchInnings.findUnique({
        where: {
          matchId_inningsNumber: {
            matchId: match.id,
            inningsNumber: 1,
          },
        },
      });

      if (!innings1) {
        return false;
      }

      const [awayPlayers, homeBowlers] = await Promise.all([
        tx.player.findMany({
          where: { teamId: match.away_team_id },
          orderBy: { battingOrder: 'asc' },
          select: { id: true },
        }),
        tx.player.findMany({
          where: { teamId: match.home_team_id, isBowler: true },
          orderBy: { battingOrder: 'desc' },
          select: { id: true },
        }),
      ]);

      await tx.matchInnings.upsert({
        where: {
          matchId_inningsNumber: {
            matchId: match.id,
            inningsNumber: 2,
          },
        },
        update: {},
        create: {
          matchId: match.id,
          inningsNumber: 2,
          battingTeamId: match.away_team_id,
          bowlingTeamId: match.home_team_id,
          totalRuns: 0,
          wickets: 0,
          legalBalls: 0,
          targetRuns: innings1.totalRuns + 1,
          strikerId: awayPlayers[0]?.id ?? null,
          nonStrikerId: awayPlayers[1]?.id ?? null,
          currentBowlerId: homeBowlers[0]?.id ?? null,
          lastOverBowlerId: null,
          nextBatterIndex: 2,
          isCompleted: false,
        },
      });

      // Invariant #2: NEVER reset last_seq when transitioning to Innings 2.
      await tx.match.update({
        where: { id: match.id },
        data: {
          currentInnings: 2,
          status: MatchStatus.LIVE,
        },
      });

      return true;
    });
  }

  async resetMatch(matchId: string, autoStart = false): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<LockedMatchRow[]>`
        SELECT id, slug, last_seq, current_innings, status, home_team_id, away_team_id
        FROM matches
        WHERE id = ${matchId}::uuid
        FOR UPDATE
      `;

      const match = rows[0];
      if (!match) {
        return false;
      }

      await tx.outboxEvent.deleteMany({ where: { matchId: match.id } });
      await tx.ball.deleteMany({ where: { matchId: match.id } });
      await tx.prediction.deleteMany({ where: { matchId: match.id } });
      await tx.inningsSummary.deleteMany({ where: { matchId: match.id } });
      await tx.matchInnings.deleteMany({ where: { matchId: match.id } });

      const [homePlayers, awayBowlers] = await Promise.all([
        tx.player.findMany({
          where: { teamId: match.home_team_id },
          orderBy: { battingOrder: 'asc' },
          select: { id: true },
        }),
        tx.player.findMany({
          where: { teamId: match.away_team_id, isBowler: true },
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
          battingTeamId: match.home_team_id,
          bowlingTeamId: match.away_team_id,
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

      await tx.match.update({
        where: { id: match.id },
        data: {
          status: autoStart ? MatchStatus.LIVE : MatchStatus.SCHEDULED,
          currentInnings: 1,
          lastSeq: 0,
          simulationActive: autoStart,
          resultText: null,
        },
      });

      return true;
    });
  }
}
