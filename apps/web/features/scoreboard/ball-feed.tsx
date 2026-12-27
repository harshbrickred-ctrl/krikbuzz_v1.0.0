'use client';

import { memo, useMemo } from 'react';
import { EmptyState, Skeleton, cn } from '../../components/ui/primitives';
import type { BallFeedItemDto } from '../../lib/api-client';
import {
  battingCodeForInnings,
  buildBallScoreLookup,
} from '../../lib/commentary-score';
import { formatDeliveryOverBall } from '../../lib/format-delivery';

function outcomeStamp(ball: BallFeedItemDto): {
  label: string;
  style: string;
  flashClass: string;
} {
  if (ball.wicket) {
    return {
      label: 'W',
      style: 'bg-wicket text-onAccent border-wicket',
      flashClass: 'row-flash-wicket',
    };
  }
  if (ball.extraType === 'WIDE') {
    return {
      label: ball.runs > 1 ? `${ball.runs}Wd` : 'Wd',
      style: 'bg-infoSoft text-infoInk border-infoBorder',
      flashClass: 'row-flash-neutral',
    };
  }
  if (ball.extraType === 'NO_BALL') {
    return {
      label: ball.runs > 1 ? `${ball.runs}Nb` : 'Nb',
      style: 'bg-infoSoft text-infoInk border-infoBorder',
      flashClass: 'row-flash-neutral',
    };
  }
  if (ball.batterRuns === 6) {
    return {
      label: '6',
      style: 'bg-six text-onAccent border-six',
      flashClass: 'row-flash-six',
    };
  }
  if (ball.batterRuns === 4) {
    return {
      label: '4',
      style: 'bg-boundary text-onAccent border-boundary',
      flashClass: 'row-flash-four',
    };
  }
  return {
    label: ball.runs === 0 ? '•' : String(ball.runs),
    style:
      ball.runs === 0
        ? 'bg-recessed text-inkMuted border-rule'
        : 'bg-infoSoft text-infoInk border-infoBorder',
    flashClass: 'row-flash-neutral',
  };
}

const BallRow = memo(function BallRow({
  ball,
  newest,
  battingCode,
  scoreLabel,
  oversLabel,
}: {
  ball: BallFeedItemDto;
  newest: boolean;
  battingCode: string;
  scoreLabel: string;
  oversLabel: string;
}) {
  const stamp = outcomeStamp(ball);
  const commentaryText = ball.commentary?.text;
  const commentaryPending = !commentaryText || ball.commentary?.status === 'PENDING';

  return (
    <article
      className={cn(
        'grid grid-cols-[auto_auto_minmax(0,1fr)_auto] items-start gap-2 border-b border-rule px-3 py-3 last:border-b-0 sm:gap-3.5 sm:px-4',
        newest && 'bg-recessed/70',
        stamp.flashClass,
      )}
    >
      <span className="telemetry-num pt-1 font-mono text-xs font-semibold text-inkMuted">
        {formatDeliveryOverBall(ball.over, ball.ball)}
      </span>
      <span
        className={cn(
          'inline-flex h-6 min-w-[28px] items-center justify-center rounded-sm border px-1.5 text-xs font-bold leading-none',
          stamp.style,
        )}
      >
        {stamp.label}
      </span>

      <div className="min-w-0">
        <p className="text-xs text-inkMuted">
          {ball.bowler.name} to{' '}
          <strong className="font-semibold text-ink">{ball.striker.name}</strong>
        </p>
        <div className="mt-1 min-h-[1.5rem]">
          {commentaryPending ? (
            <div className="space-y-1.5 pt-0.5" aria-label="Generating AI commentary">
              <Skeleton className="h-3.5 w-11/12" />
              <Skeleton className="h-3.5 w-2/3" />
            </div>
          ) : (
            <p className="commentary-fade-in text-sm leading-relaxed text-ink">
              {commentaryText}
            </p>
          )}
        </div>
      </div>

      <div className="telemetry-num shrink-0 pt-0.5 text-right font-mono text-[11px] text-inkMuted">
        <p className="font-semibold text-ink">
          {battingCode} {scoreLabel}
        </p>
        <p>{oversLabel} Ov</p>
      </div>
    </article>
  );
});

export function BallFeed({
  balls,
  loading,
  currentInnings,
  battingTeamCode,
  homeCode,
  awayCode,
}: {
  balls: BallFeedItemDto[];
  loading: boolean;
  currentInnings: number;
  battingTeamCode?: string;
  homeCode: string;
  awayCode: string;
}) {
  const scores = useMemo(() => buildBallScoreLookup(balls), [balls]);
  const newestSeq = balls[0]?.seq ?? null;

  if (loading) {
    return (
      <div className="divide-y divide-rule">
        {[1, 2, 3, 4].map((key) => (
          <div key={key} className="flex gap-3.5 px-4 py-3.5">
            <Skeleton className="h-11 w-11 shrink-0" />
            <div className="flex-1 space-y-2">
              <Skeleton className="h-3.5 w-44" />
              <Skeleton className="h-4 w-full" />
            </div>
          </div>
        ))}
      </div>
    );
  }

  if (balls.length === 0) {
    return (
      <EmptyState
        kicker="Pre-Match"
        title="Match hasn't started yet — waiting for first delivery"
        description="Live ball-by-ball commentary will stream here automatically once the match begins."
      />
    );
  }

  return (
    <div className="max-h-[70vh] overflow-y-auto scrollbar-thin">
      {balls.map((ball) => {
        const score = scores.get(ball.seq);
        return (
          <BallRow
            key={ball.seq}
            ball={ball}
            newest={ball.seq === newestSeq}
            battingCode={battingCodeForInnings(
              ball.innings,
              currentInnings,
              battingTeamCode,
              homeCode,
              awayCode,
            )}
            scoreLabel={score ? `${score.runs}/${score.wickets}` : '—'}
            oversLabel={score?.oversDisplay ?? '0.0'}
          />
        );
      })}
    </div>
  );
}
