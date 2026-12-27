'use client';

import { Activity, ArrowLeft, LogIn, Radio, Users } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import {
  AlertBanner,
  buttonStyles,
  Card,
  PageHeader,
  Skeleton,
  Tabs,
} from '../../components/ui/primitives';
import { AdminHealthPanel } from '../../features/admin/admin-health-panel';
import { AdminTeamsPanel } from '../../features/admin/admin-teams-panel';
import { useAuth } from '../../features/auth/auth-context';
import { AdminSimulatorPanel } from '../../features/matches/admin-simulator-panel';
import { apiClient, type TeamDetailDto } from '../../lib/api-client';

type AdminTab = 'matches' | 'teams' | 'health';

export default function AdminPage() {
  const { user, token, isLoading } = useAuth();
  const [activeTab, setActiveTab] = useState<AdminTab>('matches');
  const [teams, setTeams] = useState<TeamDetailDto[]>([]);

  const loadTeams = useCallback(async () => {
    try {
      const res = await apiClient.listTeams();
      setTeams(res.teams);
    } catch {
      // Panels surface their own API errors if needed
    }
  }, []);

  useEffect(() => {
    if (user?.role === 'admin') {
      void loadTeams();
    }
  }, [user, loadTeams]);

  if (isLoading) {
    return (
      <Card className="space-y-3 p-6">
        <Skeleton className="h-6 w-48" />
        <Skeleton className="h-36 w-full" />
      </Card>
    );
  }

  if (!user || !token) {
    return (
      <div className="mx-auto max-w-lg py-10">
        <AlertBanner
          tone="warning"
          title="Admin authentication required"
          message="Sign in with an admin account to manage teams, schedule matches, and control simulation."
          action={
            <Link
              href="/login"
              className={buttonStyles({ variant: 'primary', size: 'sm' })}
            >
              <LogIn strokeWidth={1.5} className="h-[15px] w-[15px]" aria-hidden="true" />
              Sign in
            </Link>
          }
        />
      </div>
    );
  }

  if (user.role !== 'admin') {
    return (
      <div className="mx-auto max-w-lg py-10">
        <AlertBanner
          tone="error"
          title="Admin access only (403)"
          message="Your account has the fan role. Only administrators can manage matches and simulation."
          action={
            <Link
              href="/matches/demo"
              className={buttonStyles({ variant: 'secondary', size: 'sm' })}
            >
              <ArrowLeft strokeWidth={1.5} className="h-[15px] w-[15px]" aria-hidden="true" />
              Back to Match Centre
            </Link>
          }
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[{ label: 'Matches', href: '/' }, { label: 'Admin Operations' }]}
        kicker="Broadcast Engineering Console"
        title="Match Operations & Simulation"
        description="Schedule fixtures, manage 11-player team squads, and run concurrent live ball-by-ball simulations."
      />

      <Tabs<AdminTab>
        activeTab={activeTab}
        onChange={setActiveTab}
        ariaLabel="Admin operations sections"
        idPrefix="admin-ops"
        tabs={[
          {
            id: 'matches',
            label: 'Matches & Simulator',
            shortLabel: 'Matches',
            icon: <Radio strokeWidth={1.5} className="h-[15px] w-[15px]" aria-hidden="true" />,
          },
          {
            id: 'teams',
            label: `Teams & Squads (${teams.length})`,
            shortLabel: `Teams (${teams.length})`,
            icon: <Users strokeWidth={1.5} className="h-[15px] w-[15px]" aria-hidden="true" />,
          },
          {
            id: 'health',
            label: 'Health & Metrics',
            shortLabel: 'Health',
            icon: <Activity strokeWidth={1.5} className="h-[15px] w-[15px]" aria-hidden="true" />,
          },
        ]}
      />

      {activeTab === 'matches' && (
        <AdminSimulatorPanel
          token={token}
          teams={teams}
          onOpenTeamsTab={() => setActiveTab('teams')}
        />
      )}
      {activeTab === 'teams' && (
        <AdminTeamsPanel token={token} teams={teams} onTeamsChanged={loadTeams} />
      )}
      {activeTab === 'health' && <AdminHealthPanel token={token} />}
    </div>
  );
}
