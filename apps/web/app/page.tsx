'use client';

import { ArrowRight, RefreshCw } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertBanner,
  Button,
  buttonStyles,
  Card,
  cn,
  EmptyState,
  PageHeader,
  Skeleton,
} from '../components/ui/primitives';
import { MatchCard } from '../features/matches/match-card';
import { apiClient, type MatchListItemDto } from '../lib/api-client';

type MatchFilter = 'all' | 'live' | 'upcoming' | 'completed';

export default function HomePage() {
  const [matches, setMatches] = useState<MatchListItemDto[]>([]);
  const [filter, setFilter] = useState<MatchFilter>('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadMatches = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiClient.listMatches();
      setMatches(res.matches);
    } catch {
      setError('Could not load live matches. Check that the API server is running.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadMatches();
  }, [loadMatches]);

  const { spotlightMatch, liveMatches, upcomingMatches, completedMatches } = useMemo(() => {
    const live = matches.filter((m) => m.status === 'LIVE' || m.status === 'INNINGS_BREAK');
    const upcoming = matches.filter((m) => m.status === 'SCHEDULED');
    const completed = matches.filter((m) => m.status === 'COMPLETED');
    const spotlight = live[0] ?? matches[0] ?? null;
    return {
      spotlightMatch: spotlight,
      liveMatches: live,
      upcomingMatches: upcoming,
      completedMatches: completed,
    };
  }, [matches]);

  const hasMultipleGroups =
    [liveMatches.length, upcomingMatches.length, completedMatches.length].filter((n) => n > 0)
      .length > 1;

  const visibleMatches =
    filter === 'live'
      ? liveMatches
      : filter === 'upcoming'
        ? upcomingMatches
        : filter === 'completed'
          ? completedMatches
          : matches;

  return (
    <div className="space-y-6">
      <PageHeader
        headingId="matches-heading"
        kicker="Match-Day Schedule"
        title="Fixtures"
        description="Real-time T20 ball-by-ball commentary, over predictions, moderated fan chat, and SQL-verified match telemetry."
        actions={
          <>
            <Button
              variant="secondary"
              size="sm"
              loading={loading}
              onClick={() => void loadMatches()}
            >
              {!loading && (
                <RefreshCw strokeWidth={1.5} className="h-[15px] w-[15px]" aria-hidden="true" />
              )}
              <span>Refresh</span>
            </Button>
            <Link
              href={spotlightMatch ? `/matches/${spotlightMatch.slug}` : '/matches/demo'}
              className={buttonStyles({ variant: 'primary', size: 'sm' })}
            >
              <span>Open Match Centre</span>
              <ArrowRight strokeWidth={1.75} className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </>
        }
      />

      {/* Status filter bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="group"
          aria-label="Filter matches by status"
          className="flex w-full flex-wrap items-center rounded-md border border-rule bg-panel p-0.5 sm:inline-flex sm:w-auto"
        >
          {(
            [
              { id: 'all', label: 'All', count: matches.length },
              { id: 'live', label: 'Live', count: liveMatches.length },
              { id: 'upcoming', label: 'Upcoming', count: upcomingMatches.length },
              { id: 'completed', label: 'Completed', count: completedMatches.length },
            ] as const
          ).map((item) => {
            const active = filter === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setFilter(item.id)}
                aria-pressed={active}
                className={cn(
                  'inline-flex min-h-10 flex-1 items-center justify-center gap-1.5 rounded px-2.5 py-2 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pavilion sm:min-h-0 sm:flex-none sm:py-1',
                  active
                    ? 'bg-selected text-pavilion'
                    : 'text-inkMuted hover:bg-recessed hover:text-ink',
                )}
              >
                <span>{item.label}</span>
                <span
                  className={cn(
                    'telemetry-num font-mono text-[10px]',
                    active ? 'text-pavilion' : 'text-inkMuted',
                  )}
                >
                  {item.count}
                </span>
              </button>
            );
          })}
        </div>

        <p className="telemetry-num font-mono text-xs text-inkMuted">
          {visibleMatches.length} {visibleMatches.length === 1 ? 'fixture' : 'fixtures'}
        </p>
      </div>

      {error && (
        <AlertBanner
          tone="error"
          title="Unable to reach broadcast server"
          message={error}
          action={
            <Button variant="secondary" size="sm" onClick={() => void loadMatches()}>
              Retry
            </Button>
          }
        />
      )}

      {loading ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {[1, 2, 3].map((key) => (
            <Card key={key} className="space-y-3 p-4">
              <Skeleton className="h-4 w-36" />
              <Skeleton className="h-6 w-48" />
              <Skeleton className="h-14 w-full" />
              <Skeleton className="h-4 w-24" />
            </Card>
          ))}
        </div>
      ) : matches.length === 0 ? (
        <Card>
          <EmptyState
            kicker="Schedule"
            title="No matches scheduled"
            description="Run the database seed to load the IND vs AUS demo T20 fixture."
          />
        </Card>
      ) : visibleMatches.length === 0 ? (
        <Card>
          <EmptyState
            title={`No ${filter} fixtures right now`}
            description='Switch to "All" to view every available match.'
            action={
              <Button variant="secondary" size="sm" onClick={() => setFilter('all')}>
                Show all fixtures
              </Button>
            }
          />
        </Card>
      ) : filter === 'all' && hasMultipleGroups ? (
        <div className="space-y-6">
          {liveMatches.length > 0 && (
            <section className="space-y-3">
              <h2 className="border-b border-rule pb-1.5 font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-pavilion">
                Live ({liveMatches.length})
              </h2>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {liveMatches.map((match) => (
                  <MatchCard key={match.id} match={match} />
                ))}
              </div>
            </section>
          )}
          {upcomingMatches.length > 0 && (
            <section className="space-y-3">
              <h2 className="border-b border-rule pb-1.5 font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-infoInk">
                Scheduled ({upcomingMatches.length})
              </h2>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {upcomingMatches.map((match) => (
                  <MatchCard key={match.id} match={match} />
                ))}
              </div>
            </section>
          )}
          {completedMatches.length > 0 && (
            <section className="space-y-3">
              <h2 className="border-b border-rule pb-1.5 font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-inkMuted">
                Completed ({completedMatches.length})
              </h2>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {completedMatches.map((match) => (
                  <MatchCard key={match.id} match={match} />
                ))}
              </div>
            </section>
          )}
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {visibleMatches.map((match) => (
            <MatchCard key={match.id} match={match} />
          ))}
        </div>
      )}
    </div>
  );
}
