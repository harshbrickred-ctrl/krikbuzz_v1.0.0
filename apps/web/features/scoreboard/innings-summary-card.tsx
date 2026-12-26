'use client';

import type { InningsSummaryItemDto } from '../../lib/api-client';

export function InningsSummaryCard({ summaries }: { summaries: InningsSummaryItemDto[] }) {
  if (summaries.length === 0) {
    return (
      <div className="px-4 py-8 text-center">
        <p className="text-sm font-semibold text-ink">
          Innings summary will appear automatically once an innings completes.
        </p>
        <p className="mt-1 text-xs text-inkMuted">
          Highlights cover powerplay, death overs, batting, and bowling.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {summaries.map((summary) => (
        <article key={summary.innings} className="rounded-md border border-rule bg-paper p-4">
          <h3 className="font-display text-base font-semibold tracking-tight text-ink">
            Innings {summary.innings} summary
          </h3>

          <ul className="mt-3 list-disc space-y-1.5 pl-4 text-sm text-ink">
            {summary.highlights.map((bullet, idx) => (
              <li key={idx} className="leading-relaxed">
                {bullet}
              </li>
            ))}
          </ul>

          <div className="mt-4 grid gap-3 border-t border-rule pt-3 sm:grid-cols-2">
            <div>
              <p className="text-xs font-medium text-inkMuted">Batting</p>
              <p className="mt-1 text-sm leading-relaxed text-ink">{summary.battingSummary}</p>
            </div>
            <div>
              <p className="text-xs font-medium text-inkMuted">Bowling</p>
              <p className="mt-1 text-sm leading-relaxed text-ink">{summary.bowlingSummary}</p>
            </div>
          </div>
        </article>
      ))}
    </div>
  );
}
