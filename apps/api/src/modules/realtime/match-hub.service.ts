import { randomUUID } from 'node:crypto';
import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { CommentaryStatus } from '@prisma/client';
import type Redis from 'ioredis';
import pino from 'pino';
import { WebSocket } from 'ws';
import { REDIS_CHANNELS } from '@krikbuzz/api-contracts';
import { calculateRunRate, formatOvers } from '@krikbuzz/cricket-engine';
import type {
  ExtraTypeValue,
  WicketTypeValue,
  WsBallEvent,
  WsReplayCompleteEvent,
  WsServerEvent,
} from '@krikbuzz/shared-types';
import { PrismaService } from '../../database/prisma.service';
import { RedisService } from '../../database/redis.service';
import { RealtimeMetricsService } from './realtime-metrics.service';
import { drainReplayBuffer } from './replay-buffer';

type ClientState = 'REPLAYING' | 'LIVE' | 'CLOSED';

interface ManagedSocket {
  id: string;
  userId: string;
  matchId: string;
  matchSlug: string;
  socket: WebSocket;
  state: ClientState;
  lastSentSeq: number;
  liveBuffer: WsServerEvent[];
  isAlive: boolean;
  missedPongs: number;
}

interface PrefixAggregateRow {
  innings_number: number;
  runs: number;
  wickets: number;
  legal_balls: number;
}

const MAX_LIVE_BUFFER_SIZE = 2000;
const HEARTBEAT_INTERVAL_MS = 30_000;

@Injectable()
export class MatchHubService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = pino({ name: 'match-ws-hub' });
  private readonly matchRooms = new Map<string, Set<ManagedSocket>>();
  private readonly socketIndex = new Map<WebSocket, ManagedSocket>();
  private readonly subscribedChannels = new Set<string>();
  private readonly pendingSubscribes = new Map<string, Promise<void>>();
  private redisSub: Redis | null = null;
  private heartbeatTimer: NodeJS.Timeout | null = null;
  private shuttingDown = false;
  private redisWasReady = false;
  private redisDisconnectedWhileActive = false;

  /**
   * Optional test-only hook invoked right after registration in REPLAYING state
   * and right before executing the PostgreSQL replay query, allowing E2E tests
   * to deterministically trigger live balls mid-replay.
   */
  public beforeReplayQueryHook: ((matchId: string) => Promise<void>) | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly metrics: RealtimeMetricsService,
  ) {}

  async onModuleInit(): Promise<void> {
    this.shuttingDown = false;
    this.redisSub = this.redis.createSubClient();

    this.redisSub.on('message', (channel: string, rawMessage: string) => {
      this.handleRedisMessage(channel, rawMessage);
    });

    this.redisSub.on('ready', () => {
      if (this.redisWasReady && this.redisDisconnectedWhileActive && !this.shuttingDown) {
        this.redisDisconnectedWhileActive = false;
        this.handleRedisReconnectHeal();
      }
      this.redisWasReady = true;
    });

    this.redisSub.on('close', () => {
      if (this.redisWasReady && !this.shuttingDown) {
        this.redisDisconnectedWhileActive = true;
        this.logger.warn('Redis subscriber connection closed unexpectedly');
      }
    });

    this.redisSub.on('error', (err) => {
      if (!this.shuttingDown) {
        this.logger.error({ err }, 'Redis subscriber error');
      }
    });

    await this.redisSub.connect();

    this.heartbeatTimer = setInterval(() => {
      this.runHeartbeatSweep();
    }, HEARTBEAT_INTERVAL_MS);
  }

  async onModuleDestroy(): Promise<void> {
    this.shuttingDown = true;

    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }

    for (const client of this.socketIndex.values()) {
      client.state = 'CLOSED';
      try {
        client.socket.close(1001, 'Server shutting down');
      } catch {
        // Ignore already-closed socket errors
      }
    }
    this.socketIndex.clear();
    this.matchRooms.clear();
    this.subscribedChannels.clear();
    this.pendingSubscribes.clear();

    if (this.redisSub) {
      await this.redisSub.quit().catch(() => undefined);
      this.redisSub = null;
    }
  }

  async registerAndReplay(
    socket: WebSocket,
    userId: string,
    match: { id: string; slug: string },
    since: number,
  ): Promise<void> {
    const client: ManagedSocket = {
      id: randomUUID(),
      userId,
      matchId: match.id,
      matchSlug: match.slug,
      socket,
      state: 'REPLAYING',
      lastSentSeq: since,
      liveBuffer: [],
      isAlive: true,
      missedPongs: 0,
    };

    // Step 1: Register in REPLAYING state and subscribe to Redis BEFORE reading PostgreSQL
    let room = this.matchRooms.get(match.id);
    if (!room) {
      room = new Set<ManagedSocket>();
      this.matchRooms.set(match.id, room);
    }
    room.add(client);
    this.socketIndex.set(socket, client);
    this.metrics.incrementConnections(match.slug);

    try {
      await this.ensureChannelSubscribed(match.id);

      if (this.beforeReplayQueryHook) {
        await this.beforeReplayQueryHook(match.id);
      }

      if (this.isClosed(client)) {
        return;
      }

      // Step 2: Query PostgreSQL for prefix totals (seq <= since) + missed balls (seq > since)
      const [inningsMeta, prefixRows, historicalBalls] = await Promise.all([
        this.prisma.matchInnings.findMany({
          where: { matchId: match.id },
          select: {
            inningsNumber: true,
            battingTeam: { select: { code: true } },
          },
        }),
        since > 0
          ? this.prisma.$queryRaw<PrefixAggregateRow[]>`
              SELECT
                innings_number,
                COALESCE(SUM(total_runs), 0)::int AS runs,
                COUNT(*) FILTER (WHERE is_wicket)::int AS wickets,
                COUNT(*) FILTER (WHERE is_legal)::int AS legal_balls
              FROM balls
              WHERE match_id = ${match.id}::uuid AND seq <= ${since}
              GROUP BY innings_number
            `
          : Promise.resolve([] as PrefixAggregateRow[]),
        this.prisma.ball.findMany({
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
        }),
      ]);

      if (this.isClosed(client)) {
        return;
      }

      const teamCodeByInnings = new Map<number, string>();
      for (const row of inningsMeta) {
        teamCodeByInnings.set(row.inningsNumber, row.battingTeam.code);
      }

      const runningTotals = new Map<
        number,
        { runs: number; wickets: number; legalBalls: number }
      >();
      for (const row of prefixRows) {
        runningTotals.set(row.innings_number, {
          runs: Number(row.runs),
          wickets: Number(row.wickets),
          legalBalls: Number(row.legal_balls),
        });
      }

      // Step 3: Stream historical balls in strict seq ASC order
      for (const b of historicalBalls) {
        if (this.isClosed(client)) {
          return;
        }
        const totals = runningTotals.get(b.inningsNumber) ?? {
          runs: 0,
          wickets: 0,
          legalBalls: 0,
        };
        totals.runs += b.totalRuns;
        if (b.isWicket) totals.wickets += 1;
        if (b.isLegal) totals.legalBalls += 1;
        runningTotals.set(b.inningsNumber, totals);

        const commentaryPayload =
          b.commentary?.status === CommentaryStatus.COMPLETED && b.commentary.content
            ? {
                text: b.commentary.content,
                source: (b.commentary.source === 'fallback' ? 'fallback' : 'ai') as
                  | 'ai'
                  | 'fallback',
              }
            : null;

        const ballEvent: WsBallEvent = {
          type: 'ball',
          seq: b.seq,
          matchId: match.slug,
          innings: b.inningsNumber,
          over: b.overNumber,
          ball: b.ballNumber,
          runs: b.totalRuns,
          batterRuns: b.batterRuns,
          extras: b.extras,
          extraType: b.extraType as ExtraTypeValue,
          isLegal: b.isLegal,
          wicket: b.isWicket,
          wicketType: b.wicketType as WicketTypeValue,
          strikerId: b.striker.id,
          strikerName: b.striker.name,
          bowlerId: b.bowler.id,
          bowlerName: b.bowler.name,
          commentary: commentaryPayload,
          scoreboard: {
            battingTeamCode: teamCodeByInnings.get(b.inningsNumber) ?? 'TBD',
            runs: totals.runs,
            wickets: totals.wickets,
            legalBalls: totals.legalBalls,
            oversDisplay: formatOvers(totals.legalBalls),
            crr: calculateRunRate(totals.runs, totals.legalBalls),
          },
          timestamp: b.createdAt.toISOString(),
        };

        this.safeSend(socket, JSON.stringify(ballEvent));
        client.lastSentSeq = b.seq;
      }

      this.metrics.recordReplay(historicalBalls.length);

      // Step 4: Send replay_complete marker
      const replayComplete: WsReplayCompleteEvent = {
        type: 'replay_complete',
        matchId: match.slug,
        lastReplayedSeq: client.lastSentSeq,
        replayedCount: historicalBalls.length,
        timestamp: new Date().toISOString(),
      };
      this.safeSend(socket, JSON.stringify(replayComplete));

      // Step 5: Drain buffered live events deduplicated by lastSentSeq, then switch to LIVE
      while (client.liveBuffer.length > 0) {
        if (this.isClosed(client)) {
          return;
        }
        const batch = client.liveBuffer.splice(0, client.liveBuffer.length);
        const drained = drainReplayBuffer(batch, client.lastSentSeq);
        client.lastSentSeq = drained.lastSentSeq;
        if (drained.gapsDetected > 0) {
          this.metrics.recordSequenceGap(drained.gapsDetected);
        }
        for (const evt of drained.eventsToSend) {
          this.safeSend(socket, JSON.stringify(evt));
        }
      }

      if (!this.isClosed(client)) {
        client.state = 'LIVE';
      }
    } catch (err: unknown) {
      this.logger.error({ err, matchId: match.id, userId }, 'Error during WS replay');
      this.unregister(socket);
      try {
        socket.close(1011, 'Internal replay error');
      } catch {
        // Ignore
      }
    }
  }

  markAlive(socket: WebSocket): void {
    const client = this.socketIndex.get(socket);
    if (client) {
      client.isAlive = true;
      client.missedPongs = 0;
    }
  }

  unregister(socket: WebSocket): void {
    const client = this.socketIndex.get(socket);
    if (!client) return;

    client.state = 'CLOSED';
    client.liveBuffer.length = 0;
    this.socketIndex.delete(socket);
    this.metrics.decrementConnections(client.matchSlug, 'disconnect');

    const room = this.matchRooms.get(client.matchId);
    if (room) {
      room.delete(client);
      if (room.size === 0) {
        this.matchRooms.delete(client.matchId);
        void this.unsubscribeChannel(client.matchId);
      }
    }
  }

  private async ensureChannelSubscribed(matchId: string): Promise<void> {
    if (!this.redisSub) return;
    const channel = REDIS_CHANNELS.MATCH_EVENTS(matchId);
    if (this.subscribedChannels.has(channel)) {
      return;
    }

    let pending = this.pendingSubscribes.get(channel);
    if (!pending) {
      pending = this.redisSub
        .subscribe(channel)
        .then(() => {
          this.subscribedChannels.add(channel);
        })
        .finally(() => {
          this.pendingSubscribes.delete(channel);
        });
      this.pendingSubscribes.set(channel, pending);
    }

    await pending;
  }

  private async unsubscribeChannel(matchId: string): Promise<void> {
    if (!this.redisSub || this.shuttingDown) return;
    const channel = REDIS_CHANNELS.MATCH_EVENTS(matchId);
    // Double-check no new socket joined while scheduling unsubscribe
    if ((this.matchRooms.get(matchId)?.size ?? 0) > 0) {
      return;
    }
    if (!this.subscribedChannels.has(channel)) {
      return;
    }
    this.subscribedChannels.delete(channel);
    await this.redisSub.unsubscribe(channel).catch((err) => {
      this.logger.warn({ err, channel }, 'Failed to unsubscribe from Redis channel');
    });
  }

  private handleRedisMessage(channel: string, rawMessage: string): void {
    // Channel format: match:<matchId>:events
    const parts = channel.split(':');
    if (parts.length !== 3 || parts[0] !== 'match' || parts[2] !== 'events') {
      return;
    }
    const matchId = parts[1]!;
    const room = this.matchRooms.get(matchId);
    if (!room || room.size === 0) {
      return;
    }

    let parsed: WsServerEvent;
    try {
      parsed = JSON.parse(rawMessage) as WsServerEvent;
    } catch (err: unknown) {
      this.logger.error({ err, channel }, 'Malformed JSON payload on Redis match channel');
      return;
    }

    if (parsed.type === 'ball' && parsed.timestamp) {
      const parsedTs = Date.parse(parsed.timestamp);
      if (!Number.isNaN(parsedTs)) {
        this.metrics.recordBallBroadcastLatency(Date.now() - parsedTs);
      }
    }

    for (const client of [...room]) {
      if (client.state === 'CLOSED' || client.socket.readyState !== WebSocket.OPEN) {
        this.unregister(client.socket);
        continue;
      }

      if (client.state === 'REPLAYING') {
        if (client.liveBuffer.length >= MAX_LIVE_BUFFER_SIZE) {
          this.logger.warn(
            { clientId: client.id, matchId },
            'Replay liveBuffer overflow; closing with 1013 for clean reconnect',
          );
          const sock = client.socket;
          this.unregister(sock);
          try {
            sock.close(1013, 'Replay buffer overflow; please reconnect');
          } catch {
            // Ignore
          }
          continue;
        }
        client.liveBuffer.push(parsed);
        continue;
      }

      // LIVE state: dedupe & track sequence monotonic ordering for ball events
      if (parsed.type === 'ball') {
        if (parsed.seq <= client.lastSentSeq) {
          continue;
        }
        if (client.lastSentSeq > 0 && parsed.seq > client.lastSentSeq + 1) {
          this.metrics.recordSequenceGap(1);
        }
        client.lastSentSeq = parsed.seq;
      }

      // Pre-serialized frame fan-out: send rawMessage directly without re-stringifying
      this.safeSend(client.socket, rawMessage);
    }
  }

  private handleRedisReconnectHeal(): void {
    this.logger.warn(
      { activeSockets: this.socketIndex.size },
      'Redis subscriber reconnected; closing local sockets with 1012 to heal via replay',
    );
    this.subscribedChannels.clear();
    for (const client of [...this.socketIndex.values()]) {
      const sock = client.socket;
      this.unregister(sock);
      try {
        sock.close(1012, 'Realtime relay reconnected; please reconnect with since');
      } catch {
        // Ignore
      }
    }
  }

  private runHeartbeatSweep(): void {
    for (const client of [...this.socketIndex.values()]) {
      if (client.socket.readyState !== WebSocket.OPEN) {
        this.unregister(client.socket);
        continue;
      }
      if (!client.isAlive) {
        client.missedPongs += 1;
        if (client.missedPongs >= 2) {
          const sock = client.socket;
          this.unregister(sock);
          sock.terminate();
          continue;
        }
      }
      client.isAlive = false;
      try {
        client.socket.ping();
      } catch {
        const sock = client.socket;
        this.unregister(sock);
        sock.terminate();
      }
    }
  }

  private isClosed(client: ManagedSocket): boolean {
    return client.state === 'CLOSED' || client.socket.readyState !== WebSocket.OPEN;
  }

  private safeSend(socket: WebSocket, frame: string): void {
    if (socket.readyState !== WebSocket.OPEN) {
      return;
    }
    try {
      socket.send(frame);
    } catch {
      this.unregister(socket);
    }
  }
}
