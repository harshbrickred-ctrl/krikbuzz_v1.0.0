'use client';

import { TrendingUp } from 'lucide-react';
import { Card } from '../../components/ui/primitives';
import type { MatchDetailDto } from '../../lib/api-client';
import { buildInsightSentence, requiredRunRate } from '../../lib/match-insights';

export function MatchInsights({ match }: { match: MatchDetailDto }) {
  const sb = match.scoreboard;
  const battingCode = sb?.battingTeamCode ?? match.homeTeam.code;
  const battingTeamName =
    match.homeTeam.code === battingCode
      ? match.homeTeam.name
      : match.awayTeam.code === battingCode
        ? match.awayTeam.name
        : battingCode;
  const rrr =
    match.currentInnings === 2 && match.status !== 'COMPLETED' && sb
      ? requiredRunRate(sb.targetRuns, sb.runs, sb.legalBalls)
      : null;
  const sentence = buildInsightSentence({
    battingCode,
    battingTeamName,
    crr: sb?.crr ?? 0,
    status: match.status,
    currentInnings: match.currentInnings,
    targetRuns: sb?.targetRuns,
    runs: sb?.runs ?? 0,
    legalBalls: sb?.legalBalls ?? 0,
    partnership: match.partnership,
    resultText: match.resultText,
  });

  return (
    <Card className="shrink-0 p-4">
      <div className="flex items-center gap-2">
        <TrendingUp strokeWidth={1.5} className="h-4 w-4 text-pavilion" aria-hidden="true" />
        <h2 className="font-display text-base font-semibold tracking-tight text-ink">
          Match Insights
        </h2>
      </div>

      <div className="mt-3 grid grid-cols-1 gap-2 min-[400px]:grid-cols-3">
        <div className="rounded-md border border-rule bg-paper px-2.5 py-2">
          <p className="telemetry-num font-display text-lg font-bold text-pavilion">
            {sb ? sb.crr.toFixed(2) : '—'}
          </p>
          <p className="text-[11px] text-inkMuted">
            <span className="sm:hidden">CRR</span>
            <span className="hidden sm:inline">Current Run Rate</span>
          </p>
        </div>
        <div className="rounded-md border border-rule bg-paper px-2.5 py-2">
          <p className="telemetry-num font-display text-lg font-bold text-pavilion">
            {rrr !== null ? rrr.toFixed(2) : '—'}
          </p>
          <p className="text-[11px] text-inkMuted">
            <span className="sm:hidden">RRR</span>
            <span className="hidden sm:inline">Required Run Rate</span>
          </p>
        </div>
        <div className="rounded-md border border-rule bg-paper px-2.5 py-2">
          <p className="telemetry-num font-display text-lg font-bold text-pavilion">
            {match.partnership
              ? `${match.partnership.runs} (${match.partnership.balls})`
              : '—'}
          </p>
          <p className="text-[11px] text-inkMuted">Partnership</p>
        </div>
      </div>

      <p className="mt-3 rounded-md border border-rule bg-paper px-3 py-2 text-xs leading-relaxed text-ink">
        {sentence}
      </p>
    </Card>
  );
}
