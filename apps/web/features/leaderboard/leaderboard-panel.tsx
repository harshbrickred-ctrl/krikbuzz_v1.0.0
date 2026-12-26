'use client';

import type { LeaderboardEntryDto } from '@krikbuzz/shared-types';
import { Badge, cn } from '../../components/ui/primitives';

export function LeaderboardPanel({
  entries,
  currentUserId,
  lastScoredOver,
}: {
  entries: LeaderboardEntryDto[];
  currentUserId: string | null;
  lastScoredOver: {
    innings: number;
    over: number;
    actualRuns: number;
    actualBucket: string;
  } | null;
}) {
  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rule bg-recessed/60 px-4 py-2.5">
        <div>
          <h2 className="font-display text-base font-bold tracking-tight text-ink">
            Live Match Leaderboard
          </h2>
          <p className="text-[11px] text-inkMuted">
            Ranked by total points, exact picks, then earliest score
          </p>
        </div>
        {lastScoredOver && (
          <Badge tone="live">
            Ov {lastScoredOver.over}: {lastScoredOver.actualRuns} ({lastScoredOver.actualBucket})
          </Badge>
        )}
      </div>

      {entries.length === 0 ? (
        <div className="px-6 py-10 text-center">
          <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-inkMuted">
            Standings
          </p>
          <p className="mt-1 text-sm font-semibold text-ink">
            No predictions scored yet — predict the next over to join the leaderboard.
          </p>
        </div>
      ) : (
        <ul className="divide-y divide-rule">
          {entries.map((entry) => {
            const isMe = currentUserId !== null && entry.userId === currentUserId;
            return (
              <li
                key={entry.userId}
                className={cn(
                  'flex items-center justify-between gap-3 px-4 py-2.5 text-sm',
                  isMe
                    ? 'border-l-[3px] border-l-pavilion bg-recessed/70'
                    : 'border-l-[3px] border-l-transparent odd:bg-panel even:bg-zebra',
                )}
              >
                <div className="flex min-w-0 items-center gap-3">
                  <span
                    className={cn(
                      'telemetry-num inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-sm border font-mono text-xs font-bold',
                      entry.rank === 1
                        ? 'border-pavilion bg-pavilion text-white'
                        : 'border-rule bg-paper text-inkMuted',
                    )}
                  >
                    {entry.rank}
                  </span>
                  <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded border border-rule bg-paper font-mono text-[11px] font-semibold text-ink">
                    {entry.initials}
                  </span>
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-ink">
                      {entry.name}{' '}
                      {isMe && (
                        <span className="font-mono text-[11px] font-semibold text-pavilion">
                          (YOU)
                        </span>
                      )}
                    </p>
                    <p className="telemetry-num font-mono text-[11px] text-inkMuted">
                      {entry.exactPredictions} exact / {entry.totalPredictions} scored
                    </p>
                  </div>
                </div>
                <span className="telemetry-num shrink-0 font-mono text-sm font-bold text-ink">
                  {entry.totalPoints}{' '}
                  <span className="text-[11px] font-normal text-inkMuted">pts</span>
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
