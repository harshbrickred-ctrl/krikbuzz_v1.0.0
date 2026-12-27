'use client';

import { RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import {
  AlertBanner,
  Badge,
  Button,
  EmptyState,
  Skeleton,
} from '../../components/ui/primitives';
import { apiClient, type MatchScorecardDto, type ScorecardBatterDto } from '../../lib/api-client';
import { readOfflineSnapshot } from '../../lib/offline-store';

function hasAppeared(row: ScorecardBatterDto): boolean {
  if (typeof row.hasBatted === 'boolean') return row.hasBatted;
  return row.isOut || row.ballsFaced > 0 || row.runs > 0;
}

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

      {scorecard.innings.map((inn) => {
        const appeared = inn.batting.filter(hasAppeared);
        const yetToBat = inn.batting
          .map((row, index) => ({ row, battingOrder: index + 1 }))
          .filter(({ row }) => !hasAppeared(row));

        return (
          <div key={inn.inningsNumber}>
            {/* Innings header strip */}
            <div className="flex flex-wrap items-end justify-between gap-2 border-b border-rule px-4 py-3">
              <div>
                <h3 className="font-display text-base font-semibold tracking-tight text-ink">
                  {inn.battingTeam.name}
                </h3>
                <p className="text-[11px] text-inkMuted">
                  Innings {inn.inningsNumber} · vs {inn.bowlingTeam.name}
                </p>
              </div>
              <div className="telemetry-num flex items-center gap-2">
                <span className="font-display text-xl font-bold text-pavilion">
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
                    <th className="px-3 py-2 font-semibold sm:px-4">Batter</th>
                    <th className="px-2 py-2 text-right font-semibold">R</th>
                    <th className="px-2 py-2 text-right font-semibold">B</th>
                    <th className="hidden px-2 py-2 text-right font-semibold sm:table-cell">4s</th>
                    <th className="hidden px-2 py-2 text-right font-semibold sm:table-cell">6s</th>
                    <th className="px-3 py-2 text-right font-semibold sm:px-4">SR</th>
                  </tr>
                </thead>
                <tbody className="telemetry-num divide-y divide-rule">
                  {appeared.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-5 text-center text-xs text-inkMuted">
                        No deliveries bowled in this innings yet.
                      </td>
                    </tr>
                  ) : (
                    appeared.map((row) => (
                      <tr key={row.playerId} className="odd:bg-panel even:bg-zebra">
                        <td className="max-w-[9.5rem] px-3 py-2 sm:max-w-none sm:px-4">
                          <p className="truncate font-semibold text-ink">
                            {row.name}
                            {!row.isOut && (
                              <span className="ml-0.5 text-pavilion" aria-label="not out">
                                *
                              </span>
                            )}
                          </p>
                          <p className="truncate text-[11px] text-inkMuted">
                            {row.isOut ? (row.dismissalText ?? 'out') : 'not out'}
                          </p>
                        </td>
                        <td className="px-2 py-2 text-right font-mono font-bold text-pavilion">
                          {row.runs}
                        </td>
                        <td className="px-2 py-2 text-right font-mono text-inkMuted">
                          {row.ballsFaced}
                        </td>
                        <td className="hidden px-2 py-2 text-right font-mono text-inkMuted sm:table-cell">{row.fours}</td>
                        <td className="hidden px-2 py-2 text-right font-mono text-inkMuted sm:table-cell">{row.sixes}</td>
                        <td className="px-3 py-2 text-right font-mono text-inkMuted sm:px-4">
                          {row.strikeRate.toFixed(1)}
                        </td>
                      </tr>
                    ))
                  )}
                  {inn.extras && (
                    <tr className="bg-recessed">
                      <td className="px-3 py-2 font-semibold text-ink sm:px-4">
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
                      <td className="hidden px-2 py-2 sm:table-cell" />
                      <td className="hidden px-2 py-2 sm:table-cell" />
                      <td className="px-3 py-2 sm:px-4" />
                    </tr>
                  )}
                  <tr className="border-t border-rule bg-panel">
                    <td className="px-3 py-2 font-semibold text-ink sm:px-4">Total</td>
                    <td className="px-2 py-2 text-right font-mono font-bold text-pavilion">
                      {inn.totalRuns}/{inn.wickets}
                    </td>
                    <td className="px-2 py-2 text-right font-mono text-inkMuted" colSpan={4}>
                      ({inn.oversDisplay} ov)
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            {yetToBat.length > 0 && (
              <div className="border-t border-rule px-4 py-3">
                <h4 className="text-xs font-medium text-inkMuted">Yet to Bat</h4>
                <ol className="mt-1.5 space-y-0.5 text-sm text-ink">
                  {yetToBat.map(({ row, battingOrder }) => (
                    <li key={row.playerId}>
                      <span className="mr-2 font-mono text-xs text-inkMuted">{battingOrder}.</span>
                      {row.name}
                    </li>
                  ))}
                </ol>
              </div>
            )}

            {/* Bowling table */}
            {inn.bowling.length > 0 && (
              <div className="scrollbar-thin overflow-x-auto border-t border-rule">
                <table className="w-full text-left text-xs sm:text-sm">
                  <thead className="border-b border-rule bg-paper font-mono text-[11px] uppercase tracking-[0.06em] text-inkMuted">
                    <tr>
                      <th className="px-3 py-2 font-semibold sm:px-4">Bowler</th>
                      <th className="px-2 py-2 text-right font-semibold">O</th>
                      <th className="px-2 py-2 text-right font-semibold">M</th>
                      <th className="px-2 py-2 text-right font-semibold">R</th>
                      <th className="px-2 py-2 text-right font-semibold">W</th>
                      <th className="hidden px-2 py-2 text-right font-semibold sm:table-cell">NB</th>
                      <th className="hidden px-2 py-2 text-right font-semibold sm:table-cell">WD</th>
                      <th className="px-3 py-2 text-right font-semibold sm:px-4">Econ</th>
                    </tr>
                  </thead>
                  <tbody className="telemetry-num divide-y divide-rule">
                    {inn.bowling.map((row) => (
                      <tr key={row.playerId} className="odd:bg-panel even:bg-zebra">
                        <td className="max-w-[8.5rem] truncate px-3 py-2 font-semibold text-ink sm:max-w-none sm:px-4">{row.name}</td>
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
                        <td className="hidden px-2 py-2 text-right font-mono text-inkMuted sm:table-cell">
                          {row.noBalls ?? 0}
                        </td>
                        <td className="hidden px-2 py-2 text-right font-mono text-inkMuted sm:table-cell">
                          {row.wides ?? 0}
                        </td>
                        <td className="px-3 py-2 text-right font-mono text-inkMuted sm:px-4">
                          {row.economy.toFixed(2)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
