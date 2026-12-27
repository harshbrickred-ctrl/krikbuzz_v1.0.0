'use client';

import { cn } from '../../components/ui/primitives';
import type { BallFeedItemDto } from '../../lib/api-client';

function formatBallTile(ball: BallFeedItemDto): { label: string; style: string } {
  if (ball.wicket) {
    return { label: 'W', style: 'bg-wicket text-onAccent border-wicket' };
  }
  if (ball.extraType === 'WIDE') {
    return {
      label: ball.runs > 1 ? `${ball.runs}Wd` : 'Wd',
      style: 'bg-infoSoft text-infoInk border-infoBorder',
    };
  }
  if (ball.extraType === 'NO_BALL') {
    return {
      label: ball.runs > 1 ? `${ball.runs}Nb` : 'Nb',
      style: 'bg-infoSoft text-infoInk border-infoBorder',
    };
  }
  if (ball.batterRuns === 6) {
    return { label: '6', style: 'bg-six text-onAccent border-six' };
  }
  if (ball.batterRuns === 4) {
    return { label: '4', style: 'bg-boundary text-onAccent border-boundary' };
  }
  if (ball.extraType === 'BYE' || ball.extraType === 'LEG_BYE') {
    const prefix = ball.extraType === 'BYE' ? 'b' : 'lb';
    return {
      label: `${ball.extras}${prefix}`,
      style: 'bg-infoSoft text-infoInk border-infoBorder',
    };
  }
  return {
    label: String(ball.runs),
    style:
      ball.runs === 0
        ? 'bg-paper text-inkMuted border-rule'
        : 'bg-infoSoft text-infoInk border-infoBorder',
  };
}

export function CurrentOverStrip({
  overNumber,
  deliveries,
  embedded = false,
}: {
  overNumber: number;
  deliveries: BallFeedItemDto[];
  embedded?: boolean;
}) {
  const legalBowled = deliveries.filter((d) => d.isLegal).length;
  const remainingLegalSlots = Math.max(0, 6 - legalBowled);

  return (
    <div
      className={cn(
        'flex flex-wrap items-center gap-2',
        embedded ? '' : 'mt-3 border-t border-rule pt-3',
      )}
    >
      {!embedded ? <span className="text-[11px] text-inkMuted">This over</span> : null}
      <div
        className="flex flex-wrap items-center gap-1"
        aria-label={`Over ${overNumber} deliveries`}
      >
        {deliveries.map((ball) => {
          const tile = formatBallTile(ball);
          return (
            <span
              key={ball.seq}
              className={cn(
                'tile-snap-in telemetry-num inline-flex h-6 min-w-6 items-center justify-center rounded-sm border px-1.5 font-mono text-[11px] font-semibold leading-none',
                tile.style,
              )}
            >
              {tile.label}
            </span>
          );
        })}

        {Array.from({ length: remainingLegalSlots }).map((_, idx) => (
          <span
            key={`empty-${idx}`}
            aria-hidden="true"
            className="inline-flex h-6 w-6 items-center justify-center rounded-sm border border-rule/80 bg-paper"
          />
        ))}
      </div>
    </div>
  );
}
