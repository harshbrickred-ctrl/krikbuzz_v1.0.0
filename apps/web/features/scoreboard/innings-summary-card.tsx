'use client';

import { Badge } from '../../components/ui/primitives';
import type { InningsSummaryItemDto } from '../../lib/api-client';

export function InningsSummaryCard({ summaries }: { summaries: InningsSummaryItemDto[] }) {
  if (summaries.length === 0) {
    return (
      <div className="px-4 py-8 text-center">
        <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-inkMuted">
          Innings Report
        </p>
        <p className="mt-1 text-sm font-semibold text-ink">
          Innings summary will appear automatically once an innings completes.
        </p>
        <p className="mt-1 text-xs text-inkMuted">
          Generated from SQL-verified powerplay, death-over, batting, and bowling snapshots.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {summaries.map((summary) => (
        <article
          key={summary.innings}
          className="rounded-md border border-rule bg-paper p-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rule pb-2">
            <h3 className="font-display text-base font-bold tracking-tight text-ink sm:text-lg">
              Innings {summary.innings} Summary
            </h3>
            <Badge tone="live">Verified SQL + AI</Badge>
          </div>

          <ul className="mt-3 list-disc space-y-1.5 pl-4 text-sm text-ink">
            {summary.highlights.map((bullet, idx) => (
              <li key={idx} className="leading-relaxed">
                {bullet}
              </li>
            ))}
          </ul>

          <div className="mt-4 grid gap-3 border-t border-rule pt-3 sm:grid-cols-2">
            <div>
              <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-pavilion">
                Batting Summary
              </p>
              <p className="mt-1 text-xs leading-relaxed text-inkMuted sm:text-sm">
                {summary.battingSummary}
              </p>
            </div>
            <div>
              <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-boundary">
                Bowling Summary
              </p>
              <p className="mt-1 text-xs leading-relaxed text-inkMuted sm:text-sm">
                {summary.bowlingSummary}
              </p>
            </div>
          </div>
        </article>
      ))}
    </div>
  );
}
