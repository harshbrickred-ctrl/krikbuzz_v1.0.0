import { Inject, Injectable } from '@nestjs/common';
import { OutboxEventType, OutboxStatus, Prisma } from '@prisma/client';
import pino from 'pino';
import type { AiProvider } from '@krikbuzz/ai-provider';
import { calculateRunRate, formatOvers } from '@krikbuzz/cricket-engine';
import type { WsInningsSummaryEvent } from '@krikbuzz/shared-types';
import {
  InningsSummaryOutputSchema,
  type InningsSummaryOutput,
} from '@krikbuzz/validation';
import { WORKER_AI_PROVIDER_TOKEN } from '../ai/ai.tokens';
import { PrismaService } from '../database/prisma.service';

export interface TopBatterStat {
  playerId: string;
  name: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
}

export interface TopBowlerStat {
  playerId: string;
  name: string;
  wickets: number;
  runsConceded: number;
  legalBalls: number;
  oversDisplay: string;
}

export interface InningsStatsSnapshot {
  matchId: string;
  innings: number;
  battingTeam: string;
  bowlingTeam: string;
  totalRuns: number;
  wickets: number;
  legalBalls: number;
  oversDisplay: string;
  crr: number;
  topBatters: TopBatterStat[];
  topBowlers: TopBowlerStat[];
  powerplay: {
    runs: number;
    wickets: number;
  };
  deathOvers: {
    fromOver: number;
    toOver: number;
    runs: number;
    wickets: number;
  };
}

interface TopBatterRow {
  player_id: string;
  name: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
}

interface TopBowlerRow {
  player_id: string;
  name: string;
  wickets: number;
  runs_conceded: number;
  legal_balls: number;
}

interface PhaseStatsRow {
  runs: number;
  wickets: number;
}

const INNINGS_SUMMARY_SYSTEM_PROMPT = `You are a cricket match analyst summarizing a completed T20 innings.
RULES:
1. Use ONLY the verified numbers and player names provided in the JSON statsSnapshot.
2. NEVER invent scores, overs, wicket counts, or player names not present in the input.
3. Return strict JSON matching:
   {
     "highlights": ["3 concise factual bullet strings"],
     "battingSummary": "2 concise factual sentences summarizing the batting effort.",
     "bowlingSummary": "2 concise factual sentences summarizing the bowling effort."
   }`;

const MAX_RETRIES = 3;
const SUMMARY_TIMEOUT_MS = 8000;

@Injectable()
export class InningsSummaryWorkerService {
  private readonly logger = pino({ name: 'innings-summary-worker' });

  constructor(
    private readonly prisma: PrismaService,
    @Inject(WORKER_AI_PROVIDER_TOKEN) private readonly aiProvider: AiProvider,
  ) {}

  async generateInningsSummary(matchId: string, inningsNumber: number): Promise<boolean> {
    // Idempotency guard: UNIQUE (match_id, innings)
    const existing = await this.prisma.inningsSummary.findUnique({
      where: {
        matchId_innings: { matchId, innings: inningsNumber },
      },
      select: { id: true },
    });
    if (existing) {
      return false;
    }

    const match = await this.prisma.match.findUnique({
      where: { id: matchId },
      include: {
        innings: {
          where: { inningsNumber },
          include: {
            battingTeam: { select: { name: true, code: true } },
            bowlingTeam: { select: { name: true, code: true } },
          },
        },
      },
    });

    const inningsRow = match?.innings[0];
    if (!match || !inningsRow) {
      this.logger.warn({ matchId, inningsNumber }, 'Cannot generate summary: innings not found');
      return false;
    }

    const statsSnapshot = await this.buildVerifiedStatsSnapshot(
      matchId,
      inningsNumber,
      inningsRow.battingTeam.name,
      inningsRow.bowlingTeam.name,
      inningsRow.totalRuns,
      inningsRow.wickets,
      inningsRow.legalBalls,
    );

    let output: InningsSummaryOutput | null = null;
    for (let attempt = 1; attempt <= MAX_RETRIES; attempt += 1) {
      try {
        const response = await this.aiProvider.complete({
          task: 'innings_summary',
          systemPrompt: INNINGS_SUMMARY_SYSTEM_PROMPT,
          userPrompt: JSON.stringify(statsSnapshot),
          responseFormat: 'json',
          maxTokens: 300,
          temperature: 0.2,
          timeoutMs: SUMMARY_TIMEOUT_MS,
        });

        const parsed: unknown = JSON.parse(this.stripJsonFences(response.content));
        const validated = InningsSummaryOutputSchema.safeParse(parsed);
        if (validated.success) {
          output = validated.data;
          break;
        }
        this.logger.warn(
          { matchId, inningsNumber, attempt, issues: validated.error.issues },
          'Innings summary LLM output failed schema validation',
        );
      } catch (err: unknown) {
        this.logger.warn(
          { err, matchId, inningsNumber, attempt },
          'Innings summary LLM call failed',
        );
      }
    }

    const finalSummary = output ?? this.buildDeterministicFallback(statsSnapshot);
    const timestamp = new Date().toISOString();

    const wsEvent: WsInningsSummaryEvent = {
      type: 'innings_summary',
      matchId: match.slug,
      innings: inningsNumber,
      highlights: finalSummary.highlights,
      battingSummary: finalSummary.battingSummary,
      bowlingSummary: finalSummary.bowlingSummary,
      timestamp,
    };

    // Persist idempotently + emit INNINGS_SUMMARY_CREATED outbox event atomically
    let created = false;
    await this.prisma.$transaction(async (tx) => {
      const check = await tx.inningsSummary.findUnique({
        where: { matchId_innings: { matchId, innings: inningsNumber } },
        select: { id: true },
      });
      if (check) {
        return;
      }

      await tx.inningsSummary.upsert({
        where: { matchId_innings: { matchId, innings: inningsNumber } },
        create: {
          matchId,
          innings: inningsNumber,
          highlights: finalSummary.highlights as unknown as Prisma.InputJsonValue,
          battingSummary: finalSummary.battingSummary,
          bowlingSummary: finalSummary.bowlingSummary,
          statsSnapshot: statsSnapshot as unknown as Prisma.InputJsonValue,
        },
        update: {},
      });

      await tx.outboxEvent.create({
        data: {
          matchId,
          eventType: OutboxEventType.INNINGS_SUMMARY_CREATED,
          seq: match.lastSeq,
          payload: wsEvent as unknown as Prisma.InputJsonValue,
          status: OutboxStatus.PENDING,
        },
      });

      await tx.$executeRaw`SELECT pg_notify('krikbuzz_outbox', ${matchId})`;
      created = true;
    });

    if (created) {
      this.logger.info(
        { matchId, inningsNumber, usedFallback: output === null },
        'Persisted and queued G2 innings summary',
      );
    }

    return created;
  }

  private async buildVerifiedStatsSnapshot(
    matchId: string,
    inningsNumber: number,
    battingTeam: string,
    bowlingTeam: string,
    totalRuns: number,
    wickets: number,
    legalBalls: number,
  ): Promise<InningsStatsSnapshot> {
    const [topBattersRaw, topBowlersRaw, powerplayRaw, maxOverRaw] = await Promise.all([
      this.prisma.$queryRaw<TopBatterRow[]>`
        SELECT
          b.striker_id AS player_id,
          p.name,
          COALESCE(SUM(b.batter_runs), 0)::int AS runs,
          COUNT(*) FILTER (WHERE b.extra_type <> 'WIDE'::"ExtraType")::int AS balls,
          COUNT(*) FILTER (WHERE b.batter_runs = 4)::int AS fours,
          COUNT(*) FILTER (WHERE b.batter_runs = 6)::int AS sixes
        FROM balls b
        JOIN players p ON p.id = b.striker_id
        WHERE b.match_id = ${matchId}::uuid
          AND b.innings_number = ${inningsNumber}
        GROUP BY b.striker_id, p.name
        ORDER BY runs DESC, balls ASC
        LIMIT 2
      `,
      this.prisma.$queryRaw<TopBowlerRow[]>`
        SELECT
          b.bowler_id AS player_id,
          p.name,
          COUNT(*) FILTER (WHERE b.is_wicket AND b.wicket_type <> 'RUN_OUT'::"WicketType")::int AS wickets,
          COALESCE(SUM(
            CASE
              WHEN b.extra_type IN ('BYE'::"ExtraType", 'LEG_BYE'::"ExtraType") THEN 0
              ELSE b.total_runs
            END
          ), 0)::int AS runs_conceded,
          COUNT(*) FILTER (WHERE b.is_legal)::int AS legal_balls
        FROM balls b
        JOIN players p ON p.id = b.bowler_id
        WHERE b.match_id = ${matchId}::uuid
          AND b.innings_number = ${inningsNumber}
        GROUP BY b.bowler_id, p.name
        ORDER BY wickets DESC, runs_conceded ASC
        LIMIT 2
      `,
      this.prisma.$queryRaw<PhaseStatsRow[]>`
        SELECT
          COALESCE(SUM(total_runs), 0)::int AS runs,
          COUNT(*) FILTER (WHERE is_wicket)::int AS wickets
        FROM balls
        WHERE match_id = ${matchId}::uuid
          AND innings_number = ${inningsNumber}
          AND over_number BETWEEN 1 AND 6
      `,
      this.prisma.$queryRaw<Array<{ max_over: number }>>`
        SELECT COALESCE(MAX(over_number), 1)::int AS max_over
        FROM balls
        WHERE match_id = ${matchId}::uuid
          AND innings_number = ${inningsNumber}
      `,
    ]);

    const toOver = Number(maxOverRaw[0]?.max_over ?? 1);
    const fromOver = Math.max(1, toOver - 4);

    const deathRaw = await this.prisma.$queryRaw<PhaseStatsRow[]>`
      SELECT
        COALESCE(SUM(total_runs), 0)::int AS runs,
        COUNT(*) FILTER (WHERE is_wicket)::int AS wickets
      FROM balls
      WHERE match_id = ${matchId}::uuid
        AND innings_number = ${inningsNumber}
        AND over_number BETWEEN ${fromOver} AND ${toOver}
    `;

    const topBatters: TopBatterStat[] = topBattersRaw.map((r) => ({
      playerId: r.player_id,
      name: r.name,
      runs: Number(r.runs),
      balls: Number(r.balls),
      fours: Number(r.fours),
      sixes: Number(r.sixes),
    }));

    const topBowlers: TopBowlerStat[] = topBowlersRaw.map((r) => {
      const lb = Number(r.legal_balls);
      return {
        playerId: r.player_id,
        name: r.name,
        wickets: Number(r.wickets),
        runsConceded: Number(r.runs_conceded),
        legalBalls: lb,
        oversDisplay: formatOvers(lb),
      };
    });

    const powerplay = {
      runs: Number(powerplayRaw[0]?.runs ?? 0),
      wickets: Number(powerplayRaw[0]?.wickets ?? 0),
    };
    const deathOvers = {
      fromOver,
      toOver,
      runs: Number(deathRaw[0]?.runs ?? 0),
      wickets: Number(deathRaw[0]?.wickets ?? 0),
    };

    return {
      matchId,
      innings: inningsNumber,
      battingTeam,
      bowlingTeam,
      totalRuns,
      wickets,
      legalBalls,
      oversDisplay: formatOvers(legalBalls),
      crr: calculateRunRate(totalRuns, legalBalls),
      topBatters,
      topBowlers,
      powerplay,
      deathOvers,
    };
  }

  private buildDeterministicFallback(stats: InningsStatsSnapshot): InningsSummaryOutput {
    const leadBatter = stats.topBatters[0];
    const leadBowler = stats.topBowlers[0];

    const highlights: string[] = [
      `${stats.battingTeam} posted ${stats.totalRuns}/${stats.wickets} in ${stats.oversDisplay} overs (CRR ${stats.crr.toFixed(2)}).`,
      leadBatter
        ? `${leadBatter.name} led the batting with ${leadBatter.runs} runs off ${leadBatter.balls} balls (${leadBatter.fours} fours, ${leadBatter.sixes} sixes).`
        : `Powerplay (overs 1-6) yielded ${stats.powerplay.runs}/${stats.powerplay.wickets}.`,
      leadBowler
        ? `${leadBowler.name} topped the bowling for ${stats.bowlingTeam} with ${leadBowler.wickets}/${leadBowler.runsConceded} in ${leadBowler.oversDisplay} overs.`
        : `Final phase (overs ${stats.deathOvers.fromOver}-${stats.deathOvers.toOver}) produced ${stats.deathOvers.runs}/${stats.deathOvers.wickets}.`,
    ];

    const battingSummary = leadBatter
      ? `${stats.battingTeam} reached ${stats.totalRuns}/${stats.wickets} in ${stats.oversDisplay} overs at a run rate of ${stats.crr.toFixed(2)}. ${leadBatter.name} anchored the innings with ${leadBatter.runs} (${leadBatter.balls}), while overs 1-6 produced ${stats.powerplay.runs}/${stats.powerplay.wickets}.`
      : `${stats.battingTeam} finished on ${stats.totalRuns}/${stats.wickets} in ${stats.oversDisplay} overs with a run rate of ${stats.crr.toFixed(2)}.`;

    const bowlingSummary = leadBowler
      ? `${stats.bowlingTeam} claimed ${stats.wickets} wickets across ${stats.oversDisplay} overs. ${leadBowler.name} returned ${leadBowler.wickets}/${leadBowler.runsConceded} (${leadBowler.oversDisplay} overs), and the closing phase (overs ${stats.deathOvers.fromOver}-${stats.deathOvers.toOver}) went for ${stats.deathOvers.runs}/${stats.deathOvers.wickets}.`
      : `${stats.bowlingTeam} took ${stats.wickets} wickets and conceded ${stats.totalRuns} runs in ${stats.oversDisplay} overs.`;

    return { highlights, battingSummary, bowlingSummary };
  }

  private stripJsonFences(raw: string): string {
    return raw
      .trim()
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();
  }
}
