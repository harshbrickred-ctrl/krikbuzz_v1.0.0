'use client';

import { Bell, BellRing, Camera, Radio, WifiOff } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { WsConnectionStatus } from '../../components/NetworkStatusBanner';
import { cn } from '../../components/ui/primitives';
import type {
  BallFeedItemDto,
  CreasePlayerDto,
  MatchDetailDto,
  ScorecardBowlerDto,
} from '../../lib/api-client';
import { requiredRunRate } from '../../lib/match-insights';
import { CurrentOverStrip } from './current-over-strip';

function ConnectionPill({
  status,
  matchStatus,
}: {
  status: WsConnectionStatus;
  matchStatus: MatchDetailDto['status'];
}) {
  if (matchStatus === 'COMPLETED') {
    return (
      <span className="inline-flex items-center rounded-full bg-recessed px-2.5 py-1 font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-inkMuted">
        Final
      </span>
    );
  }
  if (status === 'LIVE') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-action px-2.5 py-1 font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-onAccent">
        <span className="h-1.5 w-1.5 rounded-full bg-onAccent" aria-hidden="true" />
        LIVE
      </span>
    );
  }
  if (status === 'REPLAYING' || status === 'CONNECTING' || status === 'HYDRATING') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-warningSoft px-2.5 py-1 font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-warningInk">
        <Radio strokeWidth={1.5} className="h-3 w-3" aria-hidden="true" />
        SYNCING
      </span>
    );
  }
  if (status === 'RECONNECTING') {
    return (
      <span className="inline-flex items-center rounded-full bg-warningSoft px-2.5 py-1 font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-warningInk">
        RECONNECTING
      </span>
    );
  }
  if (status === 'OFFLINE') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-dangerSoft px-2.5 py-1 font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-dangerInk">
        <WifiOff strokeWidth={1.5} className="h-3 w-3" aria-hidden="true" />
        OFFLINE
      </span>
    );
  }
  return (
    <span className="inline-flex items-center rounded-full bg-recessed px-2.5 py-1 font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-inkMuted">
      SNAPSHOT
    </span>
  );
}

function snapshotLabel(status: WsConnectionStatus): string {
  if (status === 'LIVE') return 'Live';
  if (status === 'OFFLINE') return 'Offline';
  if (status === 'RECONNECTING') return 'Reconnect';
  if (status === 'GUEST') return 'Snapshot';
  return 'Snapshot';
}

function CreaseRow({
  player,
  onStrike,
}: {
  player: CreasePlayerDto;
  onStrike: boolean;
}) {
  return (
    <div className="flex min-w-0 items-baseline justify-between gap-2">
      <span className={cn('truncate text-sm', onStrike ? 'font-semibold text-ink' : 'text-inkMuted')}>
        {player.name}
        {onStrike ? (
          <span className="ml-0.5 text-pavilion" aria-label="on strike">
            *
          </span>
        ) : null}
      </span>
      <span className="telemetry-num shrink-0 font-mono text-sm text-ink">
        {player.runs ?? 0}
        <span className="text-inkMuted"> ({player.ballsFaced ?? 0})</span>
      </span>
    </div>
  );
}

function inningsLabel(match: MatchDetailDto): string {
  if (match.status === 'INNINGS_BREAK') return 'Innings break';
  if (match.status === 'COMPLETED') return 'Final';
  return match.currentInnings === 2 ? '2nd Innings' : '1st Innings';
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
  currentBowlerFigures,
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
  currentBowlerFigures?: ScorecardBowlerDto | null;
}) {
  const sb = match.scoreboard;
  const remainingRuns =
    sb?.targetRuns && sb.targetRuns > 0 ? Math.max(0, sb.targetRuns - sb.runs) : null;
  const remainingBalls = sb ? Math.max(0, 120 - sb.legalBalls) : null;
  const rrr = sb ? requiredRunRate(sb.targetRuns, sb.runs, sb.legalBalls) : null;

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
  const bowlingCode =
    sb?.bowlingTeamCode ??
    (battingCode === match.homeTeam.code ? match.awayTeam.code : match.homeTeam.code);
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
  const showRrr = match.currentInnings === 2 && match.status !== 'COMPLETED' && rrr !== null;

  return (
    <section
      aria-label="Live Scoreboard"
      className="rounded-lg border border-rule bg-panel px-3.5 py-3 text-ink shadow-sm sm:px-5 sm:py-4"
    >
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {announcement}
      </div>

      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <h1 className="truncate font-display text-base font-semibold tracking-tight text-ink sm:text-lg">
              {match.title}
            </h1>
            <ConnectionPill status={status} matchStatus={match.status} />
          </div>
          <p className="mt-0.5 truncate text-[11px] text-inkMuted">
            {match.format} · {inningsLabel(match)} · {match.venue}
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
                'inline-flex h-8 w-8 items-center justify-center rounded-md border border-rule transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pavilion',
                wicketNotifyEnabled
                  ? 'border-action bg-action text-onAccent'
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
          <span
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-rule bg-panel px-2.5 text-xs font-medium text-inkMuted"
            title="Connection snapshot status"
          >
            <Camera strokeWidth={1.5} className="h-[15px] w-[15px]" aria-hidden="true" />
            {snapshotLabel(status)}
          </span>
        </div>
      </div>

      {hasStarted ? (
        <>
          <div className="mt-4 flex flex-wrap items-end gap-x-5 gap-y-3">
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-pavilion/15 font-mono text-[11px] font-bold text-pavilion">
                {battingCode}
              </span>
              <span className="font-display text-lg font-bold tracking-tight text-ink">
                {battingCode}
              </span>
            </div>

            <div className="telemetry-num flex items-baseline gap-2">
              <span
                key={flashKey}
                className={cn(
                  'font-display text-4xl font-bold leading-none tracking-tight text-pavilion sm:text-5xl',
                  flashKey > 0 && 'score-flash',
                )}
              >
                {sb!.runs}/{sb!.wickets}
              </span>
              <span className="font-mono text-sm text-inkMuted">{sb!.oversDisplay} Overs</span>
            </div>

            <div className="ml-auto flex items-end gap-5">
              <div className="text-right">
                <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-inkMuted">
                  CRR
                </p>
                <p className="telemetry-num font-display text-xl font-bold text-pavilion">
                  {sb!.crr.toFixed(2)}
                </p>
              </div>
              {showRrr ? (
                <div className="text-right">
                  <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-inkMuted">
                    RRR
                  </p>
                  <p className="telemetry-num font-display text-xl font-bold text-pavilion">
                    {rrr!.toFixed(2)}
                  </p>
                </div>
              ) : null}
            </div>
          </div>

          {match.status === 'COMPLETED' && match.resultText ? (
            <p className="mt-2 text-sm font-semibold text-pavilion">{match.resultText}</p>
          ) : null}

          {showChasePrompt ? (
            <p
              role="status"
              className="mt-3 rounded-md border border-action bg-selected px-3 py-2 text-sm font-semibold text-ink"
            >
              {battingTeamName} need {remainingRuns} run{remainingRuns === 1 ? '' : 's'} in{' '}
              {remainingBalls} ball{remainingBalls === 1 ? '' : 's'}
            </p>
          ) : null}

          {match.status !== 'COMPLETED' &&
          match.activePlayers &&
          (match.activePlayers.striker || match.activePlayers.nonStriker) ? (
            <div className="mt-4 grid gap-3 border-t border-rule pt-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="min-w-0 space-y-1.5">
                <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-inkMuted">
                  Batting ({battingCode})
                </p>
                {match.activePlayers.striker ? (
                  <CreaseRow player={match.activePlayers.striker} onStrike />
                ) : null}
                {match.activePlayers.nonStriker ? (
                  <CreaseRow player={match.activePlayers.nonStriker} onStrike={false} />
                ) : null}
              </div>

              <div>
                <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-inkMuted">
                  Partnership
                </p>
                <p className="telemetry-num mt-1 font-display text-lg font-bold text-pavilion">
                  {match.partnership
                    ? `${match.partnership.runs} (${match.partnership.balls})`
                    : '—'}
                </p>
              </div>

              <div className="min-w-0">
                <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-inkMuted">
                  Bowling ({bowlingCode})
                </p>
                {match.activePlayers.bowler ? (
                  <>
                    <p className="mt-1 truncate text-sm font-medium text-ink">
                      {match.activePlayers.bowler.name}
                    </p>
                    {currentBowlerFigures ? (
                      <p className="telemetry-num font-mono text-xs text-inkMuted">
                        {currentBowlerFigures.wickets}/{currentBowlerFigures.runsConceded} (
                        {currentBowlerFigures.oversDisplay})
                      </p>
                    ) : null}
                  </>
                ) : (
                  <p className="mt-1 text-sm text-inkMuted">—</p>
                )}
              </div>

              <div>
                <p className="mb-1.5 font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-inkMuted">
                  This over
                </p>
                <CurrentOverStrip
                  overNumber={currentOverNumber}
                  deliveries={currentOverDeliveries}
                  embedded
                />
              </div>
            </div>
          ) : match.status !== 'COMPLETED' ? (
            <div className="mt-4 border-t border-rule pt-3">
              <CurrentOverStrip
                overNumber={currentOverNumber}
                deliveries={currentOverDeliveries}
              />
            </div>
          ) : null}
        </>
      ) : (
        <p className="mt-4 text-sm text-inkMuted">Match hasn't started yet</p>
      )}
    </section>
  );
}
