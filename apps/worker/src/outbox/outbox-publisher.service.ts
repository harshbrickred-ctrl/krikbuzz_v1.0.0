import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { OutboxStatus } from '@prisma/client';
import { Client as PgClient } from 'pg';
import pino from 'pino';
import { REDIS_CHANNELS } from '@krikbuzz/api-contracts';
import { PrismaService } from '../database/prisma.service';
import { RedisService } from '../database/redis.service';

interface PendingOutboxRow {
  id: bigint;
  match_id: string;
  event_type: string;
  seq: number | null;
  payload: unknown;
  retry_count: number;
}

const MAX_OUTBOX_RETRIES = 10;

@Injectable()
export class OutboxPublisherService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = pino({ name: 'outbox-publisher' });
  private listenClient: PgClient | null = null;
  private pollTimer: NodeJS.Timeout | null = null;
  private activeDrain: Promise<void> | null = null;
  private recheckNeeded = false;
  private stopped = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
  ) {}

  async onModuleInit(): Promise<void> {
    this.stopped = false;
    this.listenClient = new PgClient({ connectionString: process.env.DATABASE_URL });
    await this.listenClient.connect();
    await this.listenClient.query('LISTEN krikbuzz_outbox');

    this.listenClient.on('notification', () => {
      this.triggerDrain();
    });

    this.listenClient.on('error', (err) => {
      this.logger.error({ err }, 'PostgreSQL LISTEN client error');
    });

    // 100ms safety fallback poll guarantees delivery even if a NOTIFY is missed
    this.pollTimer = setInterval(() => {
      this.triggerDrain();
    }, 100);

    this.triggerDrain();
  }

  async onModuleDestroy(): Promise<void> {
    this.stopped = true;
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    if (this.activeDrain) {
      await this.activeDrain.catch(() => undefined);
      this.activeDrain = null;
    }
    if (this.listenClient) {
      await this.listenClient.end().catch(() => undefined);
      this.listenClient = null;
    }
  }

  triggerDrain(): void {
    if (this.stopped) return;
    if (this.activeDrain) {
      this.recheckNeeded = true;
      return;
    }
    this.activeDrain = this.drainLoop().finally(() => {
      this.activeDrain = null;
    });
  }

  private async drainLoop(): Promise<void> {
    try {
      do {
        this.recheckNeeded = false;
        if (this.stopped) break;
        const processed = await this.drainPendingBatch();
        if (processed >= 50) {
          this.recheckNeeded = true;
        }
      } while (this.recheckNeeded && !this.stopped);
    } catch (err: unknown) {
      if (!this.stopped) {
        this.logger.error({ err }, 'Error while draining transactional outbox');
      }
    }
  }

  async drainPendingBatch(): Promise<number> {
    return this.prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<PendingOutboxRow[]>`
        SELECT id, match_id, event_type, seq, payload, retry_count
        FROM outbox_events
        WHERE status = 'PENDING'::"OutboxStatus"
        ORDER BY id ASC
        LIMIT 50
        FOR UPDATE SKIP LOCKED
      `;

      if (rows.length === 0) {
        return 0;
      }

      for (const row of rows) {
        const channel = REDIS_CHANNELS.MATCH_EVENTS(row.match_id);
        try {
          await this.redis.publish(channel, row.payload);
          await tx.outboxEvent.update({
            where: { id: row.id },
            data: {
              status: OutboxStatus.PUBLISHED,
              publishedAt: new Date(),
            },
          });
        } catch (err: unknown) {
          const nextRetries = row.retry_count + 1;
          this.logger.error(
            { err, outboxId: row.id.toString(), channel, nextRetries },
            'Redis publish failed for outbox event',
          );
          await tx.outboxEvent.update({
            where: { id: row.id },
            data: {
              retryCount: nextRetries,
              status:
                nextRetries >= MAX_OUTBOX_RETRIES
                  ? OutboxStatus.FAILED
                  : OutboxStatus.PENDING,
            },
          });
        }
      }

      return rows.length;
    });
  }
}
