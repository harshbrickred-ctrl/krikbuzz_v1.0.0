import { Injectable } from '@nestjs/common';

export interface LatencyHistogramSnapshot {
  count: number;
  p50: number;
  p95: number;
  p99: number;
  max: number;
}

export interface RealtimeMetricsSnapshot {
  wsActiveConnections: number;
  wsActiveConnectionsByMatch: Record<string, number>;
  wsDisconnectionsTotal: Record<string, number>;
  wsReplayRequestsTotal: number;
  wsReplayedEventsTotal: number;
  sequenceGapsDetectedTotal: number;
  redisPublishFailuresTotal: number;
  ballBroadcastLatencyMs: LatencyHistogramSnapshot;
  chatModerationTotal: {
    approved: number;
    rejected: number;
    unavailable: number;
  };
  aiProviderLatencyMs: Record<string, LatencyHistogramSnapshot>;
}

const MAX_LATENCY_SAMPLES = 2000;

class RollingHistogram {
  private readonly samples: number[] = [];
  private writeIndex = 0;

  record(ms: number): void {
    const clamped = Math.max(0, Math.round(ms));
    if (this.samples.length < MAX_LATENCY_SAMPLES) {
      this.samples.push(clamped);
    } else {
      this.samples[this.writeIndex] = clamped;
      this.writeIndex = (this.writeIndex + 1) % MAX_LATENCY_SAMPLES;
    }
  }

  snapshot(): LatencyHistogramSnapshot {
    const count = this.samples.length;
    if (count === 0) {
      return { count: 0, p50: 0, p95: 0, p99: 0, max: 0 };
    }
    const sorted = [...this.samples].sort((a, b) => a - b);
    const percentile = (p: number): number => {
      const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
      return sorted[Math.max(0, idx)] ?? 0;
    };
    return {
      count,
      p50: percentile(50),
      p95: percentile(95),
      p99: percentile(99),
      max: sorted[sorted.length - 1] ?? 0,
    };
  }
}

@Injectable()
export class RealtimeMetricsService {
  private wsActiveConnections = 0;
  private readonly connectionsByMatch = new Map<string, number>();
  private readonly disconnectionsByReason = new Map<string, number>();
  private wsReplayRequestsTotal = 0;
  private wsReplayedEventsTotal = 0;
  private sequenceGapsDetectedTotal = 0;
  private redisPublishFailuresTotal = 0;
  private readonly ballBroadcastLatency = new RollingHistogram();
  private readonly aiLatencyByTask = new Map<string, RollingHistogram>();
  private readonly chatModeration = {
    approved: 0,
    rejected: 0,
    unavailable: 0,
  };

  incrementConnections(matchSlug?: string): void {
    this.wsActiveConnections += 1;
    if (matchSlug) {
      this.connectionsByMatch.set(matchSlug, (this.connectionsByMatch.get(matchSlug) ?? 0) + 1);
    }
  }

  decrementConnections(matchSlug?: string, reason = 'normal'): void {
    this.wsActiveConnections = Math.max(0, this.wsActiveConnections - 1);
    if (matchSlug) {
      const next = Math.max(0, (this.connectionsByMatch.get(matchSlug) ?? 1) - 1);
      if (next === 0) {
        this.connectionsByMatch.delete(matchSlug);
      } else {
        this.connectionsByMatch.set(matchSlug, next);
      }
    }
    this.disconnectionsByReason.set(
      reason,
      (this.disconnectionsByReason.get(reason) ?? 0) + 1,
    );
  }

  recordReplay(replayedCount: number): void {
    this.wsReplayRequestsTotal += 1;
    this.wsReplayedEventsTotal += replayedCount;
  }

  recordSequenceGap(count = 1): void {
    this.sequenceGapsDetectedTotal += count;
  }

  recordRedisPublishFailure(): void {
    this.redisPublishFailuresTotal += 1;
  }

  recordBallBroadcastLatency(latencyMs: number): void {
    this.ballBroadcastLatency.record(latencyMs);
  }

  recordChatModeration(outcome: 'approved' | 'rejected' | 'unavailable'): void {
    this.chatModeration[outcome] += 1;
  }

  recordAiLatency(task: string, latencyMs: number): void {
    let hist = this.aiLatencyByTask.get(task);
    if (!hist) {
      hist = new RollingHistogram();
      this.aiLatencyByTask.set(task, hist);
    }
    hist.record(latencyMs);
  }

  getSnapshot(): RealtimeMetricsSnapshot {
    const aiLatencySnapshot: Record<string, LatencyHistogramSnapshot> = {};
    for (const [task, hist] of this.aiLatencyByTask.entries()) {
      aiLatencySnapshot[task] = hist.snapshot();
    }

    return {
      wsActiveConnections: this.wsActiveConnections,
      wsActiveConnectionsByMatch: Object.fromEntries(this.connectionsByMatch.entries()),
      wsDisconnectionsTotal: Object.fromEntries(this.disconnectionsByReason.entries()),
      wsReplayRequestsTotal: this.wsReplayRequestsTotal,
      wsReplayedEventsTotal: this.wsReplayedEventsTotal,
      sequenceGapsDetectedTotal: this.sequenceGapsDetectedTotal,
      redisPublishFailuresTotal: this.redisPublishFailuresTotal,
      ballBroadcastLatencyMs: this.ballBroadcastLatency.snapshot(),
      chatModerationTotal: { ...this.chatModeration },
      aiProviderLatencyMs: aiLatencySnapshot,
    };
  }
}
