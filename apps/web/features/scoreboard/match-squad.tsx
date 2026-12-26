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
import {
  apiClient,
  type MatchSquadDto,
  type PlayerRoleValue,
  type TeamDetailDto,
} from '../../lib/api-client';

const ROLE_LABELS: Record<PlayerRoleValue, string> = {
  BAT: 'Batter',
  BOWL: 'Bowler',
  ALL: 'All-rounder',
  WK: 'Wicket-keeper',
};

function TeamSquadCard({ team }: { team: TeamDetailDto }) {
  return (
    <section className="min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rule px-4 py-3">
        <div>
          <h3 className="font-display text-base font-semibold tracking-tight text-ink">
            {team.name}
          </h3>
          <p className="text-[11px] text-inkMuted">{team.code} · Playing XI</p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <Badge tone="emerald">C {team.captain?.name ?? 'TBC'}</Badge>
          <Badge tone="blue">VC {team.viceCaptain?.name ?? 'TBC'}</Badge>
        </div>
      </div>

      <ol className="divide-y divide-rule">
        {team.players.map((player) => (
          <li
            key={player.id}
            className="flex items-center justify-between gap-3 px-4 py-2.5 odd:bg-panel even:bg-zebra"
          >
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-ink">
                <span className="telemetry-num mr-2 font-mono text-xs text-inkMuted">
                  {player.battingOrder}.
                </span>
                {player.name}
                {player.isCaptain && (
                  <span className="ml-1.5 font-mono text-[11px] font-bold text-pavilion">(c)</span>
                )}
                {player.isViceCaptain && (
                  <span className="ml-1.5 font-mono text-[11px] font-bold text-infoInk">(vc)</span>
                )}
              </p>
              <p className="text-[11px] text-inkMuted">
                {ROLE_LABELS[player.playerRole]}
                {player.isCaptain ? ' · Captain' : ''}
                {player.isViceCaptain ? ' · Vice Captain' : ''}
              </p>
            </div>
            <span className="sr-only">{ROLE_LABELS[player.playerRole]}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

export function MatchSquad({ matchId }: { matchId: string }) {
  const [squad, setSquad] = useState<MatchSquadDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadSquad = useCallback(async () => {
    setError(null);
    try {
      const data = await apiClient.getMatchSquad(matchId);
      setSquad(data);
    } catch {
      setError('Could not load the playing XIs.');
    } finally {
      setLoading(false);
    }
  }, [matchId]);

  useEffect(() => {
    void loadSquad();
  }, [loadSquad]);

  if (loading && !squad) {
    return (
      <div className="space-y-3 p-4">
        <Skeleton className="h-5 w-40" />
        <Skeleton className="h-48 w-full" />
        <Skeleton className="h-48 w-full" />
      </div>
    );
  }

  if (error && !squad) {
    return (
      <div className="p-4">
        <AlertBanner
          tone="error"
          message={error}
          action={
            <Button variant="secondary" size="sm" onClick={() => void loadSquad()}>
              <RefreshCw strokeWidth={1.5} className="h-[15px] w-[15px]" aria-hidden="true" />
              Retry
            </Button>
          }
        />
      </div>
    );
  }

  if (!squad) {
    return <EmptyState kicker="Squad" title="No squad data recorded yet." />;
  }

  return (
    <div className="divide-y divide-rule lg:grid lg:grid-cols-2 lg:divide-x lg:divide-y-0">
      <TeamSquadCard team={squad.homeTeam} />
      <TeamSquadCard team={squad.awayTeam} />
    </div>
  );
}
