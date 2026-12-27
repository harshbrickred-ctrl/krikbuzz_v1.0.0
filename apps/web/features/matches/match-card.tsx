'use client';

import { ArrowRight } from 'lucide-react';
import Link from 'next/link';
import { Badge, Card } from '../../components/ui/primitives';
import type { MatchListItemDto } from '../../lib/api-client';

function statusBadge(status: MatchListItemDto['status']) {
  if (status === 'LIVE') {
    return (
      <Badge tone="live">
        <span className="h-1.5 w-1.5 rounded-full bg-onAccent" aria-hidden="true" />
        LIVE
      </Badge>
    );
  }
  if (status === 'INNINGS_BREAK') {
    return <Badge tone="amber">INNINGS BREAK</Badge>;
  }
  if (status === 'COMPLETED') {
    return <Badge tone="neutral">FINAL</Badge>;
  }
  return <Badge tone="blue">SCHEDULED</Badge>;
}

export function MatchCard({ match }: { match: MatchListItemDto }) {
  const sb = match.scoreboard;

  return (
    <Link
      href={`/matches/${match.slug}`}
      className="group block rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pavilion"
    >
      <Card className="flex h-full flex-col justify-between p-4 transition-colors duration-150 group-hover:border-pavilion/40">
        <div>
          <div className="flex items-center justify-between gap-2 border-b border-rule pb-2.5">
            <span className="truncate font-mono text-[11px] font-medium uppercase tracking-[0.08em] text-inkMuted">
              {match.format} · {match.venue}
            </span>
            {statusBadge(match.status)}
          </div>

          <div className="mt-3 flex items-baseline justify-between gap-3">
            <div>
              <p className="font-display text-base font-bold tracking-tight text-ink transition-colors group-hover:text-pavilion sm:text-lg">
                {match.title}
              </p>
              <p className="mt-0.5 font-mono text-[11px] uppercase tracking-[0.08em] text-inkMuted">
                {match.homeTeam.code} vs {match.awayTeam.code}
              </p>
            </div>
          </div>

          <div className="mt-3 flex items-end justify-between rounded border border-rule bg-recessed/70 px-3 py-2.5">
            <div>
              <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-inkMuted">
                {sb ? `${sb.battingTeamCode} Innings` : 'Status'}
              </p>
              {sb ? (
                <p className="telemetry-num mt-0.5 font-display text-2xl font-bold leading-none text-pavilion">
                  {sb.runs}/{sb.wickets}
                </p>
              ) : (
                <p className="mt-1 text-xs text-inkMuted">Awaiting first delivery</p>
              )}
            </div>

            {sb && (
              <div className="telemetry-num text-right font-mono">
                <p className="text-xs font-semibold text-ink">{sb.oversDisplay} ov</p>
                <p className="text-[11px] text-inkMuted">CRR {sb.crr.toFixed(2)}</p>
              </div>
            )}
          </div>

          {match.resultText && (
            <p className="mt-2.5 text-xs font-semibold text-pavilion">{match.resultText}</p>
          )}
        </div>

        <div className="mt-3.5 flex items-center justify-between border-t border-rule pt-2.5 text-xs font-semibold text-ink group-hover:text-pavilion">
          <span>Match Centre</span>
          <ArrowRight
            strokeWidth={1.5}
            aria-hidden="true"
            className="h-[15px] w-[15px] transition-transform duration-150 group-hover:translate-x-0.5"
          />
        </div>
      </Card>
    </Link>
  );
}
