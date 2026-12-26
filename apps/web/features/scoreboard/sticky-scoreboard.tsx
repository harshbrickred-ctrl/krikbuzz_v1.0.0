'use client';

import { Bell, BellRing, Radio, WifiOff } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { WsConnectionStatus } from '../../components/NetworkStatusBanner';
import { cn } from '../../components/ui/primitives';
import type { BallFeedItemDto, CreasePlayerDto, MatchDetailDto } from '../../lib/api-client';
import { CurrentOverStrip } from './current-over-strip';

function ConnectionPill({ status }: { status: WsConnectionStatus }) {
  if (status === 'LIVE') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-successSoft px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-successInk">
        <span className="h-1.5 w-1.5 rounded-full bg-pavilionLive" aria-hidden="true" />
        LIVE
      </span>
    );
  }
  if (status === 'REPLAYING' || status === 'CONNECTING' || status === 'HYDRATING') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-warningSoft px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-warningInk">
        <Radio strokeWidth={1.5} className="h-3 w-3" aria-hidden="true" />
        SYNCING
      </span>
    );
  }
  if (status === 'RECONNECTING') {
    return (
      <span className="inline-flex items-center rounded-full bg-warningSoft px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-warningInk">
        RECONNECTING
      </span>
    );
  }
  if (status === 'OFFLINE') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-dangerSoft px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-dangerInk">
        <WifiOff strokeWidth={1.5} className="h-3 w-3" aria-hidden="true" />
        OFFLINE
      </span>
    );
  }
  return (
    <span className="inline-flex items-center rounded-full bg-recessed px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-inkMuted">
      SNAPSHOT
    </span>
  );
}

function CreaseRow({
  player,
  onStrike,
}: {
  player: CreasePlayerDto;
  onStrike: boolean;
}) {
  return (
    <div className="flex min-w-0 items-baseline gap-2">
      <span className={cn('truncate text-sm', onStrike ? 'font-semibold text-ink' : 'text-inkMuted')}>
        {player.name}
        {onStrike ? '*' : ''}
      </span>
      <span className="telemetry-num shrink-0 font-mono text-sm text-ink">
        {player.runs ?? 0}
        <span className="text-inkMuted"> ({player.ballsFaced ?? 0})</span>
      </span>
    </div>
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
  const hasStarted = Boolean(sb) && match.status !== 'SCHEDULED';
  const showChasePrompt =
    match.currentInnings === 2 &&
    match.status !== 'COMPLETED' &&
    remainingRuns !== null &&
    remainingRuns > 0 &&
    remainingBalls !== null;
  const inningsLabel =
    match.status === 'INNINGS_BREAK'
      ? 'Innings break'
      : match.status === 'COMPLETED'
        ? 'Final'
        : `Innings ${match.currentInnings}`;

  return (
    <section
      aria-label="Live Scoreboard"
      className="sticky top-[49px] z-30 rounded-lg border border-rule bg-panel px-3.5 py-3 text-ink shadow-sm sm:px-5 sm:py-4"
    >
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {announcement}
      </div>

      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="truncate font-display text-sm font-semibold tracking-tight text-ink sm:text-base">
            {match.title}
          </h1>
          <p className="mt-0.5 truncate text-[11px] text-inkMuted">
            {match.format} · {inningsLabel} · {match.venue}
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {wicketNotifySupported && (
            <button
              type="button"
              onClick={onToggleWicketNotify}
              aria-pressed={wicketNotifyEnabled}
              aria-label="Toggle wicket browser notifications"
              className={cn(
                'inline-flex h-8 w-8 items-center justify-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pavilion',
                wicketNotifyEnabled
                  ? 'bg-pavilion text-white'
                  : 'text-inkMuted hover:bg-recessed hover:text-ink',
              )}
            >
              {wicketNotifyEnabled ? (
                <BellRing strokeWidth={1.5} className="h-[15px] w-[15px]" aria-hidden="true" />
              ) : (
                <Bell strokeWidth={1.5} className="h-[15px] w-[15px]" aria-hidden="true" />
              )}
            </button>
          )}
          <ConnectionPill status={status} />
        </div>
      </div>

      {hasStarted ? (
        <>
          <div className="mt-3 flex items-end justify-between gap-4">
            <div className="min-w-0">
              <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-inkMuted">
                {battingCode}
              </p>
              <div className="telemetry-num mt-1 flex items-baseline gap-2">
                <span
                  key={flashKey}
                  className={cn(
                    'font-display text-5xl font-bold leading-none tracking-tight text-ink sm:text-[52px]',
                    flashKey > 0 && 'score-flash',
                  )}
                >
                  {sb!.runs}/{sb!.wickets}
                </span>
                <span className="font-mono text-sm text-inkMuted">{sb!.oversDisplay} ov</span>
              </div>
            </div>

            <div className="telemetry-num shrink-0 text-right font-mono text-xs">
              <p className="text-inkMuted">
                CRR <span className="font-semibold text-ink">{sb!.crr.toFixed(2)}</span>
              </p>
              {match.status !== 'COMPLETED' && sb!.targetRuns ? (
                <p className="mt-1 text-extra">
                  Target <span className="font-semibold">{sb!.targetRuns}</span>
                  {rrr !== null ? (
                    <span className="text-inkMuted">
                      {' '}
                      · RRR <span className="font-semibold text-ink">{rrr.toFixed(2)}</span>
                    </span>
                  ) : null}
                </p>
              ) : null}
            </div>
          </div>

          {match.status === 'COMPLETED' && match.resultText ? (
            <p className="mt-2 text-sm font-semibold text-pavilion">{match.resultText}</p>
          ) : null}

          {match.activePlayers && (match.activePlayers.striker || match.activePlayers.nonStriker) ? (
            <div className="mt-3 flex items-start justify-between gap-4 border-t border-rule pt-3">
              <div className="min-w-0 space-y-1.5">
                {match.activePlayers.striker ? (
                  <CreaseRow player={match.activePlayers.striker} onStrike />
                ) : null}
                {match.activePlayers.nonStriker ? (
                  <CreaseRow player={match.activePlayers.nonStriker} onStrike={false} />
                ) : null}
                {match.partnership ? (
                  <p className="pt-0.5 font-mono text-[11px] text-inkMuted">
                    Partnership {match.partnership.runs} ({match.partnership.balls})
                  </p>
                ) : null}
              </div>
              {match.activePlayers.bowler ? (
                <div className="max-w-[9.5rem] text-right sm:max-w-[12rem]">
                  <p className="text-[11px] text-inkMuted">Bowling</p>
                  <p className="truncate text-sm font-medium text-ink">
                    {match.activePlayers.bowler.name}
                  </p>
                </div>
              ) : null}
            </div>
          ) : null}

          {showChasePrompt ? (
            <p className="mt-3 text-sm font-semibold text-ink">
              {battingTeamName} need {remainingRuns} run{remainingRuns === 1 ? '' : 's'} in{' '}
              {remainingBalls} ball{remainingBalls === 1 ? '' : 's'}
            </p>
          ) : null}

          {match.status !== 'COMPLETED' ? (
            <CurrentOverStrip overNumber={currentOverNumber} deliveries={currentOverDeliveries} />
          ) : null}
        </>
      ) : (
        <p className="mt-4 text-sm text-inkMuted">Match hasn't started yet</p>
      )}
    </section>
  );
}
