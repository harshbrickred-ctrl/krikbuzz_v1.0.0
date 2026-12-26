'use client';

import { Bell, BellRing, Radio, WifiOff } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { WsConnectionStatus } from '../../components/NetworkStatusBanner';
import { cn } from '../../components/ui/primitives';
import type { BallFeedItemDto, MatchDetailDto } from '../../lib/api-client';
import { CurrentOverStrip } from './current-over-strip';

function ConnectionPill({ status }: { status: WsConnectionStatus }) {
  if (status === 'LIVE') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded border border-successBorder bg-successSoft px-2 py-0.5 font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-successInk">
        <span className="h-1.5 w-1.5 rounded-full bg-pavilionLive" aria-hidden="true" />
        LIVE
      </span>
    );
  }
  if (status === 'REPLAYING' || status === 'CONNECTING' || status === 'HYDRATING') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded border border-warningBorder bg-warningSoft px-2 py-0.5 font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-warningInk">
        <Radio strokeWidth={1.5} className="h-3.5 w-3.5" aria-hidden="true" />
        SYNCING
      </span>
    );
  }
  if (status === 'RECONNECTING') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded border border-warningBorder bg-warningSoft px-2 py-0.5 font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-warningInk">
        RECONNECTING
      </span>
    );
  }
  if (status === 'OFFLINE') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded border border-dangerBorder bg-dangerSoft px-2 py-0.5 font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-dangerInk">
        <WifiOff strokeWidth={1.5} className="h-3.5 w-3.5" aria-hidden="true" />
        OFFLINE
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 rounded border border-rule bg-recessed px-2 py-0.5 font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-inkMuted">
      SNAPSHOT
    </span>
  );
}

export function StickyScoreboard({
  match,
  status,
  currentOverNumber,
  currentOverDeliveries,
  latestBall,
  announcement,
  wicketNotifySupported,
  wicketNotifyEnabled,
  onToggleWicketNotify,
}: {
  match: MatchDetailDto;
  status: WsConnectionStatus;
  currentOverNumber: number;
  currentOverDeliveries: BallFeedItemDto[];
  latestBall?: BallFeedItemDto | null;
  announcement: string;
  wicketNotifySupported: boolean;
  wicketNotifyEnabled: boolean;
  onToggleWicketNotify: () => void;
}) {
  const sb = match.scoreboard;
  const remainingRuns =
    sb?.targetRuns && sb.targetRuns > 0 ? Math.max(0, sb.targetRuns - sb.runs) : null;
  const remainingBalls = sb ? Math.max(0, 120 - sb.legalBalls) : null;
  const rrr =
    remainingRuns !== null && remainingBalls && remainingBalls > 0
      ? Number(((remainingRuns * 6) / remainingBalls).toFixed(2))
      : null;

  const prevSeqRef = useRef<number | null>(latestBall?.seq ?? null);
  const [flashKey, setFlashKey] = useState(0);

  useEffect(() => {
    const seq = latestBall?.seq ?? null;
    if (seq === null) return;
    if (prevSeqRef.current !== null && seq > prevSeqRef.current) {
      setFlashKey((k) => k + 1);
    }
    prevSeqRef.current = seq;
  }, [latestBall?.seq]);

  const battingCode = sb?.battingTeamCode ?? match.homeTeam.code;
  const battingTeamName =
    match.homeTeam.code === battingCode
      ? match.homeTeam.name
      : match.awayTeam.code === battingCode
        ? match.awayTeam.name
        : battingCode;
  const showChasePrompt =
    match.currentInnings === 2 &&
    match.status !== 'COMPLETED' &&
    remainingRuns !== null &&
    remainingRuns > 0 &&
    remainingBalls !== null;

  return (
    <section
      aria-label="Live Scoreboard"
      className="sticky top-[49px] z-30 rounded-lg border border-rule bg-panel px-3.5 py-3 text-ink shadow-sm sm:px-5 sm:py-3.5"
    >
      {/* Screen-reader live score announcer */}
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {announcement}
      </div>

      {/* Top metadata & status bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rule pb-2">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
          <h1 className="truncate font-display text-base font-bold tracking-tight text-ink sm:text-lg">
            {match.title}
          </h1>
          <span className="truncate font-mono text-[11px] uppercase tracking-[0.08em] text-inkMuted">
            {match.format} · INN {match.currentInnings} · {match.venue}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {wicketNotifySupported && (
            <button
              type="button"
              onClick={onToggleWicketNotify}
              aria-pressed={wicketNotifyEnabled}
              aria-label="Toggle wicket browser notifications"
              className={cn(
                'inline-flex items-center gap-1.5 rounded border px-2 py-1 text-[11px] font-semibold transition-colors active:translate-y-[1px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pavilion',
                wicketNotifyEnabled
                  ? 'border-pavilion bg-pavilion text-white'
                  : 'border-rule bg-panel text-inkMuted hover:bg-recessed hover:text-ink',
              )}
            >
              {wicketNotifyEnabled ? (
                <BellRing strokeWidth={1.5} className="h-[15px] w-[15px]" aria-hidden="true" />
              ) : (
                <Bell strokeWidth={1.5} className="h-[15px] w-[15px]" aria-hidden="true" />
              )}
              <span className="hidden sm:inline">
                {wicketNotifyEnabled ? 'Alerts On' : 'Wicket Alerts'}
              </span>
            </button>
          )}
          <ConnectionPill status={status} />
        </div>
      </div>

      {/* Primary Scoreboard Row */}
      <div className="mt-2.5 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2">
        <div className="telemetry-num flex items-baseline gap-2.5">
          <span className="font-display text-xl font-bold uppercase tracking-[0.06em] text-inkMuted sm:text-2xl">
            {battingCode}
          </span>
          <span
            key={flashKey}
            className={cn(
              'font-display text-4xl font-bold leading-none tracking-tight text-ink sm:text-[42px]',
              flashKey > 0 && 'score-flash',
            )}
          >
            {sb ? `${sb.runs}/${sb.wickets}` : '0/0'}
          </span>
          <span className="font-mono text-xs font-semibold text-inkMuted sm:text-sm">
            ({sb?.oversDisplay ?? '0.0'} ov)
          </span>
        </div>

        {/* Tabular telemetry columns */}
        <div className="telemetry-num flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-xs">
          <span className="text-inkMuted">
            CRR <strong className="font-semibold text-ink">{(sb?.crr ?? 0).toFixed(2)}</strong>
          </span>
          {sb?.targetRuns && (
            <span className="text-extra">
              TGT <strong className="font-semibold">{sb.targetRuns}</strong>
              {rrr !== null ? ` · RRR ${rrr.toFixed(2)}` : ''}
            </span>
          )}
          {match.resultText && (
            <span className="font-sans text-xs font-semibold text-pavilion">
              {match.resultText}
            </span>
          )}
        </div>
      </div>

      {/* Active Batters & Bowler tight tabular strip */}
      {match.activePlayers && (
        <div className="mt-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t border-rule pt-2 text-xs">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            {match.activePlayers.striker && (
              <span className="font-medium text-ink">
                <span className="mr-1 font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-pavilion">
                  BAT
                </span>
                {match.activePlayers.striker.name}*{' '}
                <span className="telemetry-num font-mono text-inkMuted">
                  {match.activePlayers.striker.runs ?? 0}({match.activePlayers.striker.ballsFaced ?? 0})
                </span>
              </span>
            )}
            {match.activePlayers.nonStriker && (
              <span className="text-inkMuted">
                {match.activePlayers.nonStriker.name}{' '}
                <span className="telemetry-num font-mono">
                  {match.activePlayers.nonStriker.runs ?? 0}({match.activePlayers.nonStriker.ballsFaced ?? 0})
                </span>
              </span>
            )}
            {match.partnership && (
              <span className="font-mono text-inkMuted">
                Partnership {match.partnership.runs}({match.partnership.balls})
              </span>
            )}
          </div>
          {match.activePlayers.bowler && (
            <span className="text-inkMuted">
              <span className="mr-1.5 font-mono text-[10px] uppercase tracking-[0.08em]">
                BOWL
              </span>
              <strong className="font-medium text-ink">{match.activePlayers.bowler.name}</strong>
            </span>
          )}
        </div>
      )}

      {showChasePrompt && (
        <p className="mt-2 border-t border-rule pt-2 text-xs font-semibold text-ink">
          {battingTeamName} need {remainingRuns} run{remainingRuns === 1 ? '' : 's'} in{' '}
          {remainingBalls} ball{remainingBalls === 1 ? '' : 's'}
        </p>
      )}

      <CurrentOverStrip overNumber={currentOverNumber} deliveries={currentOverDeliveries} />
    </section>
  );
}
