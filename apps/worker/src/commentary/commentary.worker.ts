import { Inject, Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { CommentaryStatus, OutboxEventType, OutboxStatus, Prisma } from '@prisma/client';
import pino from 'pino';
import type { AiProvider } from '@krikbuzz/ai-provider';
import { formatOvers } from '@krikbuzz/cricket-engine';
import type { WsCommentaryUpdateEvent } from '@krikbuzz/shared-types';
import { WORKER_AI_PROVIDER_TOKEN } from '../ai/ai.tokens';
import { PrismaService } from '../database/prisma.service';
import {
  type CommentaryBallFacts,
  generateDeterministicCommentary,
} from './commentary-fallback';

interface ClaimedCommentaryRow {
  id: string;
  ball_id: string;
  retry_count: number;
}

interface CumulativeScoreRow {
  runs: number;
  wickets: number;
  legal_balls: number;
}

const COMMENTARY_SYSTEM_PROMPT = `You are a factual cricket ball-by-ball commentator.
RULES:
1. Produce EXACTLY ONE concise sentence (max 25 words).
2. Use ONLY the facts provided in the JSON input.
3. NEVER invent shot types (e.g., cover drive, pull shot, yorker, bouncer), fielding positions, crowd reactions, or player statistics not present in the input.
4. State the bowler, striker, delivery outcome (runs, extra type, or wicket type), and optionally the updated team score.
5. Output plain text only, no quotes, no markdown, no prefixes.`;

const MAX_RETRIES = 3;
const RETRY_BACKOFF_MS = [500, 1500, 3000];
const COMMENTARY_TIMEOUT_MS = 4000;
const POLL_INTERVAL_MS = 500;

@Injectable()
export class CommentaryWorkerService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = pino({ name: 'commentary-worker' });
  private readonly backoffUntil = new Map<string, number>();
  private pollTimer: NodeJS.Timeout | null = null;
  private activePoll: Promise<void> | null = null;
  private stopped = false;

  constructor(
    private readonly prisma: PrismaService,
    @Inject(WORKER_AI_PROVIDER_TOKEN) private readonly aiProvider: AiProvider,
  ) {}

  onModuleInit(): void {
    this.stopped = false;
    if (process.env.DISABLE_COMMENTARY_POLL === 'true') {
      return;
    }
    this.pollTimer = setInterval(() => {
      this.triggerPoll();
    }, POLL_INTERVAL_MS);
  }

  async onModuleDestroy(): Promise<void> {
    this.stopped = true;
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    if (this.activePoll) {
      await this.activePoll.catch(() => undefined);
      this.activePoll = null;
    }
    this.backoffUntil.clear();
  }

  private triggerPoll(): void {
    if (this.stopped || this.activePoll) return;
    this.activePoll = this.processPendingBatch()
      .then(() => undefined)
      .catch((err: unknown) => {
        if (!this.stopped) {
          this.logger.error({ err }, 'Commentary background poll failed');
        }
      })
      .finally(() => {
        this.activePoll = null;
      });
  }

  async processPendingBatch(options?: { bypassBackoff?: boolean }): Promise<number> {
    if (this.stopped) return 0;

    // Step 1: Claim up to 10 PENDING rows under FOR UPDATE SKIP LOCKED and mark PROCESSING
    const claimed = await this.prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<ClaimedCommentaryRow[]>`
        SELECT id, ball_id, retry_count
        FROM commentaries
        WHERE status = 'PENDING'::"CommentaryStatus"
        ORDER BY created_at ASC
        LIMIT 10
        FOR UPDATE SKIP LOCKED
      `;

      const now = Date.now();
      const eligible = options?.bypassBackoff
        ? rows
        : rows.filter((r) => (this.backoffUntil.get(r.id) ?? 0) <= now);

      if (eligible.length === 0) {
        return [] as ClaimedCommentaryRow[];
      }

      await tx.commentary.updateMany({
        where: { id: { in: eligible.map((r) => r.id) } },
        data: { status: CommentaryStatus.PROCESSING },
      });

      return eligible;
    });

    if (claimed.length === 0) {
      return 0;
    }

    // Step 2: Process each claimed commentary job outside the DB lock (non-blocking)
    for (const job of claimed) {
      if (this.stopped) break;
      await this.processSingleJob(job);
    }

    return claimed.length;
  }

  private async processSingleJob(job: ClaimedCommentaryRow): Promise<void> {
    const ball = await this.prisma.ball.findUnique({
      where: { id: job.ball_id },
      include: {
        match: { select: { id: true, slug: true } },
        striker: { select: { name: true } },
        bowler: { select: { name: true } },
        dismissedPlayer: { select: { name: true } },
      },
    });

    if (!ball) {
      await this.prisma.commentary
        .update({
          where: { id: job.id },
          data: { status: CommentaryStatus.FAILED, lastError: 'Ball not found' },
        })
        .catch(() => undefined);
      return;
    }

    const scoreRows = await this.prisma.$queryRaw<CumulativeScoreRow[]>`
      SELECT
        COALESCE(SUM(total_runs), 0)::int AS runs,
        COUNT(*) FILTER (WHERE is_wicket)::int AS wickets,
        COUNT(*) FILTER (WHERE is_legal)::int AS legal_balls
      FROM balls
      WHERE match_id = ${ball.matchId}::uuid
        AND innings_number = ${ball.inningsNumber}
        AND seq <= ${ball.seq}
    `;
    const score = scoreRows[0] ?? { runs: 0, wickets: 0, legal_balls: 0 };
    const oversDisplay = formatOvers(Number(score.legal_balls));
    const teamScore = `${Number(score.runs)}/${Number(score.wickets)}`;

    const facts: CommentaryBallFacts = {
      innings: ball.inningsNumber,
      over: ball.overNumber,
      ball: ball.ballNumber,
      striker: ball.striker.name,
      bowler: ball.bowler.name,
      batterRuns: ball.batterRuns,
      extras: ball.extras,
      extraType: ball.extraType,
      totalRuns: ball.totalRuns,
      isWicket: ball.isWicket,
      wicketType: ball.wicketType,
      dismissedPlayer: ball.dismissedPlayer?.name ?? null,
      teamScore,
      oversDisplay,
    };

    try {
      const response = await this.aiProvider.complete({
        task: 'commentary',
        systemPrompt: COMMENTARY_SYSTEM_PROMPT,
        userPrompt: JSON.stringify(facts),
        maxTokens: 70,
        temperature: 0.3,
        timeoutMs: COMMENTARY_TIMEOUT_MS,
        responseFormat: 'text',
      });

      const cleaned = response.content.replace(/^["']|["']$/g, '').trim();
      if (!cleaned) {
        throw new Error('Empty commentary response');
      }

      this.backoffUntil.delete(job.id);
      await this.completeAndBroadcast({
        commentaryId: job.id,
        ballId: ball.id,
        matchId: ball.match.id,
        matchSlug: ball.match.slug,
        seq: ball.seq,
        text: cleaned,
        source: 'ai',
      });
    } catch (err: unknown) {
      const nextRetryCount = job.retry_count + 1;
      const errMsg = err instanceof Error ? err.message : 'Commentary generation failed';

      if (nextRetryCount < MAX_RETRIES) {
        const delayMs = RETRY_BACKOFF_MS[nextRetryCount - 1] ?? 3000;
        this.backoffUntil.set(job.id, Date.now() + delayMs);
        await this.prisma.commentary.update({
          where: { id: job.id },
          data: {
            status: CommentaryStatus.PENDING,
            retryCount: nextRetryCount,
            lastError: errMsg.slice(0, 500),
          },
        });
        this.logger.warn(
          { commentaryId: job.id, seq: ball.seq, nextRetryCount, delayMs },
          'Commentary AI call failed; requeued for retry',
        );
        return;
      }

      // Retries exhausted -> generate grounded deterministic fallback (zero blank balls)
      this.backoffUntil.delete(job.id);
      const fallbackText = generateDeterministicCommentary(facts);
      await this.completeAndBroadcast({
        commentaryId: job.id,
        ballId: ball.id,
        matchId: ball.match.id,
        matchSlug: ball.match.slug,
        seq: ball.seq,
        text: fallbackText,
        source: 'fallback',
        retryCount: nextRetryCount,
        lastError: errMsg.slice(0, 500),
      });
      this.logger.warn(
        { commentaryId: job.id, seq: ball.seq, retries: nextRetryCount },
        'Commentary AI retries exhausted; persisted deterministic fallback',
      );
    }
  }

  private async completeAndBroadcast(params: {
    commentaryId: string;
    ballId: string;
    matchId: string;
    matchSlug: string;
    seq: number;
    text: string;
    source: 'ai' | 'fallback';
    retryCount?: number;
    lastError?: string;
  }): Promise<void> {
    const timestamp = new Date().toISOString();
    const wsEvent: WsCommentaryUpdateEvent = {
      type: 'commentary_update',
      matchId: params.matchSlug,
      ballId: params.ballId,
      seq: params.seq,
      text: params.text,
      status: 'COMPLETED',
      source: params.source,
      timestamp,
    };

    await this.prisma.$transaction(async (tx) => {
      await tx.commentary.update({
        where: { id: params.commentaryId },
        data: {
          content: params.text,
          status: CommentaryStatus.COMPLETED,
          source: params.source,
          ...(params.retryCount !== undefined ? { retryCount: params.retryCount } : {}),
          ...(params.lastError !== undefined ? { lastError: params.lastError } : {}),
        },
      });

      await tx.outboxEvent.create({
        data: {
          matchId: params.matchId,
          eventType: OutboxEventType.COMMENTARY_UPDATED,
          seq: params.seq,
          payload: wsEvent as unknown as Prisma.InputJsonValue,
          status: OutboxStatus.PENDING,
        },
      });

      await tx.$executeRaw`SELECT pg_notify('krikbuzz_outbox', ${params.matchId})`;
    });
  }
}
