'use client';

import { RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import {
  AlertBanner,
  Badge,
  Button,
  EmptyState,
  Skeleton,
  cn,
} from '../../components/ui/primitives';
import { apiClient, type MatchScorecardDto } from '../../lib/api-client';
import { readOfflineSnapshot } from '../../lib/offline-store';

export function LiveScorecard({
  matchId,
  lastSeq,
  onScorecardLoaded,
}: {
  matchId: string;
  lastSeq: number;
  onScorecardLoaded?: (scorecard: MatchScorecardDto) => void;
}) {
  const [scorecard, setScorecard] = useState<MatchScorecardDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadScorecard = useCallback(async () => {
    setError(null);
    try {
      const data = await apiClient.getMatchScorecard(matchId);
      setScorecard(data);
      onScorecardLoaded?.(data);
    } catch {
      const cached = readOfflineSnapshot(matchId);
      if (cached?.scorecard) {
        setScorecard(cached.scorecard);
      } else {
        setError('Could not refresh full scorecard.');
      }
    } finally {
      setLoading(false);
    }
  }, [matchId, onScorecardLoaded]);

  useEffect(() => {
    void loadScorecard();
  }, [loadScorecard, lastSeq]);

  if (loading && !scorecard) {
    return (
      <div className="space-y-3 p-4">
        <Skeleton className="h-5 w-48" />
        <Skeleton className="h-32 w-full" />
        <Skeleton className="h-24 w-full" />
      </div>
    );
  }

  if (error && !scorecard) {
    return (
      <div className="p-4">
        <AlertBanner
          tone="error"
          message={error}
          action={
            <Button variant="secondary" size="sm" onClick={() => void loadScorecard()}>
              <RefreshCw strokeWidth={1.5} className="h-[15px] w-[15px]" aria-hidden="true" />
              Retry
            </Button>
          }
        />
      </div>
    );
  }

  if (!scorecard || scorecard.innings.length === 0) {
    return <EmptyState kicker="Scorecard" title="No scorecard data recorded yet." />;
  }

  return (
    <div className="divide-y divide-rule">
      {error && (
        <div className="p-4">
          <AlertBanner
            tone="warning"
            message={error}
            action={
              <Button variant="secondary" size="sm" onClick={() => void loadScorecard()}>
                Retry
              </Button>
            }
          />
        </div>
      )}

      {scorecard.innings.map((inn) => (
        <div key={inn.inningsNumber}>
          {/* Innings header strip */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rule bg-recessed px-4 py-2.5">
            <div>
              <h3 className="font-display text-base font-bold tracking-tight text-ink">
                Innings {inn.inningsNumber}: {inn.battingTeam.name}
              </h3>
              <p className="font-mono text-[10px] uppercase tracking-[0.08em] text-inkMuted">
                vs {inn.bowlingTeam.name}
              </p>
            </div>
            <div className="telemetry-num flex items-center gap-2">
              <span className="font-display text-xl font-bold text-ink">
                {inn.totalRuns}/{inn.wickets}
              </span>
              <span className="font-mono text-xs text-inkMuted">({inn.oversDisplay} ov)</span>
              {inn.isCompleted && <Badge tone="neutral">FINAL</Badge>}
            </div>
          </div>

          {/* Batting table — Wisden/almanac tabular precision */}
          <div className="scrollbar-thin overflow-x-auto">
            <table className="w-full text-left text-xs sm:text-sm">
              <thead className="border-b border-rule bg-paper font-mono text-[11px] uppercase tracking-[0.06em] text-inkMuted">
                <tr>
                  <th className="px-4 py-2 font-semibold">Batter</th>
                  <th className="px-2 py-2 text-right font-semibold">R</th>
                  <th className="px-2 py-2 text-right font-semibold">B</th>
                  <th className="px-2 py-2 text-right font-semibold">4s</th>
                  <th className="px-2 py-2 text-right font-semibold">6s</th>
                  <th className="px-4 py-2 text-right font-semibold">SR</th>
                </tr>
              </thead>
              <tbody className="telemetry-num divide-y divide-rule">
                {inn.batting.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-5 text-center text-xs text-inkMuted">
                      No deliveries bowled in this innings yet.
                    </td>
                  </tr>
                ) : (
                  inn.batting.map((row) => {
                    const yetToBat = row.hasBatted === false;
                    return (
                      <tr key={row.playerId} className="odd:bg-panel even:bg-zebra">
                        <td className="px-4 py-2">
                          <p className={cn('font-semibold', yetToBat ? 'text-inkMuted' : 'text-ink')}>
                            {row.name}
                            {!row.isOut && !yetToBat && (
                              <span className="ml-0.5 text-pavilion" aria-label="not out">
                                *
                              </span>
                            )}
                          </p>
                          <p className="text-[11px] text-inkMuted">
                            {row.isOut
                              ? (row.dismissalText ?? 'out')
                              : yetToBat
                                ? 'yet to bat'
                                : 'not out'}
                          </p>
                        </td>
                        <td className="px-2 py-2 text-right font-mono font-bold text-ink">
                          {row.runs}
                        </td>
                        <td className="px-2 py-2 text-right font-mono text-inkMuted">
                          {row.ballsFaced}
                        </td>
                        <td className="px-2 py-2 text-right font-mono text-inkMuted">{row.fours}</td>
                        <td className="px-2 py-2 text-right font-mono text-inkMuted">{row.sixes}</td>
                        <td className="px-4 py-2 text-right font-mono text-inkMuted">
                          {row.strikeRate.toFixed(1)}
                        </td>
                      </tr>
                    );
                  })
                )}
                {inn.extras && (
                  <tr className="bg-recessed">
                    <td className="px-4 py-2 font-semibold text-ink">
                      Extras
                      <p className="text-[11px] font-normal text-inkMuted">
                        Wd {inn.extras.wides} · Nb {inn.extras.noBalls} · B {inn.extras.byes} · LB{' '}
                        {inn.extras.legByes}
                      </p>
                    </td>
                    <td className="px-2 py-2 text-right font-mono font-bold text-ink">
                      {inn.extras.total}
                    </td>
                    <td className="px-2 py-2" />
                    <td className="px-2 py-2" />
                    <td className="px-2 py-2" />
                    <td className="px-4 py-2" />
                  </tr>
                )}
                <tr className="border-t border-rule bg-panel">
                  <td className="px-4 py-2 font-semibold text-ink">Total</td>
                  <td className="px-2 py-2 text-right font-mono font-bold text-ink">
                    {inn.totalRuns}/{inn.wickets}
                  </td>
                  <td className="px-2 py-2 text-right font-mono text-inkMuted" colSpan={4}>
                    ({inn.oversDisplay} ov)
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          {/* Bowling table */}
          {inn.bowling.length > 0 && (
            <div className="scrollbar-thin overflow-x-auto border-t border-rule">
              <table className="w-full text-left text-xs sm:text-sm">
                <thead className="border-b border-rule bg-paper font-mono text-[11px] uppercase tracking-[0.06em] text-inkMuted">
                  <tr>
                    <th className="px-4 py-2 font-semibold">Bowler</th>
                    <th className="px-2 py-2 text-right font-semibold">O</th>
                    <th className="px-2 py-2 text-right font-semibold">M</th>
                    <th className="px-2 py-2 text-right font-semibold">R</th>
                    <th className="px-2 py-2 text-right font-semibold">W</th>
                    <th className="px-2 py-2 text-right font-semibold">NB</th>
                    <th className="px-2 py-2 text-right font-semibold">WD</th>
                    <th className="px-4 py-2 text-right font-semibold">Econ</th>
                  </tr>
                </thead>
                <tbody className="telemetry-num divide-y divide-rule">
                  {inn.bowling.map((row) => (
                    <tr key={row.playerId} className="odd:bg-panel even:bg-zebra">
                      <td className="px-4 py-2 font-semibold text-ink">{row.name}</td>
                      <td className="px-2 py-2 text-right font-mono text-inkMuted">
                        {row.oversDisplay}
                      </td>
                      <td className="px-2 py-2 text-right font-mono text-inkMuted">
                        {row.maidens ?? 0}
                      </td>
                      <td className="px-2 py-2 text-right font-mono text-inkMuted">
                        {row.runsConceded}
                      </td>
                      <td className="px-2 py-2 text-right font-mono font-bold text-ink">
                        {row.wickets}
                      </td>
                      <td className="px-2 py-2 text-right font-mono text-inkMuted">
                        {row.noBalls ?? 0}
                      </td>
                      <td className="px-2 py-2 text-right font-mono text-inkMuted">
                        {row.wides ?? 0}
                      </td>
                      <td className="px-4 py-2 text-right font-mono text-inkMuted">
                        {row.economy.toFixed(2)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
