'use client';

import { cn } from '../../components/ui/primitives';
import type { BallFeedItemDto } from '../../lib/api-client';

function formatBallTile(ball: BallFeedItemDto): { label: string; style: string } {
  if (ball.wicket) {
    return { label: 'W', style: 'bg-wicket text-white border-wicket' };
  }
  if (ball.extraType === 'WIDE') {
    return {
      label: ball.runs > 1 ? `${ball.runs}Wd` : 'Wd',
      style: 'bg-extra text-white border-extra',
    };
  }
  if (ball.extraType === 'NO_BALL') {
    return {
      label: ball.runs > 1 ? `${ball.runs}Nb` : 'Nb',
      style: 'bg-extra text-white border-extra',
    };
  }
  if (ball.batterRuns === 6) {
    return { label: '6', style: 'bg-pavilion text-white border-pavilion' };
  }
  if (ball.batterRuns === 4) {
    return { label: '4', style: 'bg-boundary text-white border-boundary' };
  }
  if (ball.extraType === 'BYE' || ball.extraType === 'LEG_BYE') {
    const prefix = ball.extraType === 'BYE' ? 'b' : 'lb';
    return {
      label: `${ball.extras}${prefix}`,
      style: 'bg-recessed text-ink border-rule',
    };
  }
  return {
    label: String(ball.runs),
    style:
      ball.runs === 0
        ? 'bg-paper text-inkMuted border-rule'
        : 'bg-recessed text-ink border-rule',
  };
}

export function CurrentOverStrip({
  overNumber,
  deliveries,
}: {
  overNumber: number;
  deliveries: BallFeedItemDto[];
}) {
  const legalBowled = deliveries.filter((d) => d.isLegal).length;
  const remainingLegalSlots = Math.max(0, 6 - legalBowled);

  return (
    <div className="mt-2 flex flex-wrap items-center gap-2 border-t border-rule pt-2">
      <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-inkMuted">
        OV {overNumber}
      </span>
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
                'tile-snap-in telemetry-num inline-flex h-[26px] min-w-[26px] items-center justify-center rounded-sm border px-1.5 font-mono text-xs font-semibold leading-none',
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
            className="inline-flex h-[26px] w-[26px] items-center justify-center rounded-sm border border-rule bg-paper font-mono text-xs text-inkMuted/50"
          >
            ·
          </span>
        ))}
      </div>
    </div>
  );
}
