'use client';

import {
  ExternalLink,
  Play,
  Plus,
  Radio,
  RefreshCw,
  RotateCcw,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertBanner,
  Badge,
  Button,
  buttonStyles,
  Card,
  EmptyState,
  Input,
  Skeleton,
} from '../../components/ui/primitives';
import {
  apiClient,
  ApiError,
  type MatchListItemDto,
  type TeamDetailDto,
} from '../../lib/api-client';

function slugify(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
}

export function AdminSimulatorPanel({
  token,
  teams,
  onOpenTeamsTab,
}: {
  token: string;
  teams: TeamDetailDto[];
  onOpenTeamsTab?: () => void;
}) {
  const [matches, setMatches] = useState<MatchListItemDto[]>([]);
  const [cadenceBySlug, setCadenceBySlug] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [busySlug, setBusySlug] = useState<string | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [confirmResetSlug, setConfirmResetSlug] = useState<string | null>(null);
  const [confirmDeleteSlug, setConfirmDeleteSlug] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Schedule New Match form state
  const [showSchedule, setShowSchedule] = useState(false);
  const [title, setTitle] = useState('');
  const [slug, setSlug] = useState('');
  const [slugTouched, setSlugTouched] = useState(false);
  const [venue, setVenue] = useState('');
  const [homeTeamId, setHomeTeamId] = useState('');
  const [awayTeamId, setAwayTeamId] = useState('');
  const [battingFirst, setBattingFirst] = useState<'home' | 'away'>('home');
  const [newIntervalMs, setNewIntervalMs] = useState(2000);
  const [creating, setCreating] = useState(false);

  const eligibleTeams = useMemo(
    () => teams.filter((t) => t.playerCount >= 11 && t.bowlerCount >= 2),
    [teams],
  );

  useEffect(() => {
    if (!homeTeamId && eligibleTeams.length >= 1) {
      setHomeTeamId(eligibleTeams[0]!.id);
    }
    if (!awayTeamId && eligibleTeams.length >= 2) {
      setAwayTeamId(eligibleTeams[1]!.id);
    }
  }, [eligibleTeams, homeTeamId, awayTeamId]);

  const refreshMatches = useCallback(async () => {
    setError(null);
    try {
      const res = await apiClient.listMatches();
      setMatches(res.matches);
      setCadenceBySlug((prev) => {
        const next = { ...prev };
        for (const m of res.matches) {
          if (next[m.slug] === undefined) {
            next[m.slug] = m.simulationIntervalMs ?? 2000;
          }
        }
        return next;
      });
    } catch (err: unknown) {
      setError(err instanceof ApiError ? err.message : 'Unable to load matches.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshMatches();
  }, [refreshMatches]);

  const activeSimCount = matches.filter((m) => m.simulationActive).length;

  const runAction = async (
    matchSlug: string,
    action: 'start' | 'stop' | 'reset',
  ) => {
    setBusySlug(matchSlug);
    setError(null);
    setFeedback(null);
    try {
      const intervalMs = cadenceBySlug[matchSlug] ?? 2000;
      const res = await apiClient.simulateControl(matchSlug, token, {
        action,
        ...(action === 'start' ? { intervalMs } : {}),
      });
      setFeedback(`Applied "${action}" to match "${res.matchId}" (${res.status}).`);
      await refreshMatches();
    } catch (err: unknown) {
      setError(err instanceof ApiError ? err.message : `Failed to ${action} "${matchSlug}".`);
    } finally {
      setBusySlug(null);
    }
  };

  const handleBulkAction = async (action: 'start' | 'stop') => {
    setBulkBusy(true);
    setError(null);
    setFeedback(null);
    const targets =
      action === 'start'
        ? matches.filter((m) => !m.simulationActive)
        : matches.filter((m) => m.simulationActive);

    if (targets.length === 0) {
      setFeedback(
        action === 'start'
          ? 'All matches are already simulating.'
          : 'No active simulations to stop.',
      );
      setBulkBusy(false);
      return;
    }

    let succeeded = 0;
    const failures: string[] = [];

    for (const m of targets) {
      try {
        await apiClient.simulateControl(m.slug, token, {
          action,
          ...(action === 'start' ? { intervalMs: cadenceBySlug[m.slug] ?? m.simulationIntervalMs } : {}),
        });
        succeeded += 1;
      } catch (err: unknown) {
        failures.push(
          `${m.slug}: ${err instanceof ApiError ? err.message : 'failed'}`,
        );
      }
    }

    await refreshMatches();
    if (failures.length > 0) {
      setError(`Started/updated ${succeeded} match(es); skipped: ${failures.join(' | ')}`);
    } else {
      setFeedback(
        `${action === 'start' ? 'Started' : 'Stopped'} ${succeeded} match simulation(s).`,
      );
    }
    setBulkBusy(false);
  };

  const handleDeleteMatch = async (matchSlug: string) => {
    setBusySlug(matchSlug);
    setError(null);
    setFeedback(null);
    try {
      await apiClient.deleteMatch(matchSlug, token);
      setConfirmDeleteSlug(null);
      setFeedback(`Deleted match "${matchSlug}".`);
      await refreshMatches();
    } catch (err: unknown) {
      setError(err instanceof ApiError ? err.message : `Failed to delete "${matchSlug}".`);
    } finally {
      setBusySlug(null);
    }
  };

  const handleCreateMatch = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    setError(null);
    setFeedback(null);
    try {
      const created = await apiClient.createMatch(token, {
        title: title.trim(),
        slug: slug.trim().toLowerCase(),
        venue: venue.trim(),
        format: 'T20',
        homeTeamId,
        awayTeamId,
        battingFirst,
        simulationIntervalMs: newIntervalMs,
      });
      setFeedback(
        `Scheduled "${created.title}" (${created.slug}). You can start its simulation below.`,
      );
      setTitle('');
      setSlug('');
      setSlugTouched(false);
      setVenue('');
      setShowSchedule(false);
      await refreshMatches();
    } catch (err: unknown) {
      setError(err instanceof ApiError ? err.message : 'Failed to schedule match.');
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="space-y-4">
      {error && <AlertBanner tone="error" message={error} />}
      {feedback && <AlertBanner tone="success" role="status" message={feedback} />}

      {/* Top Operations Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="font-display text-lg font-bold tracking-tight text-ink">
            Multi-Match Simulator
          </h2>
          <Badge tone={activeSimCount > 0 ? 'live' : 'neutral'}>
            {activeSimCount} Simulating · {matches.length} Total
          </Badge>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="primary"
            size="sm"
            onClick={() => void handleBulkAction('start')}
            disabled={bulkBusy || matches.length === 0}
          >
            <Play strokeWidth={1.5} className="h-[14px] w-[14px]" aria-hidden="true" />
            Start All
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void handleBulkAction('stop')}
            disabled={bulkBusy || activeSimCount === 0}
          >
            <Square strokeWidth={1.5} className="h-[14px] w-[14px]" aria-hidden="true" />
            Stop All
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void refreshMatches()}
            disabled={bulkBusy}
          >
            <RefreshCw strokeWidth={1.5} className="h-[14px] w-[14px]" aria-hidden="true" />
            Refresh
          </Button>
          <Button
            variant={showSchedule ? 'secondary' : 'outline'}
            size="sm"
            onClick={() => {
              setShowSchedule((prev) => !prev);
              setError(null);
            }}
          >
            {showSchedule ? (
              <>
                <X strokeWidth={1.5} className="h-[14px] w-[14px]" aria-hidden="true" />
                Close Form
              </>
            ) : (
              <>
                <Plus strokeWidth={1.5} className="h-[14px] w-[14px]" aria-hidden="true" />
                Schedule Match
              </>
            )}
          </Button>
        </div>
      </div>

      {/* Collapsible Schedule Match Form */}
      {showSchedule && (
        <Card className="overflow-hidden">
          <div className="border-b border-rule bg-recessed/60 px-4 py-3 sm:px-5">
            <h3 className="font-display text-base font-bold tracking-tight text-ink">
              Schedule New T20 Match
            </h3>
            <p className="text-xs text-inkMuted">
              Creates a new fixture with Innings 1 initialized so it can be simulated alongside other live matches.
            </p>
          </div>

          {eligibleTeams.length < 2 ? (
            <div className="p-4 sm:p-5">
              <AlertBanner
                tone="warning"
                title="At least two complete teams required"
                message="Each team must have 11 players and at least 2 bowlers before scheduling a match."
                action={
                  onOpenTeamsTab ? (
                    <Button variant="secondary" size="sm" onClick={onOpenTeamsTab}>
                      Open Teams & Squads
                    </Button>
                  ) : undefined
                }
              />
            </div>
          ) : (
            <form onSubmit={handleCreateMatch} className="space-y-4 p-4 sm:p-5">
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="new-match-title"
                    className="block font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-inkMuted"
                  >
                    Match Title
                  </label>
                  <div className="mt-1.5">
                    <Input
                      id="new-match-title"
                      value={title}
                      onChange={(e) => {
                        const nextTitle = e.target.value;
                        setTitle(nextTitle);
                        if (!slugTouched) {
                          setSlug(slugify(nextTitle));
                        }
                      }}
                      placeholder="India vs England — 2nd T20I"
                      required
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="new-match-slug"
                    className="block font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-inkMuted"
                  >
                    URL Slug
                  </label>
                  <div className="mt-1.5">
                    <Input
                      id="new-match-slug"
                      value={slug}
                      onChange={(e) => {
                        setSlugTouched(true);
                        setSlug(e.target.value.toLowerCase());
                      }}
                      placeholder="ind-vs-eng-2nd-t20i"
                      required
                      className="font-mono"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="new-match-venue"
                    className="block font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-inkMuted"
                  >
                    Venue
                  </label>
                  <div className="mt-1.5">
                    <Input
                      id="new-match-venue"
                      value={venue}
                      onChange={(e) => setVenue(e.target.value)}
                      placeholder="Wankhede Stadium, Mumbai"
                      required
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="new-match-batting-first"
                    className="block font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-inkMuted"
                  >
                    Batting First (Innings 1)
                  </label>
                  <select
                    id="new-match-batting-first"
                    value={battingFirst}
                    onChange={(e) => setBattingFirst(e.target.value as 'home' | 'away')}
                    className="mt-1.5 h-10 w-full rounded-md border border-rule bg-panel px-3 text-sm text-ink focus:border-pavilion focus:outline-none focus:ring-2 focus:ring-pavilion/25"
                  >
                    <option value="home">Home Team bats first</option>
                    <option value="away">Away Team bats first</option>
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="new-match-home"
                    className="block font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-inkMuted"
                  >
                    Home Team
                  </label>
                  <select
                    id="new-match-home"
                    value={homeTeamId}
                    onChange={(e) => setHomeTeamId(e.target.value)}
                    required
                    className="mt-1.5 h-10 w-full rounded-md border border-rule bg-panel px-3 text-sm text-ink focus:border-pavilion focus:outline-none focus:ring-2 focus:ring-pavilion/25"
                  >
                    {eligibleTeams.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name} ({t.code})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="new-match-away"
                    className="block font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-inkMuted"
                  >
                    Away Team
                  </label>
                  <select
                    id="new-match-away"
                    value={awayTeamId}
                    onChange={(e) => setAwayTeamId(e.target.value)}
                    required
                    className="mt-1.5 h-10 w-full rounded-md border border-rule bg-panel px-3 text-sm text-ink focus:border-pavilion focus:outline-none focus:ring-2 focus:ring-pavilion/25"
                  >
                    {eligibleTeams.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name} ({t.code})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="rounded-md border border-rule bg-paper px-3.5 py-2.5">
                <label
                  htmlFor="new-match-interval"
                  className="flex items-center justify-between font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-inkMuted"
                >
                  <span>Initial Delivery Cadence</span>
                  <strong className="telemetry-num text-ink">{newIntervalMs} ms</strong>
                </label>
                <input
                  id="new-match-interval"
                  type="range"
                  min={500}
                  max={3000}
                  step={100}
                  value={newIntervalMs}
                  onChange={(e) => setNewIntervalMs(Number(e.target.value))}
                  className="mt-2 w-full accent-pavilion"
                />
              </div>

              {homeTeamId && homeTeamId === awayTeamId && (
                <p className="text-xs font-medium text-dangerInk">
                  Home team and away team must be different.
                </p>
              )}

              <div className="flex justify-end gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setShowSchedule(false)}
                  disabled={creating}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  size="sm"
                  loading={creating}
                  disabled={!homeTeamId || !awayTeamId || homeTeamId === awayTeamId}
                >
                  Schedule Match
                </Button>
              </div>
            </form>
          )}
        </Card>
      )}

      {/* Match List */}
      {loading ? (
        <div className="space-y-3">
          <Skeleton className="h-40 w-full rounded-lg" />
          <Skeleton className="h-40 w-full rounded-lg" />
        </div>
      ) : matches.length === 0 ? (
        <EmptyState
          kicker="Broadcast Fixtures"
          title="No matches found"
          description="Schedule your first match above to begin live ball-by-ball simulation."
        />
      ) : (
        <div className="space-y-4">
          {matches.map((match) => {
            const isBusy = busySlug === match.slug || bulkBusy;
            const intervalMs = cadenceBySlug[match.slug] ?? match.simulationIntervalMs ?? 2000;
            const canDelete =
              !match.simulationActive &&
              match.status !== 'LIVE' &&
              match.status !== 'INNINGS_BREAK';

            return (
              <Card key={match.id} className="divide-y divide-rule overflow-hidden">
                <div className="flex flex-wrap items-start justify-between gap-3 bg-recessed/50 px-4 py-3 sm:px-5">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-display text-base font-bold tracking-tight text-ink">
                        {match.title}
                      </h3>
                      <span className="rounded border border-rule bg-panel px-1.5 py-0.5 font-mono text-[10px] text-inkMuted">
                        {match.slug}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-inkMuted">
                      {match.homeTeam.name} ({match.homeTeam.code}) vs {match.awayTeam.name} (
                      {match.awayTeam.code}) · {match.venue}
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <Badge tone={match.simulationActive ? 'live' : 'neutral'}>
                      {match.simulationActive ? 'SIMULATING' : match.status}
                    </Badge>
                    <Link
                      href={`/matches/${match.slug}`}
                      className={buttonStyles({ variant: 'ghost', size: 'sm' })}
                    >
                      Open
                      <ExternalLink strokeWidth={1.5} className="h-[13px] w-[13px]" />
                    </Link>
                  </div>
                </div>

                {/* Telemetry Strip */}
                <div className="grid grid-cols-2 divide-x divide-y divide-rule bg-paper sm:grid-cols-4 sm:divide-y-0">
                  <div className="px-4 py-2.5">
                    <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-inkMuted">
                      Score
                    </p>
                    <p className="telemetry-num mt-0.5 font-mono text-xs font-bold text-ink">
                      {match.scoreboard
                        ? `${match.scoreboard.battingTeamCode} ${match.scoreboard.runs}/${match.scoreboard.wickets}`
                        : '—'}
                    </p>
                  </div>
                  <div className="px-4 py-2.5">
                    <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-inkMuted">
                      Overs
                    </p>
                    <p className="telemetry-num mt-0.5 font-mono text-xs font-bold text-ink">
                      {match.scoreboard ? `${match.scoreboard.oversDisplay} ov` : '0.0 ov'}
                    </p>
                  </div>
                  <div className="px-4 py-2.5">
                    <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-inkMuted">
                      Last Seq
                    </p>
                    <p className="telemetry-num mt-0.5 font-mono text-xs font-bold text-pavilion">
                      #{match.lastSeq}
                    </p>
                  </div>
                  <div className="px-4 py-2.5">
                    <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-inkMuted">
                      Cadence
                    </p>
                    <p className="telemetry-num mt-0.5 font-mono text-xs font-bold text-ink">
                      {intervalMs} ms
                    </p>
                  </div>
                </div>

                {/* Per-Match Controls */}
                <div className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
                  <div className="w-full sm:max-w-xs">
                    <label
                      htmlFor={`cadence-${match.slug}`}
                      className="flex items-center justify-between font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-inkMuted"
                    >
                      <span>Cadence</span>
                      <span className="telemetry-num text-ink">{intervalMs} ms</span>
                    </label>
                    <input
                      id={`cadence-${match.slug}`}
                      type="range"
                      min={500}
                      max={3000}
                      step={100}
                      value={intervalMs}
                      onChange={(e) =>
                        setCadenceBySlug((prev) => ({
                          ...prev,
                          [match.slug]: Number(e.target.value),
                        }))
                      }
                      className="mt-1 w-full accent-pavilion"
                    />
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      size="sm"
                      onClick={() => void runAction(match.slug, 'start')}
                      disabled={isBusy}
                    >
                      <Play strokeWidth={1.5} className="h-[14px] w-[14px]" aria-hidden="true" />
                      {match.simulationActive ? 'Apply Cadence' : 'Start'}
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => void runAction(match.slug, 'stop')}
                      disabled={isBusy || !match.simulationActive}
                    >
                      <Square strokeWidth={1.5} className="h-[14px] w-[14px]" aria-hidden="true" />
                      Stop
                    </Button>

                    {confirmResetSlug === match.slug ? (
                      <div className="inline-flex flex-wrap items-center gap-1.5 rounded-md border border-dangerBorder bg-dangerSoft px-2 py-1">
                        <span className="text-xs font-semibold text-dangerInk">Reset?</span>
                        <Button
                          variant="danger"
                          size="sm"
                          onClick={() => {
                            setConfirmResetSlug(null);
                            void runAction(match.slug, 'reset');
                          }}
                          disabled={isBusy}
                        >
                          Confirm
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => setConfirmResetSlug(null)}
                          disabled={isBusy}
                        >
                          Cancel
                        </Button>
                      </div>
                    ) : (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setConfirmResetSlug(match.slug)}
                        disabled={isBusy}
                      >
                        <RotateCcw
                          strokeWidth={1.5}
                          className="h-[14px] w-[14px]"
                          aria-hidden="true"
                        />
                        Reset
                      </Button>
                    )}

                    {confirmDeleteSlug === match.slug ? (
                      <div className="inline-flex flex-wrap items-center gap-1.5 rounded-md border border-dangerBorder bg-dangerSoft px-2 py-1">
                        <span className="text-xs font-semibold text-dangerInk">Delete?</span>
                        <Button
                          variant="danger"
                          size="sm"
                          onClick={() => void handleDeleteMatch(match.slug)}
                          disabled={isBusy}
                        >
                          Confirm
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => setConfirmDeleteSlug(null)}
                          disabled={isBusy}
                        >
                          Cancel
                        </Button>
                      </div>
                    ) : (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setConfirmDeleteSlug(match.slug)}
                        disabled={isBusy || !canDelete}
                        title={
                          canDelete
                            ? 'Delete match'
                            : 'Stop or reset live match before deleting'
                        }
                      >
                        <Trash2
                          strokeWidth={1.5}
                          className="h-[14px] w-[14px] text-dangerInk"
                          aria-hidden="true"
                        />
                      </Button>
                    )}
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
