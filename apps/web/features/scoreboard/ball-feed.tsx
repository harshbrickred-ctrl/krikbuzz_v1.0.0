'use client';

import { memo } from 'react';
import { EmptyState, Skeleton, cn } from '../../components/ui/primitives';
import type { BallFeedItemDto } from '../../lib/api-client';
import { formatDeliveryOverBall } from '../../lib/format-delivery';

function outcomeStamp(ball: BallFeedItemDto): {
  label: string;
  style: string;
  flashClass: string;
} {
  if (ball.wicket) {
    return {
      label: 'W',
      style: 'bg-wicket text-white border-wicket',
      flashClass: 'row-flash-wicket',
    };
  }
  if (ball.extraType === 'WIDE') {
    return {
      label: `${ball.runs}Wd`,
      style: 'bg-extra text-white border-extra',
      flashClass: 'row-flash-neutral',
    };
  }
  if (ball.extraType === 'NO_BALL') {
    return {
      label: `${ball.runs}Nb`,
      style: 'bg-extra text-white border-extra',
      flashClass: 'row-flash-neutral',
    };
  }
  if (ball.batterRuns === 6) {
    return {
      label: '6',
      style: 'bg-pavilion text-white border-pavilion',
      flashClass: 'row-flash-six',
    };
  }
  if (ball.batterRuns === 4) {
    return {
      label: '4',
      style: 'bg-boundary text-white border-boundary',
      flashClass: 'row-flash-four',
    };
  }
  return {
    label: String(ball.runs),
    style:
      ball.runs === 0
        ? 'bg-recessed text-inkMuted border-rule'
        : 'bg-panel text-ink border-ink/30',
    flashClass: 'row-flash-neutral',
  };
}

const BallRow = memo(function BallRow({ ball }: { ball: BallFeedItemDto }) {
  const stamp = outcomeStamp(ball);
  const commentaryText = ball.commentary?.text;
  const commentaryPending = !commentaryText || ball.commentary?.status === 'PENDING';

  return (
    <article
      className={cn(
        'flex gap-3.5 border-b border-rule px-4 py-3 last:border-b-0',
        stamp.flashClass,
      )}
    >
      <div className="telemetry-num flex w-12 shrink-0 flex-col items-center gap-1.5 pt-0.5 font-mono">
        <span className="text-xs font-semibold text-inkMuted">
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
      </div>

      <div className="min-w-0 flex-1">
        <p className="text-xs text-inkMuted">
          {ball.bowler.name} to{' '}
          <strong className="font-semibold text-ink">{ball.striker.name}</strong>
          <span className="ml-2 text-[11px]">Innings {ball.innings}</span>
        </p>

        <div className="mt-1 min-h-[2.25rem]">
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
    </article>
  );
});

export function BallFeed({
  balls,
  loading,
}: {
  balls: BallFeedItemDto[];
  loading: boolean;
}) {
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
    <div>
      {balls.map((ball) => (
        <BallRow key={ball.seq} ball={ball} />
      ))}
    </div>
  );
}
